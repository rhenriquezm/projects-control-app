const fs = require('fs');
const path = require('path');

const DIR = process.env.DATA_DIR || path.join(__dirname, '..', 'data');
const FILE = path.join(DIR, 'db.json');
let db = { users: [], projects: [] };

function load() {
  if (fs.existsSync(FILE)) db = JSON.parse(fs.readFileSync(FILE, 'utf8'));
  db.users = db.users || [];
  db.projects = db.projects || [];
  return db;
}

// Escritura atómica: archivo temporal + rename
function save() {
  const tmp = FILE + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(db, null, 2), { mode: 0o600 });
  fs.renameSync(tmp, FILE);
}

fs.mkdirSync(DIR, { recursive: true });
load();
module.exports = { get db() { return db; }, save, reload: load };
