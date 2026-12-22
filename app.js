require('dotenv').config({ path: require('path').join(__dirname, '.env') });
const fs = require('fs');
const path = require('path');
const express = require('express');
const bcrypt = require('bcryptjs');
const store = require('./lib/store');
const { encrypt, decrypt, sign, safeEqual, id } = require('./lib/crypto');
const { fetchBranches, fetchRepoInfo, parseRepo } = require('./lib/github');
const uploads = require('./lib/uploads');
const backup = require('./lib/backup');
const templates = require('./lib/templates');
const netcheck = require('./lib/netcheck');
const totp = require('./lib/totp');
const { computeAlerts } = require('./lib/alerts');

if (!process.env.SESSION_SECRET || process.env.SESSION_SECRET.length < 16 || process.env.SESSION_SECRET === 'cambiame') {
  console.error('SESSION_SECRET no definida o débil. Copia .env.example a .env y complétalo.');
  process.exit(1);
}
decrypt(encrypt('test')); // falla temprano si ENCRYPTION_KEY es inválida

const BASE = ('/' + (process.env.BASE_PATH || '/').replace(/^\/+|\/+$/g, '')).replace(/^\/$/, '');
const SECURE = process.env.COOKIE_SECURE !== 'false';
const SESSION_MS = 12 * 60 * 60 * 1000;

const app = express();
app.disable('x-powered-by');
app.set('trust proxy', 1);
const router = express.Router();

app.use((req, res, next) => {
  res.set({
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    'Referrer-Policy': 'no-referrer',
    'Cache-Control': 'no-store',
    'Content-Security-Policy': "default-src 'self'; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'",
  });
  next();
});
// La importación de accesos admite cuerpos de hasta 1 MB (200 filas); el resto de la API, 200 KB
const jsonSmall = express.json({ limit: '200kb' }), jsonImport = express.json({ limit: '1mb' });
const IMPORT_PATH = /^\/api\/projects\/[^/]+\/credentials\/import$/;
router.use((req, res, next) => (req.method === 'POST' && IMPORT_PATH.test(req.path) ? next() : jsonSmall(req, res, next)));

// Las rutas async pasan sus errores al manejador global (siempre responde 'Error interno')
const ah = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

// ---------- Sesión (cookie firmada, sin estado) ----------
function parseCookies(req) {
  return Object.fromEntries((req.headers.cookie || '').split(';').map((c) => c.trim().split(/=(.*)/s).slice(0, 2)).filter((p) => p[0]));
}
// Identificador derivado del hash de la contraseña (y del estado del segundo factor): al cambiarlos, las cookies anteriores dejan de valer
// (nunca se incluye el hash). Mientras el segundo factor está desactivado, la huella es la misma de siempre.
const pwStamp = (u) => sign('pw:' + u.hash + (u.totpEnabled ? ':totp:' + (u.totpSecret || '') : '')).slice(0, 16);
function setSession(res, user) {
  const payload = Buffer.from(JSON.stringify({ u: user.id, p: pwStamp(user), e: Date.now() + SESSION_MS })).toString('base64url');
  res.cookie('sid', payload + '.' + sign(payload), {
    httpOnly: true, sameSite: 'strict', secure: SECURE, path: BASE || '/', maxAge: SESSION_MS,
  });
}
async function currentUser(req) {
  const [payload, sig] = (parseCookies(req).sid || '').split('.');
  if (!payload || !sig || !safeEqual(sig, sign(payload))) return null;
  let s;
  try { s = JSON.parse(Buffer.from(payload, 'base64url').toString()); } catch { return null; }
  if (!s || s.e < Date.now()) return null;
  const user = await store.findUserById(String(s.u));
  if (!user || typeof s.p !== 'string' || !safeEqual(s.p, pwStamp(user))) return null;
  return user;
}

// CSRF: las mutaciones exigen un header personalizado (además de SameSite=Strict)
router.use('/api', (req, res, next) => {
  if (req.method !== 'GET' && req.get('X-Requested-With') !== 'projects-app') return res.status(403).json({ error: 'Solicitud rechazada' });
  next();
});

// ---------- Login con límite de intentos ----------
const attempts = new Map();
function rateLimited(ip) {
  const now = Date.now();
  const a = (attempts.get(ip) || []).filter((t) => now - t < 15 * 60 * 1000);
  attempts.set(ip, a);
  return a.length >= 8;
}
const DUMMY_HASH = bcrypt.hashSync('dummy-password', 12);

router.post('/api/login', ah(async (req, res) => {
  const ip = req.ip;
  if (rateLimited(ip)) return res.status(429).json({ error: 'Demasiados intentos. Espera 15 minutos.' });
  const { username = '', password = '' } = req.body || {};
  const user = await store.findUserByName(String(username).trim().toLowerCase());
  const ok = bcrypt.compareSync(String(password), user ? user.hash : DUMMY_HASH) && user;
  if (!ok) {
    attempts.set(ip, [...(attempts.get(ip) || []), Date.now()]);
    return res.status(401).json({ error: 'Usuario o contraseña incorrectos' });
  }
  if (user.totpEnabled) return res.json({ mfa: true, ticket: mfaTicket(user) }); // contraseña correcta: falta el segundo factor
  attempts.delete(ip);
  setSession(res, user);
  await logEvent(null, 'login', 'Inicio de sesión');
  res.json({ username: user.username });
}));

