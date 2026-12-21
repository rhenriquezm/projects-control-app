// Almacenamiento en archivo (data/db.json). Misma interfaz async que store-mysql.
const fs = require('fs');
const path = require('path');

const DIR = process.env.DATA_DIR || path.join(__dirname, '..', 'data');
const FILE = path.join(DIR, 'db.json');
let db = { users: [], projects: [] };
let loadedSig = '';

// Firma del archivo: solo el mtime no basta (en Linux su granularidad es gruesa y dos escrituras
// seguidas de procesos distintos pueden coincidir). Como save() reemplaza el archivo por rename,
// el inode, el tamaño y el ctime también cambian y delatan la modificación.
const sig = () => {
  try {
    const s = fs.statSync(FILE, { bigint: true });
    return [s.mtimeNs, s.ctimeNs, s.size, s.ino].join(':');
  } catch { return ''; }
};

function load() {
  if (fs.existsSync(FILE)) {
    loadedSig = sig();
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
  loadedSig = sig();
}

// Passenger puede correr varios procesos de la app. Cada acceso comprueba si otro proceso
// modificó el archivo y, si es así, lo vuelve a leer: nunca se trabaja con datos desactualizados.
const cur = () => { if (sig() !== loadedSig) load(); return db; };
const touch = (p) => { p.updatedAt = new Date().toISOString(); };
const findP = (pid) => cur().projects.find((x) => x.id === pid);

module.exports = {
  mode: 'json',
  async init() { fs.mkdirSync(DIR, { recursive: true }); load(); },
  async close() {},

  async countUsers() { return cur().users.length; },
  async findUserByName(username) { return cur().users.find((u) => u.username === username) || null; },
  async findUserById(uid) { return cur().users.find((u) => u.id === uid) || null; },
  async createUser(u) { cur().users.push({ id: u.id, username: u.username, hash: u.hash }); save(); },
  async updateUserHash(uid, hash) {
    const u = cur().users.find((x) => x.id === uid); if (!u) return false;
    u.hash = hash; save(); return true;
  },
  // Crea el usuario o actualiza su contraseña. Devuelve 'created' | 'updated'.
  async upsertUser(u) {
    const ex = cur().users.find((x) => x.username === u.username);
    if (ex) { ex.hash = u.hash; save(); return 'updated'; }
    cur().users.push({ id: u.id, username: u.username, hash: u.hash }); save(); return 'created';
  },

  async listProjects() { return cur().projects; },
  async getProject(pid) { return findP(pid) || null; },
  async createProject(p) { cur().projects.push(p); save(); return p; },

  // fn(copia) puede devolver false para abortar sin guardar. Resultado: { code, project }
  async updateProject(pid, fn) {
    const p = findP(pid); if (!p) return { code: 'noproject' };
    const c = { ...p };
    if (fn(c) === false) return { code: 'aborted' };
    Object.assign(p, c); touch(p); save();
    return { code: 'ok', project: p };
  },
  async deleteProject(pid) {
    const i = cur().projects.findIndex((x) => x.id === pid);
    if (i < 0) return { code: 'noproject' };
    cur().projects.splice(i, 1); save();
    return { code: 'ok' };
  },

  // kind: 'tasks' | 'branches' | 'credentials'
  async addChild(pid, kind, item, limit) {
    const p = findP(pid); if (!p) return { code: 'noproject' };
    if (limit && p[kind].length >= limit) return { code: 'limit' };
    p[kind].push(item); touch(p); save();
    return { code: 'ok', project: p, item };
  },
  async updateChild(pid, kind, iid, fn) {
    const p = findP(pid); if (!p) return { code: 'noproject' };
    const item = p[kind].find((x) => x.id === iid); if (!item) return { code: 'noitem' };
    const c = { ...item };
    if (fn(c) === false) return { code: 'aborted' };
    Object.assign(item, c); touch(p); save();
    return { code: 'ok', project: p, item };
  },
  async deleteChild(pid, kind, iid, touchProject = true) {
    const p = findP(pid); if (!p) return { code: 'noproject' };
    p[kind] = p[kind].filter((x) => x.id !== iid);
    if (touchProject) touch(p);
    save();
    return { code: 'ok', project: p };
  },

  // Adjuntos de tareas (viven en task.files). limits: { perTask, totalBytes }
  async addFile(pid, tid, file, limits) {
    const p = findP(pid); if (!p) return { code: 'noproject' };
    const t = p.tasks.find((x) => x.id === tid); if (!t) return { code: 'noitem' };
    t.files = t.files || [];
    if (t.files.length >= limits.perTask) return { code: 'limit' };
    const total = cur().projects.reduce((a, q) => a + q.tasks.reduce((b, k) => b + (k.files || []).reduce((c, f) => c + f.size, 0), 0), 0);
    if (total + file.size > limits.totalBytes) return { code: 'quota' };
    t.files.push(file); touch(p); save();
    return { code: 'ok', project: p, item: file };
  },
  async getFile(pid, tid, fid) {
    const p = findP(pid); const t = p && p.tasks.find((x) => x.id === tid);
    return (t && (t.files || []).find((f) => f.id === fid)) || null;
  },
  async deleteFile(pid, tid, fid) {
    const p = findP(pid); if (!p) return { code: 'noproject' };
    const t = p.tasks.find((x) => x.id === tid); const f = t && (t.files || []).find((x) => x.id === fid);
    if (!f) return { code: 'noitem' };
    t.files = t.files.filter((x) => x.id !== fid); touch(p); save();
    return { code: 'ok', project: p, stored: f.stored };
  },

  async syncBranches(pid, names, newId) {
    const p = findP(pid); if (!p) return { code: 'noproject' };
    const known = new Set(p.branches.map((b) => b.name));
    for (const n of names) if (!known.has(n)) p.branches.push({ id: newId(), name: n, status: 'activa', note: '' });
    for (const b of p.branches) if (!names.includes(b.name) && b.status === 'activa') b.status = 'eliminada';
    touch(p); save();
    return { code: 'ok', project: p };
  },
};
