// Prueba de humo: levanta la app con datos temporales y recorre el flujo principal.
const assert = require('assert');
const http = require('http');
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { spawn } = require('child_process');

const root = path.join(__dirname, '..');
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pca-'));
const PORT = 3900 + Math.floor(Math.random() * 90);
const env = {
  ...process.env, PORT: String(PORT), BASE_PATH: '/proyectos', DATA_DIR: dataDir, COOKIE_SECURE: 'false',
  SESSION_SECRET: crypto.randomBytes(32).toString('hex'), ENCRYPTION_KEY: crypto.randomBytes(32).toString('hex'),
};

function call(method, url, body, cookie, csrf = true) {
  return new Promise((resolve, reject) => {
    const data = body ? JSON.stringify(body) : null;
    const headers = { 'Content-Type': 'application/json' };
    if (csrf) headers['X-Requested-With'] = 'projects-app';
    if (cookie) headers.Cookie = cookie;
    const req = http.request({ port: PORT, path: '/proyectos/' + url, method, headers }, (res) => {
      let b = ''; res.on('data', (d) => (b += d));
      res.on('end', () => { let j; try { j = JSON.parse(b); } catch { j = b; } resolve({ status: res.statusCode, body: j, headers: res.headers }); });
    });
    req.on('error', reject);
    if (data) req.write(data);
    req.end();
  });
}
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

async function main() {
  const create = spawnSync('node', ['scripts/create-user.js', 'admin', 'claveSegura123']);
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
    assert.ok(!fs.readFileSync(path.join(dataDir, 'db.json'), 'utf8').includes('s3cr3t'), 'la clave no debe estar en claro en disco');
    assert.strictEqual((await call('GET', `api/projects/${p.id}/credentials/${c.id}/secret`, null, cookie)).body.password, 's3cr3t!');
    console.log('OK: smoke test');
  } finally { srv.kill(); fs.rmSync(dataDir, { recursive: true, force: true }); }
}
function spawnSync(cmd, args) { return require('child_process').spawnSync(cmd, args, { cwd: root, env, stdio: 'inherit' }); }
main().catch((e) => { console.error(e); process.exit(1); });