// ---------- Segundo factor (TOTP) ----------
const MAX_TOTP_FAILS = 5, TOTP_LOCK_MS = 15 * 60 * 1000, MFA_MS = 5 * 60 * 1000;
// Pase de un solo propósito tras acertar la contraseña (firma con prefijo propio: no sirve como cookie de sesión)
function mfaTicket(user) {
  const payload = Buffer.from(JSON.stringify({ u: user.id, p: pwStamp(user), e: Date.now() + MFA_MS, n: id() })).toString('base64url');
  return payload + '.' + sign('mfa.' + payload);
}
async function userFromTicket(ticket) {
  const [payload, sig] = String(ticket || '').split('.');
  if (!payload || !sig || !safeEqual(sig, sign('mfa.' + payload))) return null;
  let s; try { s = JSON.parse(Buffer.from(payload, 'base64url').toString()); } catch { return null; }
  if (!s || s.e < Date.now()) return null;
  const user = await store.findUserById(String(s.u));
  return user && user.totpEnabled && typeof s.p === 'string' && safeEqual(s.p, pwStamp(user)) ? user : null;
}
// Valida un código TOTP o de recuperación. El contador de fallos es por usuario y persistente (vale entre procesos).
const mfaLocks = new Map(); // candado en proceso por usuario: los intentos de un mismo usuario se verifican de a uno
async function secondFactor(user, code) {
  const prev = mfaLocks.get(user.id) || Promise.resolve();
  const run = prev.catch(() => {}).then(async () => secondFactorOnce((await store.findUserById(user.id)) || user, code));
  const tail = run.catch(() => {});
  mfaLocks.set(user.id, tail);
  tail.then(() => { if (mfaLocks.get(user.id) === tail) mfaLocks.delete(user.id); });
  return run;
}
async function secondFactorOnce(user, code) {
  if (user.totpLockedUntil && user.totpLockedUntil > Date.now()) return { locked: true };
  if (user.totpLockedUntil) await store.totpReset(user.id); // el bloqueo ya venció
  const c = String(code == null ? '' : code);
  let ok = false, kind = 'totp';
  if (totp.looksRecovery(c)) { kind = 'recovery'; ok = await store.useRecovery(user.id, totp.hashRecovery(c)); }
  else {
    let secret; try { secret = totp.b32decode(decrypt(user.totpSecret)); } catch { return { ok: false, kind }; }
    const step = totp.verify(secret, c);
    ok = step !== null && await store.totpAccept(user.id, step); // el paso debe ser mayor al último usado: un código no se reutiliza
  }
  if (!ok) await store.totpFail(user.id, MAX_TOTP_FAILS, TOTP_LOCK_MS);
  else if (kind === 'recovery') await store.totpReset(user.id);
  return { ok, kind };
}
router.post('/api/login/totp', ah(async (req, res) => {
  const ip = req.ip;
  if (rateLimited(ip)) return res.status(429).json({ error: 'Demasiados intentos. Espera 15 minutos.' });
  const user = await userFromTicket((req.body || {}).ticket);
  if (user) { const a = attempts.get(ip) || []; a.push(Date.now()); attempts.set(ip, a); } // el intento se cuenta antes de verificar (ráfagas); se quita si acierta
  if (!user) return res.status(401).json({ error: 'La verificación expiró. Vuelve a ingresar tu usuario y contraseña.', expired: true });
  const r = await secondFactor(user, (req.body || {}).code);
  if (r.locked) return res.status(429).json({ error: 'Demasiados intentos con código. Espera 15 minutos.' });
  if (!r.ok) return res.status(401).json({ error: 'Código incorrecto o ya usado' });
  attempts.delete(ip);
  setSession(res, user);
  await logEvent(null, 'login', r.kind === 'recovery' ? 'Inicio de sesión con código de recuperación' : 'Inicio de sesión con segundo factor');
  res.json({ username: user.username });
}));
router.post('/api/logout', (req, res) => {
  res.clearCookie('sid', { path: BASE || '/' });
  res.json({ ok: true });
});

const auth = ah(async (req, res, next) => {
  const u = await currentUser(req);
  if (!u) return res.status(401).json({ error: 'No autenticado' });
  req.user = u;
  next();
});
const meOut = (u) => ({ username: u.username, firstName: u.firstName || '', lastName: u.lastName || '', email: u.email || '', totp: !!u.totpEnabled });
router.get('/api/me', auth, (req, res) => res.json(meOut(req.user)));

// Perfil: nombre, apellido y correo (opcionales). El nombre de usuario no se cambia.
router.put('/api/me', auth, ah(async (req, res) => {
  const b = req.body || {};
  const clean = (v, max) => String(v == null ? '' : v).replace(/\s+/g, ' ').trim().slice(0, max);
  const p = { firstName: clean(b.firstName, 100), lastName: clean(b.lastName, 100), email: clean(b.email, 254).toLowerCase() };
  if (p.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(p.email)) return res.status(400).json({ error: 'El correo no es válido', field: 'email' });
  await store.updateUserProfile(req.user.id, p);
  res.json(meOut({ ...req.user, ...p }));
}));

