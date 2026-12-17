const fs = require('fs');
const path = require('path');

const DIR = process.env.DATA_DIR || path.join(__dirname, '..', 'data');
const FILE = path.join(DIR, 'db.json');
let db = { users: [], projects: [] };
let loadedMtime = 0;

const mtime = () => { try { return fs.statSync(FILE).mtimeMs; } catch { return 0; } };

function load() {
  if (fs.existsSync(FILE)) {
    loadedMtime = mtime();
    db = JSON.parse(fs.readFileSync(FILE, 'utf8'));
  }
  db.users = db.users || [];
  db.projects = db.projects || [];
  return db;
}

// Escritura atómica: archivo temporal + rename
function save() {
  const tmp = FILE + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(db, null, 2), { mode: 0o600 });
  fs.renameSync(tmp, FILE);
  loadedMtime = mtime();
}

fs.mkdirSync(DIR, { recursive: true });
load();

// Passenger puede correr varios procesos de la app. Cada acceso comprueba si otro proceso
// modificó el archivo y, si es así, lo vuelve a leer: nunca se trabaja con datos desactualizados.
module.exports = {
  get db() { if (mtime() !== loadedMtime) load(); return db; },
  save,
  reload: load,
};
