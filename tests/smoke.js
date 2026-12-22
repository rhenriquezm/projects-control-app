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
  // Destino local para la comprobación de URL (exento solo por «host:puerto», y solo con NODE_ENV=test)
  const tgt = http.createServer((q, r) => { r.writeHead(200); r.end('ok'); });
  await new Promise((r) => tgt.listen(0, '127.0.0.1', r));
  env.NODE_ENV = 'test'; env.NETCHECK_TEST_ALLOW = '127.0.0.1:' + tgt.address().port;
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

    // --- PWA mínima: el manifiesto se sirve público y con tipo JSON ---
    const mf = await call('GET', 'manifest.webmanifest', null, null);
    assert.strictEqual(mf.status, 200); assert.ok(/json/.test(mf.headers['content-type']), 'tipo del manifiesto: ' + mf.headers['content-type']);
    assert.strictEqual(mf.body.start_url, './');

    // --- Estado de GitHub (sin salir a internet: solo validaciones) ---
    assert.strictEqual((await call('GET', 'api/projects/nope/github', null, cookie)).status, 404);
    assert.strictEqual((await call('GET', `api/projects/${p.id}/github`, null, cookie)).status, 400, 'sin URL de GitHub');
    assert.strictEqual((await call('GET', `api/projects/${p.id}/github`, null, null)).status, 401);

    // --- Comprobación de URL (con controles anti-SSRF) ---
    const ck = (b) => call('POST', `api/projects/${p.id}/check`, b, cookie);
    assert.strictEqual((await ck({ target: 'prod' })).status, 400, 'sin URL guardada');
    assert.strictEqual((await ck({ target: 'otro' })).status, 400);
    assert.strictEqual((await call('POST', `api/projects/${p.id}/check`, { target: 'prod' }, null)).status, 401);
    assert.strictEqual((await call('POST', `api/projects/${p.id}/check`, { target: 'prod' }, cookie, false)).status, 403, 'CSRF');
    await call('PUT', `api/projects/${p.id}`, { prodUrl: `http://127.0.0.1:${tgt.address().port}/`, stagingUrl: 'http://169.254.169.254/latest/meta-data/' }, cookie);
    const c1 = (await ck({ target: 'prod' })).body;
    assert.strictEqual(c1.code, 200); assert.strictEqual(c1.errorKind, null);
    const c2 = (await ck({ target: 'staging' })).body;
    assert.strictEqual(c2.code, null); assert.strictEqual(c2.errorKind, 'blocked', 'los metadatos de la nube quedan bloqueados');
    const saved = (await call('GET', 'api/projects', null, cookie)).body.find((x) => x.id === p.id).urlChecks;
    assert.strictEqual(saved.prod.code, 200); assert.strictEqual(saved.staging.errorKind, 'blocked'); assert.ok(saved.prod.checkedAt);
    assert.strictEqual((await call('PUT', `api/projects/${p.id}`, { prodUrl: '', stagingUrl: '' }, cookie)).status, 200);

    // --- Cliente, etiquetas y plantillas ---
    const pj = (await call('PUT', `api/projects/${p.id}`, { client: '  Acme SA ', tags: 'WordPress, chile,  Mi Tag , wordpress, <b>x</b>' }, cookie)).body;
    assert.strictEqual(pj.client, 'Acme SA'); assert.deepStrictEqual(pj.tags, ['wordpress', 'chile', 'mi-tag', 'bxb'], 'etiquetas normalizadas y sin duplicados');
    assert.strictEqual((await call('PUT', `api/projects/${p.id}`, { tags: Array.from({ length: 20 }, (_, i) => 't' + i) }, cookie)).body.tags.length, 10, 'máximo 10 etiquetas');
    assert.ok((await call('GET', 'api/meta', null, cookie)).body.templates.some((t) => t.id === 'sitio-web'));
    // --- Perfil: nombre, apellido y correo ---
    assert.strictEqual((await call('PUT', 'api/me', { firstName: 'Ana' }, null)).status, 401, 'el perfil exige sesión');
    assert.strictEqual((await call('PUT', 'api/me', { email: 'no-es-correo' }, cookie)).status, 400);
    const prof = await call('PUT', 'api/me', { firstName: '  Ana  María ', lastName: 'Pérez', email: 'ANA@Ejemplo.cl' }, cookie);
    assert.strictEqual(prof.status, 200);
    assert.deepStrictEqual([prof.body.firstName, prof.body.lastName, prof.body.email], ['Ana María', 'Pérez', 'ana@ejemplo.cl']);
    const me1 = (await call('GET', 'api/me', null, cookie)).body;
    assert.deepStrictEqual([me1.firstName, me1.email, me1.username], ['Ana María', 'ana@ejemplo.cl', me1.username], 'el perfil persiste y el usuario no cambia');
    assert.strictEqual((await call('POST', 'api/projects', { name: 'X', template: 'nope' }, cookie)).status, 400);
    const tp = (await call('POST', 'api/projects', { name: 'Con plantilla', template: 'sitio-web', client: 'C' }, cookie)).body;
    assert.ok(tp.tasks.length >= 4 && tp.branches.some((b) => b.name === 'main') && tp.reminders.some((r) => r.kind === 'dominio' && /^\d{4}-\d{2}-\d{2}$/.test(r.dueDate)), 'la plantilla trae tareas, ramas y vencimientos');
    const listed = (await call('GET', 'api/projects', null, cookie)).body.find((x) => x.id === tp.id);
    assert.strictEqual(listed.tasks.length, tp.tasks.length); assert.strictEqual(listed.client, 'C');
    assert.strictEqual((await call('DELETE', `api/projects/${tp.id}`, null, cookie)).status, 200);

    // --- Subtareas, fecha límite y prioridad ---
    const tb = `api/projects/${p.id}/tasks`;
    const T = async (m, u, b) => (await call(m, u, b, cookie));
    const tk = (await T('POST', tb, { text: 'Padre', priority: 3, dueDate: '2026-03-04' })).body.tasks.find((x) => x.text === 'Padre');
    assert.strictEqual(tk.priority, 3); assert.strictEqual(tk.dueDate, '2026-03-04'); assert.strictEqual(tk.parentId, null);
    assert.strictEqual((await T('POST', tb, { text: 'mala fecha', dueDate: '2026-13-01' })).status, 400);
    assert.strictEqual((await T('POST', tb, { text: 'huérfana', parentId: 'noexiste' })).status, 400, 'el padre debe existir');
    const kid = (await T('POST', tb, { text: 'Hija', parentId: tk.id })).body.tasks.find((x) => x.text === 'Hija');
    assert.strictEqual(kid.parentId, tk.id);
    assert.strictEqual((await T('POST', tb, { text: 'nieta', parentId: kid.id })).status, 400, 'solo un nivel de subtareas');
    assert.strictEqual((await T('PUT', `${tb}/${tk.id}`, { priority: 9, dueDate: '' })).body.tasks.find((x) => x.id === tk.id).priority, 3, 'prioridad tope 3');
    assert.strictEqual((await T('PUT', `${tb}/${tk.id}`, { dueDate: 'xx' })).status, 400);
    const other = (await T('POST', tb, { text: 'Otra principal' })).body.tasks.find((x) => x.text === 'Otra principal');
    assert.strictEqual((await T('POST', `${tb}/${kid.id}/move`, { before: other.id })).status, 400, 'no se mueve entre niveles');
    assert.strictEqual((await T('POST', `${tb}/${other.id}/move`, { before: tk.id })).status, 200, 'dos principales sí se reordenan');
    const after = (await T('DELETE', `${tb}/${tk.id}`)).body.tasks;
    assert.ok(!after.some((x) => x.id === tk.id || x.id === kid.id), 'borrar la tarea borra sus subtareas');
    await T('DELETE', `${tb}/${other.id}`);

    // --- Vencimientos ---
    const rb = `api/projects/${p.id}/reminders`;
    const iso = (n) => new Date(Date.now() + n * 86400000).toISOString().slice(0, 10);
    assert.strictEqual((await call('POST', rb, { label: 'x', dueDate: '2026-02-30' }, cookie)).status, 400, 'fecha inexistente');
    assert.strictEqual((await call('POST', rb, { label: 'x', dueDate: 'mañana' }, cookie)).status, 400);
    assert.strictEqual((await call('POST', rb, { dueDate: iso(5) }, cookie)).status, 400, 'sin nombre');
    const r1 = (await call('POST', rb, { kind: 'dominio', label: 'saldev.cl', dueDate: iso(10), notifyDays: 30 }, cookie)).body.reminders;
    assert.strictEqual(r1.length, 1); assert.strictEqual(r1[0].kind, 'dominio'); assert.strictEqual(r1[0].notifyDays, 30);
    const r2 = (await call('POST', rb, { kind: 'inventado', label: 'Lejano', dueDate: iso(200), notifyDays: 30 }, cookie)).body.reminders;
    assert.strictEqual(r2[1].kind, 'otro', 'tipo fuera de la lista cae en otro');
    let al = (await call('GET', `api/alerts?today=${iso(0)}`, null, cookie)).body;
    assert.ok(al.some((x) => x.kind === 'reminder' && /saldev\.cl/.test(x.text) && /vence en 10 días/.test(x.text)), 'vencimiento próximo en los avisos');
    assert.ok(!al.some((x) => /Lejano/.test(x.text)), 'uno lejano no avisa todavía');
    assert.ok((await call('GET', `api/alerts?today=${iso(11)}`, null, cookie)).body.some((x) => /venció hace 1 día/.test(x.text) && x.severity === 'bad'), 'vencido');
    assert.strictEqual((await call('PUT', `${rb}/${r1[0].id}`, { dueDate: 'xx' }, cookie)).status, 400);
    assert.strictEqual((await call('PUT', `${rb}/${r1[0].id}`, { dueDate: iso(400) }, cookie)).body.reminders[0].dueDate, iso(400));
    assert.strictEqual((await call('PUT', `${rb}/nope`, { label: 'z' }, cookie)).status, 404);
    for (let i = 0; i < 48; i++) assert.strictEqual((await call('POST', rb, { label: 'r' + i, dueDate: iso(300) }, cookie)).status, 201);
    assert.strictEqual((await call('POST', rb, { label: 'sobra', dueDate: iso(300) }, cookie)).status, 400, 'máximo 50 por proyecto');
    assert.strictEqual((await call('DELETE', `${rb}/${r1[0].id}`, null, cookie)).body.reminders.length, 49);

    // --- Respaldo exportable y avisos ---
    const raw0 = (m, u, b) => new Promise((resolve, reject) => {
      const rq = http.request({ port: PORT, path: '/proyectos/' + u, method: m, headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'projects-app', Cookie: cookie } }, (rs) => {
        let t = ''; rs.on('data', (d) => (t += d)); rs.on('end', () => resolve({ status: rs.statusCode, text: t, headers: rs.headers }));
      }); rq.on('error', reject); rq.end(JSON.stringify(b));
    });
    assert.ok((await call('GET', 'api/alerts?today=2026-01-01', null, cookie)).body.some((x) => x.kind === 'backup'), 'sin respaldo previo hay aviso');
    assert.strictEqual((await call('POST', 'api/backup', { password: 'incorrecta', passphrase: 'clave-del-respaldo' }, cookie)).status, 401);
    assert.strictEqual((await call('POST', 'api/backup', { password: 'claveSegura123', passphrase: 'corta' }, cookie)).status, 400);
    assert.strictEqual((await call('POST', 'api/backup', { password: 'claveSegura123', passphrase: 'clave-del-respaldo' }, null)).status, 401, 'exige sesión');
    const bk = await raw0('POST', 'api/backup', { password: 'claveSegura123', passphrase: 'clave-del-respaldo' });
    assert.strictEqual(bk.status, 200);
    assert.ok(/attachment/.test(bk.headers['content-disposition']));
    assert.ok(!bk.text.includes('Demo') && !bk.text.includes('s3cr3t'), 'el archivo exportado va cifrado');
    const opened = require('../lib/backup').open(bk.text, 'clave-del-respaldo');
    assert.ok(opened.projects.some((x) => x.id === p.id && x.credentials.length === 1 && x.credentials[0].secret.startsWith('v1:')), 'el respaldo trae los accesos con su contraseña aún cifrada');
    assert.ok(!(await call('GET', 'api/alerts', null, cookie)).body.some((x) => x.kind === 'backup'), 'tras exportar desaparece el aviso');

    // --- Importar accesos desde CSV ---
    const imp = `api/projects/${p.id}/credentials/import`;
    const credCount = async () => (await call('GET', 'api/projects', null, cookie)).body.find((x) => x.id === p.id).credentials.length;
    const c0 = await credCount();
    assert.strictEqual((await call('POST', imp, { items: [] }, cookie)).status, 400, 'vacío');
    assert.strictEqual((await call('POST', imp, { items: 'x' }, cookie)).status, 400);
    assert.strictEqual((await call('POST', imp, { items: [{ label: 'A', password: 'x' }] }, null)).status, 401, 'exige sesión');
    assert.strictEqual((await call('POST', imp, { items: [{ label: 'A', password: 'x' }] }, cookie, false)).status, 403, 'CSRF');
    assert.strictEqual((await call('POST', imp, { items: [{ label: 'Buena', password: 'p1' }, { label: '  ', password: 'p2' }] }, cookie)).status, 400, 'una fila inválida rechaza todo');
    assert.strictEqual(await credCount(), c0, 'todo o nada: no se importó ninguna');
    assert.strictEqual((await call('POST', imp, { items: Array.from({ length: 201 }, (_, i) => ({ label: 'x' + i })) }, cookie)).status, 400, 'máximo 200');
    const ok2 = await call('POST', imp, { items: [{ label: 'Importada 1', host: 'https://h.test', username: 'u', password: 'ClaveImp-1', notes: 'n', type: 'ssh' }, { label: 'Importada 2', password: '' }] }, cookie);
    assert.strictEqual(ok2.status, 201); assert.strictEqual(ok2.body.imported, 2);
    assert.strictEqual(await credCount(), c0 + 2);
    const lp = (await call('GET', 'api/projects', null, cookie)).body.find((x) => x.id === p.id);
    const imported = lp.credentials.find((x) => x.label === 'Importada 1');
    assert.strictEqual(imported.type, 'ssh'); assert.strictEqual(imported.hasPassword, true); assert.ok(imported.rotatedAt);
    assert.ok(!JSON.stringify(lp).includes('ClaveImp-1'), 'la contraseña importada no sale en listados');
    assert.strictEqual((await call('GET', `api/projects/${p.id}/credentials/${imported.id}/secret`, null, cookie)).body.password, 'ClaveImp-1');
    if (mode === 'json') assert.ok(!fs.readFileSync(path.join(dataDir, 'db.json'), 'utf8').includes('ClaveImp-1'), 'la contraseña importada se guarda cifrada');
    assert.ok(!JSON.stringify((await call('GET', `api/projects/${p.id}/activity`, null, cookie)).body).includes('ClaveImp-1'), 'la bitácora no guarda contraseñas');
    // cuerpo grande: hasta 1 MB entra en esta ruta; más, no
    const big = await call('POST', imp, { items: [{ label: 'g', notes: 'n'.repeat(900) }, ...Array.from({ length: 150 }, (_, i) => ({ label: 'm' + i, host: 'h'.repeat(250), password: 'p'.repeat(900), notes: 'n'.repeat(900) }))] }, cookie);
    assert.strictEqual(big.status, 201, 'un cuerpo de ~300 KB entra en la ruta de importación');
    assert.strictEqual((await call('POST', `api/projects/${p.id}/tasks`, { text: 't', notes: 'x'.repeat(250000) }, cookie)).status, 413, 'el resto de la API sigue limitado a 200 KB');
    assert.strictEqual((await call('POST', imp, { items: [{ label: 'enorme', notes: 'x'.repeat(1100000) }] }, cookie)).status, 413, 'más de 1 MB se rechaza');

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

    // --- Segundo factor (TOTP) ---
    {
      const totp = require('../lib/totp');
      let nip = 0; // cada petición con su propia IP (X-Forwarded-For) para no mezclar el límite por IP con el bloqueo por usuario
      const cx = (m, u, b, ck) => new Promise((resolve, reject) => {
        const h = { 'Content-Type': 'application/json', 'X-Requested-With': 'projects-app', 'X-Forwarded-For': '10.7.0.' + (++nip) };
        if (ck) h.Cookie = ck;
        const rq = http.request({ port: PORT, path: '/proyectos/' + u, method: m, headers: h }, (rs) => {
          let t = ''; rs.on('data', (d) => (t += d)); rs.on('end', () => { let j; try { j = JSON.parse(t); } catch { j = t; } resolve({ status: rs.statusCode, body: j, headers: rs.headers }); });
        }); rq.on('error', reject); rq.end(b ? JSON.stringify(b) : undefined);
      });
      const me0 = (await call('GET', 'api/me', null, cookie)).body; assert.strictEqual(me0.totp, false);
      assert.strictEqual((await cx('POST', 'api/totp/setup', { password: 'mala' }, cookie)).status, 401);
      assert.strictEqual((await cx('POST', 'api/totp/setup', { password: 'claveSegura123' }, null)).status, 401, 'exige sesión');
      assert.strictEqual((await cx('POST', 'api/totp/enable', { code: '123456' }, cookie)).status, 400, 'sin clave generada');
      const su = (await cx('POST', 'api/totp/setup', { password: 'claveSegura123' }, cookie)).body;
      assert.ok(/^[A-Z2-7]{32}$/.test(su.secret) && su.uri.startsWith('otpauth://totp/'));
      const secret = totp.b32decode(su.secret);
      if (mode === 'json') assert.ok(!fs.readFileSync(path.join(dataDir, 'db.json'), 'utf8').includes(su.secret), 'el secreto TOTP no está en claro en disco');
      assert.strictEqual((await cx('POST', 'api/totp/enable', { code: '000000' }, cookie)).status, 401, 'código incorrecto');
      const en = await cx('POST', 'api/totp/enable', { code: totp.codeAt(secret) }, cookie);
      assert.strictEqual(en.status, 200); assert.strictEqual(en.body.recoveryCodes.length, 10);
      const ck2 = en.headers['set-cookie'][0].split(';')[0];
      assert.strictEqual((await call('GET', 'api/me', null, ck2)).body.totp, true);
      assert.strictEqual((await call('GET', 'api/me', null, cookie)).status, 401, 'al activar el segundo factor la cookie anterior deja de valer');
      assert.strictEqual((await cx('POST', 'api/totp/setup', { password: 'claveSegura123' }, ck2)).status, 409, 'ya activado');
      if (mode === 'json') assert.ok(!fs.readFileSync(path.join(dataDir, 'db.json'), 'utf8').includes(en.body.recoveryCodes[0]), 'los códigos de recuperación se guardan solo como hash');

      // Login en dos pasos: la contraseña sola no abre sesión
      const l1 = await cx('POST', 'api/login', { username: 'admin', password: 'claveSegura123' });
      assert.strictEqual(l1.status, 200); assert.strictEqual(l1.body.mfa, true); assert.ok(l1.body.ticket); assert.ok(!l1.headers['set-cookie'], 'sin cookie hasta el segundo paso');
      assert.strictEqual((await cx('POST', 'api/login', { username: 'admin', password: 'mala' })).body.mfa, undefined, 'con contraseña incorrecta no se revela el segundo factor');
      assert.strictEqual((await cx('POST', 'api/login/totp', { ticket: 'basura', code: '123456' })).status, 401, 'ticket inválido');
      assert.strictEqual((await cx('POST', 'api/login/totp', { ticket: l1.body.ticket.slice(0, -2) + 'xx', code: totp.codeAt(secret) })).status, 401, 'ticket alterado');
      assert.strictEqual((await cx('GET', 'api/me', null, 'sid=' + l1.body.ticket)).status, 401, 'el ticket no sirve como cookie de sesión');
      assert.strictEqual((await cx('POST', 'api/login/totp', { ticket: l1.body.ticket, code: '000000' })).status, 401, 'código incorrecto');
      const now = Date.now();
      assert.strictEqual((await cx('POST', 'api/login/totp', { ticket: l1.body.ticket, code: totp.codeAt(secret, now - 30000) })).status, 401, 'un código de un paso ya usado o anterior no entra (anti-repetición)');
      const nextCode = totp.codeAt(secret, now + 30000);
      const l2 = await cx('POST', 'api/login/totp', { ticket: l1.body.ticket, code: nextCode });
      assert.strictEqual(l2.status, 200, 'código válido de un paso posterior');
      const ck3 = l2.headers['set-cookie'][0].split(';')[0];
      assert.strictEqual((await call('GET', 'api/projects', null, ck3)).status, 200);
      assert.strictEqual((await cx('POST', 'api/login/totp', { ticket: l1.body.ticket, code: nextCode })).status, 401, 'el mismo código no se usa dos veces');
      // Código de recuperación: un solo uso
      const l3 = (await cx('POST', 'api/login', { username: 'admin', password: 'claveSegura123' })).body.ticket;
      const rc = en.body.recoveryCodes[0];
      assert.strictEqual((await cx('POST', 'api/login/totp', { ticket: l3, code: rc.slice(0, 4) + '-' + rc.slice(4, 8) + '-' + rc.slice(8) })).status, 200, 'código de recuperación');
      const l4 = (await cx('POST', 'api/login', { username: 'admin', password: 'claveSegura123' })).body.ticket;
      assert.strictEqual((await cx('POST', 'api/login/totp', { ticket: l4, code: rc })).status, 401, 'un código de recuperación no se reutiliza');
      // Bloqueo por usuario tras 5 fallos seguidos (aunque cambie la IP)
      let locked = false; // los intentos fallidos anteriores (códigos repetidos) también cuentan: el bloqueo llega como máximo al 5.º fallo seguido
      for (let i = 0; i < 5 && !locked; i++) { const r = (await cx('POST', 'api/login/totp', { ticket: l4, code: '11111' + i })).status; if (r === 429) locked = true; else assert.strictEqual(r, 401); }
      assert.ok(locked || (await cx('POST', 'api/login/totp', { ticket: l4, code: '222222' })).status === 429, 'tras 5 fallos seguidos el usuario queda bloqueado');
      assert.strictEqual((await cx('POST', 'api/login/totp', { ticket: l4, code: totp.codeAt(secret, Date.now() + 60000) })).status, 429, 'bloqueado aunque el código sea correcto');
      // Desactivar: pide contraseña y código; las sesiones anteriores a la activación vuelven a valer
      assert.strictEqual((await cx('POST', 'api/totp/disable', { password: 'claveSegura123', code: en.body.recoveryCodes[1] }, ck3)).status, 429, 'el bloqueo también aplica al desactivar');
      if (mode === 'json') { const f = path.join(dataDir, 'db.json'), d = JSON.parse(fs.readFileSync(f, 'utf8')); d.users[0].totpLockedUntil = null; d.users[0].totpFailCount = 0; fs.writeFileSync(f, JSON.stringify(d)); }
      else { const conn = await require('mysql2/promise').createConnection(testDb(true)); await conn.query('UPDATE users SET totp_locked_until = NULL, totp_fail_count = 0'); await conn.end(); }
      assert.strictEqual((await cx('POST', 'api/totp/disable', { password: 'mala', code: en.body.recoveryCodes[1] }, ck3)).status, 401);
      assert.strictEqual((await cx('POST', 'api/totp/disable', { password: 'claveSegura123', code: '000000' }, ck3)).status, 401);
      const dis = await cx('POST', 'api/totp/disable', { password: 'claveSegura123', code: en.body.recoveryCodes[1] }, ck3);
      assert.strictEqual(dis.status, 200);
      assert.strictEqual((await call('GET', 'api/me', null, cookie)).body.totp, false, 'sin segundo factor, la cookie original vuelve a valer');
      assert.strictEqual((await cx('POST', 'api/login', { username: 'admin', password: 'claveSegura123' })).body.username, 'admin', 'el login vuelve a ser de un paso');
    }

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
  } finally { srv.kill(); tgt.close(); fs.rmSync(dataDir, { recursive: true, force: true }); }
}

async function main() {
  await scenario('json');
  if (testDb()) await scenario('mysql');
  else if (process.env.CI_REQUIRE_MYSQL) throw new Error('CI_REQUIRE_MYSQL activo pero faltan las variables TEST_DB_*');
  else console.warn('AVISO: sin TEST_DB_* definidas; se omite la prueba en modo mysql.');
}
main().catch((e) => { console.error(e); process.exit(1); });