// Cambio de contraseña: exige la actual; comparte el límite de intentos fallidos con el login
router.post('/api/password', auth, ah(async (req, res) => {
  const ip = req.ip;
  if (rateLimited(ip)) return res.status(429).json({ error: 'Demasiados intentos. Espera 15 minutos.' });
  const { currentPassword, newPassword } = req.body || {};
  if (typeof currentPassword !== 'string' || typeof newPassword !== 'string') return res.status(400).json({ error: 'Datos inválidos' });
  if (!bcrypt.compareSync(currentPassword, req.user.hash)) {
    attempts.set(ip, [...(attempts.get(ip) || []), Date.now()]);
    return res.status(401).json({ error: 'La contraseña actual es incorrecta' });
  }
  if (newPassword.length < 10) return res.status(400).json({ error: 'La nueva contraseña debe tener al menos 10 caracteres' });
  if (Buffer.byteLength(newPassword, 'utf8') > 72) return res.status(400).json({ error: 'La nueva contraseña es demasiado larga (máximo 72 bytes)' });
  if (newPassword === currentPassword) return res.status(400).json({ error: 'La nueva contraseña debe ser distinta de la actual' });
  const hash = bcrypt.hashSync(newPassword, 12);
  await store.updateUserHash(req.user.id, hash);
  setSession(res, { id: req.user.id, hash, totpEnabled: req.user.totpEnabled, totpSecret: req.user.totpSecret });
  await logEvent(null, 'password', 'Contraseña de la cuenta cambiada');
  res.json({ ok: true });
}));

// Administración del segundo factor (siempre con sesión; activar y desactivar piden además la contraseña o un código)
function passwordOk(req, res) {
  const ip = req.ip;
  if (rateLimited(ip)) { res.status(429).json({ error: 'Demasiados intentos. Espera 15 minutos.' }); return false; }
  const { password } = req.body || {};
  if (typeof password !== 'string' || !bcrypt.compareSync(password, req.user.hash)) {
    attempts.set(ip, [...(attempts.get(ip) || []), Date.now()]);
    res.status(401).json({ error: 'La contraseña de la cuenta es incorrecta' }); return false;
  }
  return true;
}
router.post('/api/totp/setup', auth, ah(async (req, res) => {
  if (!passwordOk(req, res)) return;
  if (req.user.totpEnabled) return res.status(409).json({ error: 'La verificación en dos pasos ya está activada' });
  const b32 = totp.b32encode(totp.newSecret());
  await store.totpSetup(req.user.id, encrypt(b32));
  res.json({ secret: b32, uri: totp.otpauthUri(b32, req.user.username) });
}));
router.post('/api/totp/enable', auth, ah(async (req, res) => {
  const u = req.user;
  if (u.totpEnabled) return res.status(409).json({ error: 'La verificación en dos pasos ya está activada' });
  if (!u.totpSecret) return res.status(400).json({ error: 'Primero genera la clave' });
  if (u.totpLockedUntil && u.totpLockedUntil > Date.now()) return res.status(429).json({ error: 'Demasiados intentos con código. Espera 15 minutos.' });
  let step = null;
  try { step = totp.verify(totp.b32decode(decrypt(u.totpSecret)), (req.body || {}).code); } catch { /* clave ilegible */ }
  if (step === null) { await store.totpFail(u.id, MAX_TOTP_FAILS, TOTP_LOCK_MS); return res.status(401).json({ error: 'Código incorrecto. Revisa la hora de tu teléfono.' }); }
  const codes = totp.newRecoveryCodes();
  await store.totpEnable(u.id, codes.map(totp.hashRecovery), step);
  await logEvent(null, 'totp', 'Verificación en dos pasos activada');
  setSession(res, await store.findUserById(u.id)); // la huella de sesión cambia: se renueva la actual
  res.json({ recoveryCodes: codes });
}));
router.post('/api/totp/disable', auth, ah(async (req, res) => {
  if (!req.user.totpEnabled) return res.status(409).json({ error: 'La verificación en dos pasos no está activada' });
  if (!passwordOk(req, res)) return;
  const r = await secondFactor(req.user, (req.body || {}).code);
  if (r.locked) return res.status(429).json({ error: 'Demasiados intentos con código. Espera 15 minutos.' });
  if (!r.ok) return res.status(401).json({ error: 'Código incorrecto o ya usado' });
  await store.totpDisable(req.user.id);
  await logEvent(null, 'totp', 'Verificación en dos pasos desactivada');
  setSession(res, await store.findUserById(req.user.id));
  res.json({ ok: true });
}));

// ---------- Helpers de proyectos ----------
const str = (v, max = 2000) => (v == null ? '' : String(v).slice(0, max));
const STATUSES = ['idea', 'desarrollo', 'pausado', 'produccion', 'terminado'];
const TASK_STATES = ['todo', 'doing', 'done'];
const CRED_TYPES = ['servidor', 'ssh', 'ftp', 'panel', 'base_datos', 'usuario', 'api', 'otro'];
const MAX_ITEMS = 200;
const REMINDER_KINDS = ['dominio', 'ssl', 'hosting', 'licencia', 'otro'];
const LIMITS = { reminders: 50 };
// Fecha real en formato YYYY-MM-DD
const validDate = (s) => { if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false; const d = new Date(s + 'T00:00:00Z'); return !isNaN(d) && d.toISOString().slice(0, 10) === s; };

