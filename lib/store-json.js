// Almacenamiento en archivo (data/db.json). Misma interfaz async que store-mysql.
const fs = require('fs');
const path = require('path');

const DIR = process.env.DATA_DIR || path.join(__dirname, '..', 'data');
const FILE = path.join(DIR, 'db.json');
let db = { users: [], projects: [], activity: [] };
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
  db.activity = db.activity || [];
  for (const p of db.projects) { p.reminders = p.reminders || []; p.urlChecks = p.urlChecks || {}; p.client = p.client || ''; p.tags = p.tags || []; p.tasks = p.tasks || []; p.branches = p.branches || []; p.credentials = p.credentials || []; }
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
const userOut = (u) => (u ? { id: u.id, username: u.username, hash: u.hash, firstName: u.firstName || '', lastName: u.lastName || '', email: u.email || '', totpSecret: u.totpSecret || '', totpEnabled: !!u.totpEnabled, totpLastStep: u.totpLastStep || 0,
  totpFailCount: u.totpFailCount || 0, totpLockedUntil: u.totpLockedUntil ? new Date(u.totpLockedUntil).getTime() : null, recoveryHashes: u.recoveryHashes || [] } : null);
const findP = (pid) => cur().projects.find((x) => x.id === pid);

module.exports = {
  mode: 'json',
  async init() { fs.mkdirSync(DIR, { recursive: true }); load(); },
  async close() {},

  async countUsers() { return cur().users.length; },
  async findUserByName(username) { return userOut(cur().users.find((u) => u.username === username)); },
  async findUserById(uid) { return userOut(cur().users.find((u) => u.id === uid)); },

  // Segundo factor (TOTP). totpLockedUntil se expone en milisegundos (o null).
  async totpSetup(uid, encSecret) {
    const u = cur().users.find((x) => x.id === uid); if (!u) return false;
    u.totpSecret = encSecret; u.totpEnabled = false; save(); return true;
  },
  async totpEnable(uid, recoveryHashes, step) {
    const u = cur().users.find((x) => x.id === uid); if (!u || !u.totpSecret) return false;
    Object.assign(u, { totpEnabled: true, recoveryHashes, totpLastStep: step, totpFailCount: 0, totpLockedUntil: null }); save(); return true;
  },
  async totpDisable(uid) {
    const u = cur().users.find((x) => x.id === uid); if (!u) return false;
    for (const k of ['totpSecret', 'totpEnabled', 'totpLastStep', 'totpFailCount', 'totpLockedUntil', 'recoveryHashes']) delete u[k]; save(); return true;
  },
  // Acepta el paso solo si es mayor al último usado (impide reutilizar un código)
  async totpAccept(uid, step) {
    const u = cur().users.find((x) => x.id === uid); if (!u || !(step > (u.totpLastStep || 0))) return false;
    Object.assign(u, { totpLastStep: step, totpFailCount: 0, totpLockedUntil: null }); save(); return true;
  },
  async totpFail(uid, maxFails, lockMs) {
    const u = cur().users.find((x) => x.id === uid); if (!u) return;
    u.totpFailCount = (u.totpFailCount || 0) + 1;
    if (u.totpFailCount >= maxFails) u.totpLockedUntil = new Date(Date.now() + lockMs).toISOString();
    save();
  },
  async totpReset(uid) {
    const u = cur().users.find((x) => x.id === uid); if (!u) return;
    u.totpFailCount = 0; u.totpLockedUntil = null; save();
  },
  // Consume un código de recuperación (un solo uso)
  async useRecovery(uid, hash) {
    const u = cur().users.find((x) => x.id === uid); if (!u) return false;
    const i = (u.recoveryHashes || []).indexOf(hash); if (i < 0) return false;
    u.recoveryHashes.splice(i, 1); save(); return true;
  },
  async createUser(u) { cur().users.push({ id: u.id, username: u.username, hash: u.hash }); save(); },
  async updateUserProfile(uid, p) {
    const u = cur().users.find((x) => x.id === uid); if (!u) return false;
    u.firstName = p.firstName; u.lastName = p.lastName; u.email = p.email; save(); return true;
  },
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
    cur().projects.splice(i, 1);
    db.activity = db.activity.filter((a) => a.pid !== pid); save();
    return { code: 'ok' };
  },

  async saveUrlCheck(pid, target, r) {
    const p = findP(pid); if (!p) return false;
    p.urlChecks = p.urlChecks || {};
    p.urlChecks[target] = { code: r.code, ms: r.ms, errorKind: r.errorKind, sslExpires: r.sslExpires, checkedAt: new Date().toISOString() };
    save(); return true;
  },

  // Bitácora: pid null = evento global. Se conservan los últimos 500 eventos por proyecto y 200 globales.
  async addActivity(pid, kind, message) {
    const d = cur();
    d.activity.push({ id: (d.activity.length ? d.activity[d.activity.length - 1].id : 0) + 1, pid: pid || null, kind, message, at: new Date().toISOString() });
    const mine = d.activity.filter((a) => a.pid === (pid || null) && a.kind !== 'export'), max = pid ? 500 : 200;
    if (mine.length > max) { const drop = new Set(mine.slice(0, mine.length - max).map((a) => a.id)); d.activity = d.activity.filter((a) => !drop.has(a.id)); }
    save();
  },
  async lastEvent(pid, kind) {
    const a = cur().activity.filter((x) => x.pid === (pid || null) && x.kind === kind).pop();
    return a ? { id: a.id, kind: a.kind, message: a.message, at: a.at } : null;
  },
  async listActivity(pid, limit) {
    return cur().activity.filter((a) => a.pid === (pid || null)).slice(-limit).reverse().map((a) => ({ id: a.id, kind: a.kind, message: a.message, at: a.at }));
  },
  // Suma un revelado a la credencial (atómico dentro del proceso; no cambia la fecha de actualización del proyecto)
  async touchReveal(pid, cid) {
    const p = findP(pid); const c = p && p.credentials.find((x) => x.id === cid); if (!c) return false;
    c.revealCount = (c.revealCount || 0) + 1; c.lastRevealedAt = new Date().toISOString(); save(); return true;
  },

  // kind: 'tasks' | 'branches' | 'credentials' | 'reminders'
  async addChild(pid, kind, item, limit) {
    const p = findP(pid); if (!p) return { code: 'noproject' };
    if (limit && p[kind].length >= limit) return { code: 'limit' };
    p[kind].push(item); touch(p); save();
    return { code: 'ok', project: p, item };
  },
  // Agrega varios elementos en una sola escritura: o entran todos o ninguno
  async addChildren(pid, kind, items, limit) {
    const p = findP(pid); if (!p) return { code: 'noproject' };
    if (limit && p[kind].length + items.length > limit) return { code: 'limit' };
    p[kind].push(...items); touch(p); save();
    return { code: 'ok', project: p };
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
    p[kind] = p[kind].filter((x) => x.id !== iid && !(kind === 'tasks' && x.parentId === iid)); // las subtareas se borran con su tarea
    if (touchProject) touch(p);
    save();
    return { code: 'ok', project: p };
  },

  // Mueve un elemento justo antes de `beforeId` (o al final si es null). kind: 'tasks' | 'branches'
  async moveChild(pid, kind, iid, beforeId) {
    const p = findP(pid); if (!p) return { code: 'noproject' };
    const arr = p[kind], i = arr.findIndex((x) => x.id === iid); if (i < 0) return { code: 'noitem' };
    if (beforeId === iid) return { code: 'ok', project: p };
    if (beforeId && !arr.some((x) => x.id === beforeId)) return { code: 'noitem' };
    const [item] = arr.splice(i, 1);
    arr.splice(beforeId ? arr.findIndex((x) => x.id === beforeId) : arr.length, 0, item);
    touch(p); save();
    return { code: 'ok', project: p };
  },

  // Archivos adjuntos del proyecto (viven en project.files). limits: { perProject, totalBytes }
  async addFile(pid, file, limits) {
    const p = findP(pid); if (!p) return { code: 'noproject' };
    p.files = p.files || [];
    if (p.files.length >= limits.perProject) return { code: 'limit' };
    const total = cur().projects.reduce((a, q) => a + (q.files || []).reduce((b, f) => b + f.size, 0), 0);
    if (total + file.size > limits.totalBytes) return { code: 'quota' };
    p.files.push(file); touch(p); save();
    return { code: 'ok', project: p, item: file };
  },
  async getFile(pid, fid) {
    const p = findP(pid);
    return (p && (p.files || []).find((f) => f.id === fid)) || null;
  },
  async deleteFile(pid, fid) {
    const p = findP(pid); if (!p) return { code: 'noproject' };
    const f = (p.files || []).find((x) => x.id === fid); if (!f) return { code: 'noitem' };
    p.files = p.files.filter((x) => x.id !== fid); touch(p); save();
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
