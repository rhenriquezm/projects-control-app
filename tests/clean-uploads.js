// Prueba del script scripts/clean-uploads.js con datos temporales (modo json)
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const root = path.join(__dirname, '..');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pca-clean-'));
const up = path.join(dir, 'uploads');
fs.mkdirSync(up);
const keep = 'a'.repeat(32), orphan = 'b'.repeat(32), old = 'c'.repeat(32) + '.tmp', fresh = 'd'.repeat(32) + '.tmp';
for (const n of [keep, orphan, old, fresh, 'otro.txt']) fs.writeFileSync(path.join(up, n), 'x');
const longAgo = new Date(Date.now() - 2 * 3600 * 1000); fs.utimesSync(path.join(up, old), longAgo, longAgo);
fs.writeFileSync(path.join(dir, 'db.json'), JSON.stringify({ users: [], projects: [{ id: 'p1', name: 'P', tasks: [], branches: [], credentials: [],
  files: [{ id: 'f1', name: 'x.txt', stored: keep, size: 1, createdAt: new Date().toISOString() }, { id: 'f2', name: 'y.txt', stored: 'e'.repeat(32), size: 1, createdAt: new Date().toISOString() }] }] }));
const run = (...args) => spawnSync('node', ['scripts/clean-uploads.js', ...args], { cwd: root, encoding: 'utf8', env: { ...process.env, DATA_DIR: dir, UPLOAD_DIR: up, STORAGE: 'json' } });

let r = run();
assert.strictEqual(r.status, 0, r.stderr);
assert.ok(r.stdout.includes('Huérfanos en disco: 2') && r.stdout.includes('Registros sin archivo: 1'), r.stdout);
assert.strictEqual(fs.readdirSync(up).length, 5, 'sin --delete no se borra nada');
r = run('--delete');
assert.strictEqual(r.status, 0, r.stderr);
assert.deepStrictEqual(fs.readdirSync(up).sort(), [fresh, keep, 'otro.txt'].sort(), 'borra el huérfano y el temporal viejo; respeta lo demás');
fs.rmSync(dir, { recursive: true, force: true });
console.log('OK: clean-uploads');