function publicCred(c) {
  const { secret, ...rest } = c;
  return { ...rest, hasPassword: !!secret, rotatedAt: c.rotatedAt || null, revealCount: c.revealCount || 0, lastRevealedAt: c.lastRevealedAt || null };
}
// Bitácora: solo etiquetas y nombres de campos, nunca valores ni secretos. Si falla, la operación principal no se ve afectada.
async function logEvent(pid, kind, message) {
  try { await store.addActivity(pid || null, kind, String(message).replace(/\s+/g, ' ').slice(0, 300)); }
  catch (e) { console.error('bitácora:', e.code || e.message); }
}
// Nombres (en español) de los campos que llegan en el cuerpo de una edición
const changedFields = (b, names) => Object.keys(names).filter((k) => k in b).map((k) => names[k]).join(', ');
const PROJECT_FIELD_NAMES = { name: 'nombre', description: 'descripción', status: 'estado', progress: 'avance', repoUrl: 'repositorio', prodUrl: 'URL de producción', stagingUrl: 'URL de staging', notes: 'notas' };
const CRED_FIELD_NAMES = { type: 'tipo', label: 'etiqueta', host: 'host', port: 'puerto', username: 'usuario', password: 'contraseña', clearPassword: 'contraseña', notes: 'notas' };
// Los adjuntos nunca exponen su clave en disco (`stored`)
function publicProject(p) {
  return { ...p, credentials: (p.credentials || []).map(publicCred),
    files: (p.files || []).map(({ id, name, size, createdAt }) => ({ id, name, size, createdAt })) };
}
// Claves en disco de los adjuntos de un proyecto, para borrarlos tras eliminar los datos
const storedOf = (p) => (p ? p.files || [] : []).map((f) => f.stored);
// Etiquetas: hasta 10, en minúsculas, de 30 caracteres como máximo (letras, números, punto, guion). Acepta arreglo o texto separado por comas.
function normTags(v) {
  const raw = Array.isArray(v) ? v : String(v == null ? '' : v).split(',');
  const out = [];
  for (const t of raw) {
    const x = String(t).trim().toLowerCase().replace(/\s+/g, '-').replace(/[^\p{L}\p{N}._-]/gu, '').slice(0, 30);
    if (x && !out.includes(x)) out.push(x);
  }
  return out.slice(0, 10);
}
function applyProjectFields(p, b) {
  if ('name' in b) p.name = str(b.name, 120).trim();
  if ('description' in b) p.description = str(b.description);
  if ('status' in b && STATUSES.includes(b.status)) p.status = b.status;
  if ('progress' in b) p.progress = Math.max(0, Math.min(100, parseInt(b.progress, 10) || 0));
  if ('client' in b) p.client = str(b.client, 120).trim();
  if ('tags' in b) p.tags = normTags(b.tags);
  for (const k of ['repoUrl', 'prodUrl', 'stagingUrl', 'notes']) if (k in b) p[k] = str(b[k], k === 'notes' ? 10000 : 500);
}
// Traduce el resultado de la capa de datos a una respuesta de error (o null si todo fue bien)
function failure(res, r, itemMsg = 'No encontrado') {
  if (r.code === 'noproject') return res.status(404).json({ error: 'Proyecto no encontrado' });
  if (r.code === 'noitem') return res.status(404).json({ error: itemMsg });
  if (r.code === 'limit') return res.status(400).json({ error: 'Se alcanzó el límite de elementos permitido' });
  if (r.code === 'filelimit') return res.status(409).json({ error: 'El proyecto ya tiene el máximo de ' + uploads.LIMITS.perProject + ' archivos' });
  if (r.code === 'quota') return res.status(409).json({ error: 'Se alcanzó el espacio total disponible para archivos' });
  return null;
}

// ---------- API de proyectos ----------
router.get('/api/meta', auth, (req, res) => res.json({ statuses: STATUSES, taskStates: TASK_STATES, credTypes: CRED_TYPES, templates: templates.list() }));
router.get('/api/projects', auth, ah(async (req, res) => res.json((await store.listProjects()).map(publicProject))));

router.post('/api/projects', auth, ah(async (req, res) => {
  const p = { id: id(), name: '', description: '', status: 'idea', progress: 0, repoUrl: '', prodUrl: '', stagingUrl: '', notes: '', client: '', tags: [],
    tasks: [], branches: [], credentials: [], reminders: [], files: [], createdAt: new Date().toISOString() };
  applyProjectFields(p, req.body || {});
  if (!p.name) return res.status(400).json({ error: 'El nombre es obligatorio' });
  const tpl = templates.TEMPLATES[(req.body || {}).template];
  if ((req.body || {}).template && !tpl) return res.status(400).json({ error: 'Plantilla desconocida' });
  if (tpl) {
    p.tasks = tpl.tasks.map((text) => ({ id: id(), text, status: 'todo', done: false, parentId: null, dueDate: '', priority: 0 }));
    p.branches = tpl.branches.map((name) => ({ id: id(), name, status: 'activa', note: '' }));
    p.reminders = tpl.reminders.map((r) => ({ id: id(), kind: r.kind, label: r.label, dueDate: new Date(Date.now() + r.offsetDays * 86400000).toISOString().slice(0, 10), notifyDays: 30, notes: 'Ajusta la fecha real' }));
  }
  p.updatedAt = p.createdAt;
  await store.createProject(p);
  await logEvent(p.id, 'project', 'Proyecto creado');
  res.status(201).json(publicProject(p));
}));

router.put('/api/projects/:pid', auth, ah(async (req, res) => {
  const r = await store.updateProject(req.params.pid, (p) => {
    applyProjectFields(p, req.body || {});
    if (!p.name) return false;
  });
  if (failure(res, r)) return;
  if (r.code === 'aborted') return res.status(400).json({ error: 'El nombre es obligatorio' });
  await logEvent(req.params.pid, 'project', 'Proyecto editado: ' + (changedFields(req.body || {}, PROJECT_FIELD_NAMES) || 'sin cambios') + ('status' in (req.body || {}) ? ' (' + r.project.status + ')' : ''));
  res.json(publicProject(r.project));
}));

