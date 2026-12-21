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

    // --- Bitácora, revelados y rotación ---
    const cList = async () => (await call('GET', 'api/projects', null, cookie)).body.find((x) => x.id === p.id).credentials.find((x) => x.id === c.id);
    let cc = await cList();
    assert.strictEqual(cc.revealCount, 1, 'revelar suma 1 al contador');
    assert.ok(cc.lastRevealedAt && cc.rotatedAt, 'hay fecha de último revelado y de rotación (se fijó con la contraseña)');
    await call('GET', `api/projects/${p.id}/credentials/${c.id}/secret`, null, cookie);
    assert.strictEqual((await cList()).revealCount, 2);
    const before = (await cList()).rotatedAt; await wait(20);
    assert.strictEqual((await call('POST', `api/projects/${p.id}/credentials/${c.id}/rotated`, {}, cookie)).status, 200);
    assert.ok((await cList()).rotatedAt > before, 'marcar rotada actualiza la fecha');
    assert.strictEqual((await call('POST', `api/projects/${p.id}/credentials/nope/rotated`, {}, cookie)).status, 404);
    const act = await call('GET', `api/projects/${p.id}/activity`, null, cookie);
    assert.strictEqual(act.status, 200);
    assert.ok(act.body.some((e) => e.kind === 'reveal') && act.body.some((e) => e.kind === 'credential'), 'la bitácora registra revelados y cambios de accesos');
    assert.ok(!JSON.stringify(act.body).includes('s3cr3t'), 'la bitácora nunca contiene secretos');
    assert.strictEqual((await call('GET', 'api/projects/nope/activity', null, cookie)).status, 404);
    assert.strictEqual((await call('GET', `api/projects/${p.id}/activity?limit=1`, null, cookie)).body.length, 1);
    // Purga: solo se conservan 500 eventos por proyecto
    for (let i = 0; i < 505; i++) await call('PUT', `api/projects/${p.id}`, { description: 'd' + i }, cookie);
    const countAct = async () => {
      if (mode === 'json') return JSON.parse(fs.readFileSync(path.join(dataDir, 'db.json'), 'utf8')).activity.filter((a) => a.pid === p.id).length;
      const conn = await require('mysql2/promise').createConnection(testDb(true));
      const [[r]] = await conn.query('SELECT COUNT(*) AS n FROM activity_log WHERE project_id = ?', [p.id]); await conn.end(); return Number(r.n);
    };
    assert.strictEqual(await countAct(), 500, 'la bitácora conserva 500 eventos por proyecto');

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
      // reordenar: antes de otra, al final, sin cambios y destinos inválidos; el otro proceso ve el mismo orden
      const [dos, tres] = after.tasks;
      let mv = await t('POST', `tasks/${tres.id}/move`, { before: dos.id }, cookie, PORT);
      assert.deepStrictEqual(mv.body.tasks.map((x) => x.text), ['tres', 'dos'], 'mover antes de otra');
      assert.deepStrictEqual((await call('GET', 'api/projects', null, cookie2, true, PORT2)).body.find((x) => x.id === p.id).tasks.map((x) => x.text), ['tres', 'dos'], 'el otro proceso ve el nuevo orden');
      mv = await t('POST', `tasks/${tres.id}/move`, { before: null }, cookie2, PORT2);
      assert.deepStrictEqual(mv.body.tasks.map((x) => x.text), ['dos', 'tres'], 'mover al final');
      mv = await t('POST', `tasks/${dos.id}/move`, { before: dos.id }, cookie, PORT);
      assert.deepStrictEqual(mv.body.tasks.map((x) => x.text), ['dos', 'tres'], 'moverla sobre sí misma no cambia nada');
      assert.strictEqual((await t('POST', `tasks/${dos.id}/move`, { before: 'noexiste' }, cookie, PORT)).status, 404, 'destino inexistente');
      assert.strictEqual((await t('POST', 'tasks/noexiste/move', { before: null }, cookie, PORT)).status, 404, 'tarea inexistente');
      assert.deepStrictEqual((await t('POST', `tasks/${dos.id}/move`, {}, cookie, PORT)).body.tasks.map((x) => x.text), ['tres', 'dos'], 'sin before = al final');
      await t('POST', `tasks/${tres.id}/move`, { before: null }, cookie, PORT);
    } finally { srv2.kill(); }

    // --- Archivos adjuntos del proyecto ---
    {
      const base = `api/projects/${p.id}/files`;
      const raw = (method, url, buf, ck = cookie, csrf = true) => new Promise((resolve, reject) => {
        const headers = { 'Content-Type': 'application/octet-stream' };
        if (csrf) headers['X-Requested-With'] = 'projects-app';
        if (ck) headers.Cookie = ck;
        const rq = http.request({ port: PORT, path: '/proyectos/' + url, method, headers }, (res) => {
          const ch = []; res.on('data', (d) => ch.push(d));
          res.on('end', () => { const b = Buffer.concat(ch); let j; try { j = JSON.parse(b.toString()); } catch { j = null; } resolve({ status: res.statusCode, body: j, raw: b, headers: res.headers }); });
        });
        rq.on('error', reject); if (buf) rq.write(buf); rq.end();
      });
      const pdf = Buffer.concat([Buffer.from('%PDF-1.4\n'), crypto.randomBytes(200)]);
      assert.strictEqual((await raw('POST', base + '?name=a.pdf', pdf, null)).status, 401, 'subir sin sesión');
      assert.strictEqual((await raw('POST', base + '?name=a.pdf', pdf, cookie, false)).status, 403, 'subir sin CSRF');
      assert.strictEqual((await raw('POST', base + '?name=a.html', Buffer.from('<script>1</script>'))).status, 400, 'html no permitido');
      assert.strictEqual((await raw('POST', base + '?name=a.svg', Buffer.from('<svg/>'))).status, 400, 'svg no permitido');
      assert.strictEqual((await raw('POST', base + '?name=a.pdf', Buffer.from('no soy un pdf'))).status, 400, 'contenido distinto a la extensión');
      assert.strictEqual((await raw('POST', base + '?name=a.txt', Buffer.alloc(0))).status, 400, 'archivo vacío');
      assert.strictEqual((await raw('POST', base + '?name=a.txt', Buffer.alloc(10 * 1024 * 1024 + 1, 'a'))).status, 413, 'demasiado grande');
      assert.strictEqual((await raw('POST', 'api/projects/inexistente/files?name=a.txt', Buffer.from('x'))).status, 404, 'proyecto inexistente');

      const up = await raw('POST', base + '?name=' + encodeURIComponent('../../informe ñ.pdf'), pdf);
      assert.strictEqual(up.status, 201, 'subida correcta');
      const file1 = up.body.files[0];
      assert.strictEqual(file1.name, 'informe ñ.pdf', 'se descartan los separadores de ruta');
      assert.ok(!('stored' in file1) && !JSON.stringify(up.body).includes('"stored"'), 'la clave en disco no sale al cliente');
      const dir = path.join(dataDir, 'uploads');
      assert.strictEqual(fs.readdirSync(dir).length, 1, 'un archivo en disco');
      assert.ok(!fs.readdirSync(dir)[0].includes('.'), 'nombre en disco aleatorio, sin extensión');
      const listed = (await call('GET', 'api/projects', null, cookie)).body;
      assert.ok(!JSON.stringify(listed).includes('"stored"'), 'el listado no expone claves');
      assert.strictEqual(listed.find((x) => x.id === p.id).files.length, 1);

      const dl = await raw('GET', `${base}/${file1.id}`, null);
      assert.strictEqual(dl.status, 200); assert.ok(dl.raw.equals(pdf), 'el contenido descargado es idéntico');
      assert.ok(/^attachment;/.test(dl.headers['content-disposition']) && dl.headers['x-content-type-options'] === 'nosniff', 'descarga como adjunto con nosniff');
      assert.strictEqual((await raw('GET', `${base}/${file1.id}`, null, null)).status, 401, 'descargar sin sesión');
      const q = (await call('POST', 'api/projects', { name: 'Otro' }, cookie)).body;
      assert.strictEqual((await raw('GET', `api/projects/${q.id}/files/${file1.id}`, null)).status, 404, 'el archivo no se ve desde otro proyecto');
      assert.strictEqual((await raw('DELETE', `api/projects/${q.id}/files/${file1.id}`, null)).status, 404, 'ni se borra desde otro proyecto');

      // Límite por proyecto
      for (let i = 1; i < 50; i++) assert.strictEqual((await raw('POST', base + `?name=n${i}.txt`, Buffer.from('x' + i))).status, 201);
      assert.strictEqual((await raw('POST', base + '?name=extra.txt', Buffer.from('x'))).status, 409, 'máximo de 50 archivos por proyecto');
      assert.strictEqual(fs.readdirSync(dir).length, 50, 'el rechazado no deja archivos huérfanos');

      // Borrar un archivo y luego el proyecto limpian el disco
      assert.strictEqual((await raw('DELETE', `${base}/${file1.id}`, null)).status, 200); assert.strictEqual(fs.readdirSync(dir).length, 49);
      assert.strictEqual((await raw('DELETE', `${base}/${file1.id}`, null)).status, 404, 'ya borrado');
      assert.strictEqual((await raw('POST', `api/projects/${q.id}/files?name=z.zip`, Buffer.from('PK\u0003\u0004zz'))).status, 201);
      assert.strictEqual(fs.readdirSync(dir).length, 50);
      assert.strictEqual((await call('DELETE', `api/projects/${q.id}`, null, cookie)).status, 200);
      assert.strictEqual(fs.readdirSync(dir).length, 49, 'borrar el proyecto borra sus archivos del disco');
      assert.strictEqual((await call('DELETE', `api/projects/${p.id}`, null, cookie)).status, 200);
      assert.strictEqual(fs.readdirSync(dir).length, 0, 'ídem con el proyecto principal');
    }
    // Borrar el proyecto borra su bitácora (queda solo el evento global de eliminación)
    assert.strictEqual((await call('GET', `api/projects/${p.id}/activity`, null, cookie)).status, 404);
    assert.strictEqual(await countAct(), 0, 'la bitácora del proyecto se borra con él');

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
