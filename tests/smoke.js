// Prueba de humo: levanta la app con datos temporales y recorre el flujo principal.
const assert = require('assert');
const http = require('http');
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { spawn } = require('child_process');

const { testDb, resetTestDb } = require('./helpers');

const root = path.join(__dirname, '..');

let PORT;
function call(method, url, body, cookie, csrf = true, port = PORT) {
  return new Promise((resolve, reject) => {
    const data = body ? JSON.stringify(body) : null;
    const headers = { 'Content-Type': 'application/json' };
    if (csrf) headers['X-Requested-With'] = 'projects-app';
    if (cookie) headers.Cookie = cookie;
    const req = http.request({ port, path: '/proyectos/' + url, method, headers }, (res) => {
      let b = ''; res.on('data', (d) => (b += d));
      res.on('end', () => { let j; try { j = JSON.parse(b); } catch { j = b; } resolve({ status: res.statusCode, body: j, headers: res.headers }); });
    });
    req.on('error', reject);
    if (data) req.write(data);
    req.end();
  });
}
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

// Recorre el flujo completo con el almacenamiento indicado ('json' o 'mysql')
async function scenario(mode) {
  console.log('--- smoke test: STORAGE=' + mode + ' ---');
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pca-'));
  PORT = 3900 + Math.floor(Math.random() * 90) * 2;
  const env = {
    ...process.env, PORT: String(PORT), BASE_PATH: '/proyectos', DATA_DIR: dataDir, COOKIE_SECURE: 'false', STORAGE: mode,
    SESSION_SECRET: crypto.randomBytes(32).toString('hex'), ENCRYPTION_KEY: crypto.randomBytes(32).toString('hex'),
  };
  if (mode === 'mysql') { await resetTestDb(); Object.assign(env, testDb()); }
  const spawnSync = (cmd, args) => require('child_process').spawnSync(cmd, args, { cwd: root, env, stdio: 'inherit' });
  const create = spawnSync('node', ['scripts/create-user.js', 'admin', 'claveSegura123']);
  assert.strictEqual(create.status, 0, 'create-user debe terminar bien');
  const srv = spawn('node', ['app.js'], { cwd: root, env, stdio: 'inherit' });
  try {
    for (let i = 0; i < 30; i++) { try { await call('GET', ''); break; } catch { await wait(200); } }

    assert.strictEqual((await call('GET', 'api/projects')).status, 401, 'sin sesión debe dar 401');
    assert.strictEqual((await call('POST', 'api/login', { username: 'admin', password: 'mala' })).status, 401);
    const login = await call('POST', 'api/login', { username: 'admin', password: 'claveSegura123' });
    assert.strictEqual(login.status, 200);
    const cookie = login.headers['set-cookie'][0].split(';')[0];

    assert.strictEqual((await call('POST', 'api/projects', { name: 'x' }, cookie, false)).status, 403, 'CSRF');
    const p = (await call('POST', 'api/projects', { name: 'Demo', status: 'desarrollo' }, cookie)).body;
    const c = (await call('POST', `api/projects/${p.id}/credentials`, { type: 'ssh', label: 'VPS', password: 's3cr3t!' }, cookie)).body;

    const list = await call('GET', 'api/projects', null, cookie);
    assert.ok(!JSON.stringify(list.body).includes('s3cr3t'), 'la clave no debe salir en el listado');
    if (mode === 'json') assert.ok(!fs.readFileSync(path.join(dataDir, 'db.json'), 'utf8').includes('s3cr3t'), 'la clave no debe estar en claro en disco');
    else {
      const conn = await require('mysql2/promise').createConnection(testDb(true));
      const [rows] = await conn.query('SELECT secret FROM credentials');
      await conn.end();
      assert.ok(rows.length === 1 && rows[0].secret.startsWith('v1:') && !rows[0].secret.includes('s3cr3t'), 'la clave debe estar cifrada en la base');
    }
    assert.strictEqual((await call('GET', `api/projects/${p.id}/credentials/${c.id}/secret`, null, cookie)).body.password, 's3cr3t!');

    // --- Varios procesos (como Passenger) comparten los mismos datos: nada debe perderse ---
    const PORT2 = PORT + 1;
    const srv2 = spawn('node', ['app.js'], { cwd: root, env: { ...env, PORT: String(PORT2) }, stdio: 'inherit' });
    try {
      for (let i = 0; i < 30; i++) { try { await call('GET', '', null, null, true, PORT2); break; } catch { await wait(200); } }
      const login2 = await call('POST', 'api/login', { username: 'admin', password: 'claveSegura123' }, null, true, PORT2);
      const cookie2 = login2.headers['set-cookie'][0].split(';')[0];
      const t = (m, u, b, ck, port) => call(m, `api/projects/${p.id}/${u}`, b, ck, true, port);

      // A crea 2 tareas; B (que arrancó antes de que existieran) marca una y crea otra; A marca la otra
      const t1 = (await t('POST', 'tasks', { text: 'uno' }, cookie, PORT)).body.tasks[0];
      await t('POST', 'tasks', { text: 'dos' }, cookie, PORT);
      await t('PUT', 'tasks/' + t1.id, { done: true }, cookie2, PORT2);
      await t('POST', 'tasks', { text: 'tres' }, cookie2, PORT2);
      await t('POST', 'branches', { name: 'main' }, cookie, PORT);
      const finalA = (await call('GET', 'api/projects', null, cookie, true, PORT)).body.find((x) => x.id === p.id);
      const finalB = (await call('GET', 'api/projects', null, cookie2, true, PORT2)).body.find((x) => x.id === p.id);
      for (const f of [finalA, finalB]) {
        assert.deepStrictEqual(f.tasks.map((x) => x.text), ['uno', 'dos', 'tres'], 'las tareas no deben perderse entre procesos');
        assert.strictEqual(f.tasks[0].done, true);
        assert.strictEqual(f.branches.length, 1);
      }
      // estados de tarea: todo -> doing -> done, edición de texto, y estados inválidos ignorados
      assert.strictEqual(finalA.tasks[1].status, 'todo');
      assert.strictEqual(finalA.tasks[0].status, 'done', 'done:true antiguo se traduce a status done');
      const t2 = finalA.tasks[1];
      let r = await t('PUT', 'tasks/' + t2.id, { status: 'doing' }, cookie, PORT);
      assert.strictEqual(r.body.tasks[1].status, 'doing'); assert.strictEqual(r.body.tasks[1].done, false);
      r = await t('PUT', 'tasks/' + t2.id, { status: 'invalido' }, cookie, PORT);
      assert.strictEqual(r.body.tasks[1].status, 'doing');
      r = await t('PUT', 'tasks/' + t2.id, { text: 'dos editada', status: 'done' }, cookie, PORT);
      assert.strictEqual(r.body.tasks[1].text, 'dos editada'); assert.strictEqual(r.body.tasks[1].done, true);
      await t('PUT', 'tasks/' + t2.id, { status: 'todo', text: 'dos' }, cookie, PORT);
      // borrar y editar
      await t('DELETE', 'tasks/' + t1.id, null, cookie2, PORT2);
      const after = (await call('GET', 'api/projects', null, cookie, true, PORT)).body.find((x) => x.id === p.id);
      assert.deepStrictEqual(after.tasks.map((x) => x.text), ['dos', 'tres']);
    } finally { srv2.kill(); }

    // --- Cambio de contraseña ---
    const pw = (b, ck = cookie) => call('POST', 'api/password', b, ck);
    assert.strictEqual((await call('POST', 'api/password', { currentPassword: 'x', newPassword: 'otraClave12345' })).status, 401, 'sin sesión');
    assert.strictEqual((await pw({ currentPassword: 'incorrecta', newPassword: 'otraClave12345' })).status, 401, 'actual incorrecta');
    assert.strictEqual((await pw({ currentPassword: 'claveSegura123', newPassword: 'corta' })).status, 400, 'nueva corta');
    assert.strictEqual((await pw({ currentPassword: 'claveSegura123', newPassword: 'x'.repeat(73) })).status, 400, 'nueva demasiado larga');
    assert.strictEqual((await pw({ currentPassword: 'claveSegura123', newPassword: 'claveSegura123' })).status, 400, 'nueva igual a la actual');
    assert.strictEqual((await pw({ currentPassword: 'claveSegura123' })).status, 400, 'falta la nueva');
    const ch = await pw({ currentPassword: 'claveSegura123', newPassword: 'otraClave12345' });
    assert.strictEqual(ch.status, 200, 'cambio exitoso');
    const cookieNew = ch.headers['set-cookie'][0].split(';')[0];
    assert.strictEqual((await call('GET', 'api/me', null, cookie)).status, 401, 'la cookie anterior deja de valer');
    assert.strictEqual((await call('GET', 'api/me', null, cookieNew)).status, 200, 'la cookie nueva vale');
    assert.strictEqual((await call('POST', 'api/login', { username: 'admin', password: 'claveSegura123' })).status, 401, 'la clave vieja ya no entra');
    assert.strictEqual((await call('POST', 'api/login', { username: 'admin', password: 'otraClave12345' })).status, 200, 'la clave nueva entra');
    for (let i = 0; i < 8; i++) assert.strictEqual((await pw({ currentPassword: 'mala' + i, newPassword: 'otraClave99999' }, cookieNew)).status, 401);
    assert.strictEqual((await pw({ currentPassword: 'mala', newPassword: 'otraClave99999' }, cookieNew)).status, 429, 'límite de intentos');
    console.log('OK: smoke test (' + mode + ')');
  } finally { srv.kill(); fs.rmSync(dataDir, { recursive: true, force: true }); }
}

async function main() {
  await scenario('json');
  if (testDb()) await scenario('mysql');
  else if (process.env.CI_REQUIRE_MYSQL) throw new Error('CI_REQUIRE_MYSQL activo pero faltan las variables TEST_DB_*');
  else console.warn('AVISO: sin TEST_DB_* definidas; se omite la prueba en modo mysql.');
}
main().catch((e) => { console.error(e); process.exit(1); });