router.delete('/api/projects/:pid', auth, ah(async (req, res) => {
  const prev = await store.getProject(req.params.pid);
  const files = storedOf(prev);
  const r = await store.deleteProject(req.params.pid);
  if (failure(res, r)) return;
  await uploads.removeAll(files);
  await logEvent(null, 'project', 'Proyecto eliminado: ' + (prev ? prev.name : ''));
  res.json({ ok: true });
}));

// ---------- Tareas y ramas (operaciones individuales: nunca se reemplaza la lista completa) ----------
const NOUN = { tasks: ['Tarea', 'a'], branches: ['Rama', 'a'], reminders: ['Vencimiento', 'o'] };
const itemLabel = (i) => (i ? i.text || i.name || i.label || '' : '');
function listRoutes(kind, make, patch, check) {
  const [noun, g] = NOUN[kind];
  router.post(`/api/projects/:pid/${kind}`, auth, ah(async (req, res) => {
    const item = make(req.body || {});
    if (!item.text && !item.name && !item.label) return res.status(400).json({ error: 'Falta el texto o el nombre' });
    const bad = check && await check(item, req.params.pid); if (bad) return res.status(400).json({ error: bad });
    const r = await store.addChild(req.params.pid, kind, item, LIMITS[kind] || MAX_ITEMS);
    if (failure(res, r)) return;
    await logEvent(req.params.pid, kind, `${noun} agregad${g}: ${itemLabel(item)}`);
    res.status(201).json(publicProject(r.project));
  }));
  router.put(`/api/projects/:pid/${kind}/:iid`, auth, ah(async (req, res) => {
    const r = await store.updateChild(req.params.pid, kind, req.params.iid, (item) => patch(item, req.body || {}));
    if (failure(res, r)) return;
    if (r.code === 'aborted') return res.status(400).json({ error: 'Datos inválidos' });
    const b = req.body || {}, st = b.status || (b.done ? 'done' : '');
    await logEvent(req.params.pid, kind, `${noun} «${itemLabel(r.item)}»: ` + (st && Object.keys(b).length === 1 ? 'estado ' + st : `editad${g}` + (st ? ' (estado ' + st + ')' : '')));
    res.json(publicProject(r.project));
  }));
  router.delete(`/api/projects/:pid/${kind}/:iid`, auth, ah(async (req, res) => {
    const prev = await store.getProject(req.params.pid);
    const r = await store.deleteChild(req.params.pid, kind, req.params.iid);
    if (failure(res, r)) return;
    const old = prev && prev[kind].find((x) => x.id === req.params.iid);
    if (old) await logEvent(req.params.pid, kind, `${noun} quitad${g}: ${itemLabel(old)}`);
    res.json(publicProject(r.project));
  }));
}
// ---------- Archivos adjuntos del proyecto (cuerpo crudo: el nombre va en ?name=) ----------
const rawBody = express.raw({ type: () => true, limit: uploads.LIMITS.fileBytes });
router.post('/api/projects/:pid/files', auth, rawBody, ah(async (req, res) => {
  const meta = uploads.cleanName(req.query.name);
  if (!meta) return res.status(400).json({ error: 'Tipo de archivo no permitido' });
  const buf = req.body;
  if (!Buffer.isBuffer(buf) || !buf.length) return res.status(400).json({ error: 'El archivo está vacío' });
  if (!uploads.contentOk(meta.ext, buf)) return res.status(400).json({ error: 'El contenido no coincide con el tipo de archivo' });
  const file = { id: id(), name: meta.name, stored: await uploads.save(buf), size: buf.length, createdAt: new Date().toISOString() };
  let r;
  try { r = await store.addFile(req.params.pid, file, uploads.LIMITS); }
  catch (e) { await uploads.remove(file.stored); throw e; }
  if (r.code !== 'ok') await uploads.remove(file.stored);
  if (r.code === 'limit') r.code = 'filelimit';
  if (failure(res, r)) return;
  await logEvent(req.params.pid, 'file', 'Documento subido: ' + file.name);
  res.status(201).json(publicProject(r.project));
}));
router.get('/api/projects/:pid/files/:fid', auth, ah(async (req, res) => {
  const f = await store.getFile(req.params.pid, req.params.fid);
  if (!f) return res.status(404).json({ error: 'Archivo no encontrado' });
  const s = uploads.stream(f.stored);
  s.on('error', () => { if (!res.headersSent) res.status(404).json({ error: 'Archivo no encontrado' }); else res.destroy(); });
  s.on('open', () => {
    const ascii = f.name.replace(/[^\x20-\x7e]/g, '_').replace(/["\\%]/g, '_');
    res.set({
      'Content-Type': 'application/octet-stream', 'Content-Length': String(f.size), 'X-Content-Type-Options': 'nosniff',
      'Content-Disposition': `attachment; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(f.name)}`,
    });
    s.pipe(res);
  });
}));
router.delete('/api/projects/:pid/files/:fid', auth, ah(async (req, res) => {
  const prev = await store.getFile(req.params.pid, req.params.fid);
  const r = await store.deleteFile(req.params.pid, req.params.fid);
  if (failure(res, r, 'Archivo no encontrado')) return;
  await uploads.remove(r.stored);
  await logEvent(req.params.pid, 'file', 'Documento quitado: ' + (prev ? prev.name : ''));
  res.json(publicProject(r.project));
}));

// Reordenar: mueve la tarea justo antes de `before` (o al final si es null)
router.post('/api/projects/:pid/tasks/:iid/move', auth, ah(async (req, res) => {
  const before = (req.body || {}).before == null ? null : String(req.body.before).slice(0, 64);
  const pr = await store.getProject(req.params.pid);
  const me = pr && pr.tasks.find((x) => x.id === req.params.iid), target = pr && before && pr.tasks.find((x) => x.id === before);
  if (me && target && (me.parentId || null) !== (target.parentId || null)) return res.status(400).json({ error: 'Solo se puede reordenar dentro del mismo nivel' });
  const r = await store.moveChild(req.params.pid, 'tasks', req.params.iid, before);
  if (failure(res, r, 'Tarea no encontrada')) return;
  res.json(publicProject(r.project));
}));
// El estado de la tarea es todo | doing | done; `done` se mantiene como derivado por compatibilidad con datos antiguos
const setTaskState = (t, st) => { t.status = st; t.done = st === 'done'; };
const prio = (v) => Math.max(0, Math.min(3, parseInt(v, 10) || 0));
listRoutes('tasks',
  (b) => {
    const t = { id: id(), text: str(b.text, 300).trim(), parentId: str(b.parentId, 16) || null, dueDate: str(b.dueDate, 10), priority: prio(b.priority) };
    setTaskState(t, TASK_STATES.includes(b.status) ? b.status : b.done ? 'done' : 'todo'); return t;
  },
  (t, b) => {
    if ('text' in b) t.text = str(b.text, 300).trim() || t.text;
    if (TASK_STATES.includes(b.status)) setTaskState(t, b.status);
    else if ('done' in b) setTaskState(t, !!b.done ? 'done' : 'todo');
    if ('dueDate' in b) { if (b.dueDate !== '' && b.dueDate !== null && !validDate(b.dueDate)) return false; t.dueDate = b.dueDate || ''; }
    if ('priority' in b) t.priority = prio(b.priority);
  },
  async (t, pid) => {
    if (t.dueDate && !validDate(t.dueDate)) return 'La fecha límite no es válida (AAAA-MM-DD)';
    if (!t.parentId) return null;
    const p = await store.getProject(pid), parent = p && p.tasks.find((x) => x.id === t.parentId);
    if (!parent) return 'La tarea padre no existe';
    if (parent.parentId) return 'Solo se permite un nivel de subtareas';
    return null;
  });
listRoutes('branches',
  (b) => ({ id: id(), name: str(b.name, 200).trim(), status: str(b.status, 30) || 'activa', note: str(b.note, 500) }),
  (x, b) => { if ('name' in b) x.name = str(b.name, 200).trim() || x.name; if ('status' in b) x.status = str(b.status, 30) || x.status; if ('note' in b) x.note = str(b.note, 500); });

listRoutes('reminders',
  (b) => ({ id: id(), kind: REMINDER_KINDS.includes(b.kind) ? b.kind : 'otro', label: str(b.label, 120).trim(), dueDate: str(b.dueDate, 10),
    notifyDays: Math.max(0, Math.min(365, b.notifyDays === undefined ? 30 : parseInt(b.notifyDays, 10) || 0)), notes: str(b.notes, 500) }),
  (x, b) => {
    if ('kind' in b) x.kind = REMINDER_KINDS.includes(b.kind) ? b.kind : x.kind;
    if ('label' in b) x.label = str(b.label, 120).trim() || x.label;
    if ('dueDate' in b) { if (!validDate(b.dueDate)) return false; x.dueDate = b.dueDate; }
    if ('notifyDays' in b) x.notifyDays = Math.max(0, Math.min(365, parseInt(b.notifyDays, 10) || 0));
    if ('notes' in b) x.notes = str(b.notes, 500);
  },
  (x) => (validDate(x.dueDate) ? null : 'La fecha de vencimiento no es válida (AAAA-MM-DD)'));

// ---------- Credenciales ----------
function applyCred(c, b) {
  if ('type' in b) c.type = CRED_TYPES.includes(b.type) ? b.type : 'otro';
  for (const [k, max] of [['label', 120], ['host', 300], ['port', 8], ['username', 200], ['notes', 1000]]) if (k in b) c[k] = str(b[k], max);
  if (typeof b.password === 'string' && b.password !== '') { c.secret = encrypt(b.password.slice(0, 1000)); c.rotatedAt = new Date().toISOString(); }
  if (b.clearPassword) { c.secret = ''; c.rotatedAt = null; }
}
router.post('/api/projects/:pid/credentials', auth, ah(async (req, res) => {
  const c = { id: id(), type: 'otro', label: '', host: '', port: '', username: '', secret: '', notes: '', rotatedAt: null, revealCount: 0, lastRevealedAt: null };
  applyCred(c, req.body || {});
  if (!c.label) return res.status(400).json({ error: 'La etiqueta es obligatoria' });
  const r = await store.addChild(req.params.pid, 'credentials', c, 0);
  if (failure(res, r)) return;
  await logEvent(req.params.pid, 'credential', 'Acceso agregado: ' + c.label);
  res.status(201).json(publicCred(c));
}));
router.put('/api/projects/:pid/credentials/:cid', auth, ah(async (req, res) => {
  const r = await store.updateChild(req.params.pid, 'credentials', req.params.cid, (c) => {
    applyCred(c, req.body || {});
    if (!c.label) return false;
  });
  if (failure(res, r, 'Credencial no encontrada')) return;
  if (r.code === 'aborted') return res.status(400).json({ error: 'La etiqueta es obligatoria' });
  await logEvent(req.params.pid, 'credential', `Acceso «${r.item.label}» editado: ` + (changedFields(req.body || {}, CRED_FIELD_NAMES) || 'sin cambios'));
  res.json(publicCred(r.item));
}));
// Importación desde CSV: el navegador lee el archivo y envía solo las filas confirmadas. Todo o nada.
router.post('/api/projects/:pid/credentials/import', auth, jsonImport, ah(async (req, res) => {
  const items = (req.body || {}).items;
  if (!Array.isArray(items) || !items.length) return res.status(400).json({ error: 'No hay accesos para importar' });
  if (items.length > 200) return res.status(400).json({ error: 'Máximo 200 accesos por importación' });
  const list = [];
  for (let i = 0; i < items.length; i++) {
    const b = items[i];
    if (!b || typeof b !== 'object') return res.status(400).json({ error: `Fila ${i + 1}: datos inválidos` });
    const c = { id: id(), type: 'otro', label: '', host: '', port: '', username: '', secret: '', notes: '', rotatedAt: null, revealCount: 0, lastRevealedAt: null };
    applyCred(c, b);
    if (!c.label.trim()) return res.status(400).json({ error: `Fila ${i + 1}: falta la etiqueta` });
    list.push(c);
  }
  const r = await store.addChildren(req.params.pid, 'credentials', list, MAX_ITEMS);
  if (failure(res, r)) return;
  await logEvent(req.params.pid, 'credential', `Importados ${list.length} accesos desde CSV`);
  res.status(201).json({ imported: list.length });
}));
router.delete('/api/projects/:pid/credentials/:cid', auth, ah(async (req, res) => {
  const prev = await store.getProject(req.params.pid);
  const r = await store.deleteChild(req.params.pid, 'credentials', req.params.cid, false);
  if (failure(res, r)) return;
  const old = prev && prev.credentials.find((x) => x.id === req.params.cid);
  if (old) await logEvent(req.params.pid, 'credential', 'Acceso quitado: ' + old.label);
  res.json({ ok: true });
}));
// Marca la credencial como rotada hoy (la contraseña ya se cambió en el sistema de destino)
router.post('/api/projects/:pid/credentials/:cid/rotated', auth, ah(async (req, res) => {
  const r = await store.updateChild(req.params.pid, 'credentials', req.params.cid, (c) => { c.rotatedAt = new Date().toISOString(); });
  if (failure(res, r, 'Credencial no encontrada')) return;
  await logEvent(req.params.pid, 'credential', `Acceso «${r.item.label}» marcado como rotado`);
  res.json(publicCred(r.item));
}));
// La contraseña solo se descifra bajo demanda
router.get('/api/projects/:pid/credentials/:cid/secret', auth, ah(async (req, res) => {
  const p = await store.getProject(req.params.pid);
  if (!p) return res.status(404).json({ error: 'Proyecto no encontrado' });
  const c = p.credentials.find((x) => x.id === req.params.cid);
  if (!c) return res.status(404).json({ error: 'Credencial no encontrada' });
  let password;
  try { password = decrypt(c.secret); }
  catch { return res.status(500).json({ error: 'No se pudo descifrar (¿cambió ENCRYPTION_KEY?)' }); }
  // El registro del revelado es best-effort: si falla, igual se entrega la contraseña
  try { await store.touchReveal(req.params.pid, c.id); } catch (e) { console.error('revelados:', e.code || e.message); }
  await logEvent(req.params.pid, 'reveal', 'Contraseña vista: ' + c.label);
  res.json({ password });
}));

// ---------- Bitácora ----------
router.get('/api/projects/:pid/activity', auth, ah(async (req, res) => {
  if (!(await store.getProject(req.params.pid))) return res.status(404).json({ error: 'Proyecto no encontrado' });
  const limit = Math.max(1, Math.min(200, parseInt(req.query.limit, 10) || 50));
  res.json(await store.listActivity(req.params.pid, limit));
}));

// ---------- Ramas de GitHub ----------
router.post('/api/projects/:pid/sync-branches', auth, ah(async (req, res) => {
  const first = await store.getProject(req.params.pid);
  if (!first) return res.status(404).json({ error: 'Proyecto no encontrado' });
  let names;
  try { names = await fetchBranches(first.repoUrl); }
  catch (e) { return res.status(502).json({ error: e.message }); }
  // Tras esperar a GitHub, los datos pudieron cambiar: la capa de datos relee el proyecto antes de modificarlo
  const r = await store.syncBranches(req.params.pid, names, id);
  if (failure(res, r)) return;
  await logEvent(req.params.pid, 'branches', 'Ramas sincronizadas con GitHub');
  res.json(publicProject(r.project));
}));

// ---------- Respaldo y avisos ----------
// Exporta todo (cifrado con una passphrase). Exige la contraseña de la cuenta y comparte el límite de intentos con el login.
router.post('/api/backup', auth, ah(async (req, res) => {
  const ip = req.ip;
  if (rateLimited(ip)) return res.status(429).json({ error: 'Demasiados intentos. Espera 15 minutos.' });
  const { password, passphrase } = req.body || {};
  if (typeof password !== 'string' || typeof passphrase !== 'string') return res.status(400).json({ error: 'Datos inválidos' });
  if (!bcrypt.compareSync(password, req.user.hash)) {
    attempts.set(ip, [...(attempts.get(ip) || []), Date.now()]);
    return res.status(401).json({ error: 'La contraseña de la cuenta es incorrecta' });
  }
  if (passphrase.length < backup.MIN_PASSPHRASE) return res.status(400).json({ error: 'La clave del respaldo debe tener al menos ' + backup.MIN_PASSPHRASE + ' caracteres' });
  const body = backup.seal(backup.snapshot(await store.listProjects()), passphrase);
  await logEvent(null, 'export', 'Respaldo exportado');
  res.set({ 'Content-Type': 'application/octet-stream', 'Content-Disposition': `attachment; filename="respaldo-proyectos-${new Date().toISOString().slice(0, 10)}.pcbackup"` });
  res.send(body);
}));
router.get('/api/alerts', auth, ah(async (req, res) => {
  const today = /^\d{4}-\d{2}-\d{2}$/.test(req.query.today || '') ? req.query.today : new Date().toISOString().slice(0, 10);
  const last = await store.lastEvent(null, 'export');
  res.json(computeAlerts({ projects: await store.listProjects(), today, lastBackupAt: last ? last.at : null }));
}));

// Comprobación manual de la URL guardada (nunca se acepta una URL del cliente). Una a la vez y como máximo 10 por minuto.
let checking = false;
const checkTimes = [];
router.post('/api/projects/:pid/check', auth, ah(async (req, res) => {
  const target = (req.body || {}).target;
  if (target !== 'prod' && target !== 'staging') return res.status(400).json({ error: 'Destino inválido' });
  const p = await store.getProject(req.params.pid);
  if (!p) return res.status(404).json({ error: 'Proyecto no encontrado' });
  const url = target === 'prod' ? p.prodUrl : p.stagingUrl;
  if (!url) return res.status(400).json({ error: 'El proyecto no tiene esa URL' });
  const now = Date.now();
  while (checkTimes.length && now - checkTimes[0] > 60000) checkTimes.shift();
  if (checking || checkTimes.length >= 10) return res.status(429).json({ error: 'Demasiadas comprobaciones seguidas. Espera un momento.' });
  checking = true; checkTimes.push(now);
  let r;
  try {
    // Exenciones solo para pruebas automáticas (nunca en producción)
    const allowHosts = process.env.NODE_ENV === 'test' && process.env.NETCHECK_TEST_ALLOW ? process.env.NETCHECK_TEST_ALLOW.split(',') : [];
    r = await netcheck.check(url, { allowHosts });
  } finally { checking = false; }
  await store.saveUrlCheck(req.params.pid, target, r);
  await logEvent(req.params.pid, 'check', `URL de ${target === 'prod' ? 'producción' : 'staging'} comprobada: ` + (r.code ? 'HTTP ' + r.code : r.errorKind));
  res.json({ code: r.code, ms: r.ms, errorKind: r.errorKind, sslExpires: r.sslExpires, checkedAt: new Date().toISOString() });
}));

// Estado del repositorio: PR abiertos, último commit de la rama por defecto y su CI
router.get('/api/projects/:pid/github', auth, ah(async (req, res) => {
  const p = await store.getProject(req.params.pid);
  if (!p) return res.status(404).json({ error: 'Proyecto no encontrado' });
  if (!parseRepo(p.repoUrl)) return res.status(400).json({ error: 'El proyecto no tiene una URL de repositorio de GitHub' });
  try { res.json(await fetchRepoInfo(p.repoUrl)); }
  catch (e) { res.status(502).json({ error: e.message }); }
}));

// ---------- Frontend ----------
const PUB = path.join(__dirname, 'public');
const indexHtml = fs.readFileSync(path.join(PUB, 'index.html'), 'utf8').replace('__BASE__', (BASE || '') + '/');
router.get('/', (req, res) => res.type('html').send(indexHtml));
router.use(express.static(PUB, { index: false }));

app.use(BASE || '/', router);
if (BASE) app.get('/', (req, res) => res.redirect(BASE + '/'));
app.use((err, req, res, next) => {
  if (err && err.type === 'entity.too.large') return res.status(413).json({ error: 'El archivo supera el máximo de ' + (uploads.LIMITS.fileBytes / 1048576) + ' MB' });
  console.error(err);
  res.status(500).json({ error: 'Error interno' });
});

const port = process.env.PORT || 3000;
(async () => {
  await store.init();
  // Primer usuario sin terminal: si no hay usuarios y existen ADMIN_USER / ADMIN_PASSWORD, se crea al arrancar.
  if (!(await store.countUsers()) && process.env.ADMIN_USER && process.env.ADMIN_PASSWORD) {
    if (process.env.ADMIN_PASSWORD.length < 10) {
      console.error('ADMIN_PASSWORD debe tener al menos 10 caracteres; no se creó el usuario.');
    } else {
      await store.createUser({ id: id(), username: process.env.ADMIN_USER.trim().toLowerCase().slice(0, 100), hash: bcrypt.hashSync(process.env.ADMIN_PASSWORD, 12) });
      console.log('Usuario inicial creado. Ya puedes borrar ADMIN_USER y ADMIN_PASSWORD de las variables de entorno.');
    }
  }
  app.listen(port, () => console.log(`Control de proyectos en http://localhost:${port}${BASE}/ (almacenamiento: ${store.mode})`));
})().catch((e) => { console.error('No se pudo iniciar:', e.message); process.exit(1); });
