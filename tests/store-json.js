// Prueba determinista del almacenamiento JSON: un segundo "proceso" (otra instancia del módulo)
// escribe el archivo con el mismo mtime y la primera instancia debe detectar el cambio igualmente.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pca-store-'));
process.env.DATA_DIR = dir;
const file = path.join(dir, 'db.json');
const fresh = () => { delete require.cache[require.resolve('../lib/store-json')]; return require('../lib/store-json'); };
const fixMtime = () => { const t = new Date('2024-01-01T00:00:00Z'); fs.utimesSync(file, t, t); };

(async () => {
  const a = fresh(); await a.init();
  await a.createUser({ id: 'u1', username: 'uno', hash: 'h' });
  fixMtime();
  assert.strictEqual(await a.countUsers(), 1);

  const b = fresh(); await b.init();
  await b.createUser({ id: 'u2', username: 'dos', hash: 'h' });
  fixMtime(); // mismo mtime que el que A tiene registrado
  assert.strictEqual(await a.countUsers(), 2, 'A debe detectar el cambio de B aunque el mtime sea idéntico');

  await a.createUser({ id: 'u3', username: 'tres', hash: 'h' });
  fixMtime();
  assert.strictEqual(await b.countUsers(), 3, 'B debe detectar el cambio de A');

  if (process.platform !== 'win32') assert.strictEqual(fs.statSync(file).mode & 0o777, 0o600, 'el archivo debe quedar con modo 0600');
  fs.rmSync(dir, { recursive: true, force: true });
  console.log('store-json OK');
})().catch((e) => { console.error(e); process.exit(1); });
