require('dotenv').config({ path: require('path').join(__dirname, '.env') });
const fs = require('fs');
const path = require('path');
const express = require('express');
const bcrypt = require('bcryptjs');
const store = require('./lib/store');
const { encrypt, decrypt, sign, safeEqual, id } = require('./lib/crypto');
const { fetchBranches } = require('./lib/github');
const uploads = require('./lib/uploads');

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
router.use(express.json({ limit: '200kb' }));

// Las rutas async pasan sus errores al manejador global (siempre responde 'Error interno')
const ah = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

// ---------- Sesión (cookie firmada, sin estado) ----------
function parseCookies(req) {
  return Object.fromEntries((req.headers.cookie || '').split(';').map((c) => c.trim().split(/=(.*)/s).slice(0, 2)).filter((p) => p[0]));
}
// Identificador derivado del hash de la contraseña: al cambiarla, las cookies anteriores dejan de valer (nunca se incluye el hash)
const pwStamp = (hash) => sign('pw:' + hash).slice(0, 16);
function setSession(res, user) {
  const payload = Buffer.from(JSON.stringify({ u: user.id, p: pwStamp(user.hash), e: Date.now() + SESSION_MS })).toString('base64url');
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
  if (!user || typeof s.p !== 'string' || !safeEqual(s.p, pwStamp(user.hash))) return null;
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
    attempts.get(ip).push(Date.now());
    return res.status(401).json({ error: 'Usuario o contraseña incorrectos' });
  }
  attempts.delete(ip);
  setSession(res, user);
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
router.get('/api/me', auth, (req, res) => res.json({ username: req.user.username }));

// Cambio de contraseña: exige la actual; comparte el límite de intentos fallidos con el login
router.post('/api/password', auth, ah(async (req, res) => {
  const ip = req.ip;
  if (rateLimited(ip)) return res.status(429).json({ error: 'Demasiados intentos. Espera 15 minutos.' });
  const { currentPassword, newPassword } = req.body || {};
  if (typeof currentPassword !== 'string' || typeof newPassword !== 'string') return res.status(400).json({ error: 'Datos inválidos' });
  if (!bcrypt.compareSync(currentPassword, req.user.hash)) {
    attempts.get(ip).push(Date.now());
    return res.status(401).json({ error: 'La contraseña actual es incorrecta' });
  }
  if (newPassword.length < 10) return res.status(400).json({ error: 'La nueva contraseña debe tener al menos 10 caracteres' });
  if (Buffer.byteLength(newPassword, 'utf8') > 72) return res.status(400).json({ error: 'La nueva contraseña es demasiado larga (máximo 72 bytes)' });
  if (newPassword === currentPassword) return res.status(400).json({ error: 'La nueva contraseña debe ser distinta de la actual' });
  const hash = bcrypt.hashSync(newPassword, 12);
  await store.updateUserHash(req.user.id, hash);
  setSession(res, { id: req.user.id, hash });
  res.json({ ok: true });
}));

// ---------- Helpers de proyectos ----------
const str = (v, max = 2000) => (v == null ? '' : String(v).slice(0, max));
const STATUSES = ['idea', 'desarrollo', 'pausado', 'produccion', 'terminado'];
const TASK_STATES = ['todo', 'doing', 'done'];
const CRED_TYPES = ['servidor', 'ssh', 'ftp', 'panel', 'base_datos', 'usuario', 'api', 'otro'];
const MAX_ITEMS = 200;

function publicCred(c) {
  const { secret, ...rest } = c;
  return { ...rest, hasPassword: !!secret };
}
// Los adjuntos nunca exponen su clave en disco (`stored`)
const publicTask = (t) => ({ ...t, files: (t.files || []).map(({ id, name, size, createdAt }) => ({ id, name, size, createdAt })) });
function publicProject(p) {
  return { ...p, tasks: (p.tasks || []).map(publicTask), credentials: (p.credentials || []).map(publicCred) };
}
// Claves en disco de los adjuntos de un proyecto (o de una de sus tareas), para borrarlos tras eliminar los datos
const storedOf = (p, tid) => (p ? p.tasks : []).filter((t) => !tid || t.id === tid).flatMap((t) => (t.files || []).map((f) => f.stored));
function applyProjectFields(p, b) {
  if ('name' in b) p.name = str(b.name, 120).trim();
  if ('description' in b) p.description = str(b.description);
  if ('status' in b && STATUSES.includes(b.status)) p.status = b.status;
  if ('progress' in b) p.progress = Math.max(0, Math.min(100, parseInt(b.progress, 10) || 0));
  for (const k of ['repoUrl', 'prodUrl', 'stagingUrl', 'notes']) if (k in b) p[k] = str(b[k], k === 'notes' ? 10000 : 500);
}
// Traduce el resultado de la capa de datos a una respuesta de error (o null si todo fue bien)
function failure(res, r, itemMsg = 'No encontrado') {
  if (r.code === 'noproject') return res.status(404).json({ error: 'Proyecto no encontrado' });
  if (r.code === 'noitem') return res.status(404).json({ error: itemMsg });
  if (r.code === 'limit') return res.status(400).json({ error: 'Límite de ' + MAX_ITEMS + ' elementos' });
  if (r.code === 'filelimit') return res.status(409).json({ error: 'La tarea ya tiene el máximo de ' + uploads.LIMITS.perTask + ' archivos' });
  if (r.code === 'quota') return res.status(409).json({ error: 'Se alcanzó el espacio total disponible para archivos' });
  return null;
}

// ---------- API de proyectos ----------
router.get('/api/meta', auth, (req, res) => res.json({ statuses: STATUSES, taskStates: TASK_STATES, credTypes: CRED_TYPES }));
router.get('/api/projects', auth, ah(async (req, res) => res.json((await store.listProjects()).map(publicProject))));

router.post('/api/projects', auth, ah(async (req, res) => {
  const p = { id: id(), name: '', description: '', status: 'idea', progress: 0, repoUrl: '', prodUrl: '', stagingUrl: '', notes: '',
    tasks: [], branches: [], credentials: [], createdAt: new Date().toISOString() };
  applyProjectFields(p, req.body || {});
  if (!p.name) return res.status(400).json({ error: 'El nombre es obligatorio' });
  p.updatedAt = p.createdAt;
  await store.createProject(p);
  res.status(201).json(publicProject(p));
}));

router.put('/api/projects/:pid', auth, ah(async (req, res) => {
  const r = await store.updateProject(req.params.pid, (p) => {
    applyProjectFields(p, req.body || {});
    if (!p.name) return false;
  });
  if (failure(res, r)) return;
  if (r.code === 'aborted') return res.status(400).json({ error: 'El nombre es obligatorio' });
  res.json(publicProject(r.project));
}));

router.delete('/api/projects/:pid', auth, ah(async (req, res) => {
  const files = storedOf(await store.getProject(req.params.pid));
  const r = await store.deleteProject(req.params.pid);
  if (failure(res, r)) return;
  await uploads.removeAll(files);
  res.json({ ok: true });
}));

// ---------- Tareas y ramas (operaciones individuales: nunca se reemplaza la lista completa) ----------
function listRoutes(kind, make, patch) {
  router.post(`/api/projects/:pid/${kind}`, auth, ah(async (req, res) => {
    const item = make(req.body || {});
    if (!item.text && !item.name) return res.status(400).json({ error: 'Falta el texto o el nombre' });
    const r = await store.addChild(req.params.pid, kind, item, MAX_ITEMS);
    if (failure(res, r)) return;
    res.status(201).json(publicProject(r.project));
  }));
  router.put(`/api/projects/:pid/${kind}/:iid`, auth, ah(async (req, res) => {
    const r = await store.updateChild(req.params.pid, kind, req.params.iid, (item) => patch(item, req.body || {}));
    if (failure(res, r)) return;
    res.json(publicProject(r.project));
  }));
  router.delete(`/api/projects/:pid/${kind}/:iid`, auth, ah(async (req, res) => {
    const r = await store.deleteChild(req.params.pid, kind, req.params.iid);
    if (failure(res, r)) return;
    res.json(publicProject(r.project));
  }));
}
// Borrar una tarea borra también sus archivos del disco
router.delete('/api/projects/:pid/tasks/:iid', auth, ah(async (req, res) => {
  const files = storedOf(await store.getProject(req.params.pid), req.params.iid);
  const r = await store.deleteChild(req.params.pid, 'tasks', req.params.iid);
  if (failure(res, r)) return;
  await uploads.removeAll(files);
  res.json(publicProject(r.project));
}));

// ---------- Archivos adjuntos de tareas (cuerpo crudo: el nombre va en ?name=) ----------
const rawBody = express.raw({ type: () => true, limit: uploads.LIMITS.fileBytes });
router.post('/api/projects/:pid/tasks/:tid/files', auth, rawBody, ah(async (req, res) => {
  const meta = uploads.cleanName(req.query.name);
  if (!meta) return res.status(400).json({ error: 'Tipo de archivo no permitido' });
  const buf = req.body;
  if (!Buffer.isBuffer(buf) || !buf.length) return res.status(400).json({ error: 'El archivo está vacío' });
  if (!uploads.contentOk(meta.ext, buf)) return res.status(400).json({ error: 'El contenido no coincide con el tipo de archivo' });
  const file = { id: id(), name: meta.name, stored: await uploads.save(buf), size: buf.length, createdAt: new Date().toISOString() };
  let r;
  try { r = await store.addFile(req.params.pid, req.params.tid, file, uploads.LIMITS); }
  catch (e) { await uploads.remove(file.stored); throw e; }
  if (r.code !== 'ok') await uploads.remove(file.stored);
  if (r.code === 'limit') r.code = 'filelimit';
  if (failure(res, r, 'Tarea no encontrada')) return;
  res.status(201).json(publicProject(r.project));
}));
router.get('/api/projects/:pid/tasks/:tid/files/:fid', auth, ah(async (req, res) => {
  const f = await store.getFile(req.params.pid, req.params.tid, req.params.fid);
  if (!f) return res.status(404).json({ error: 'Archivo no encontrado' });
  const s = uploads.stream(f.stored);
  s.on('error', (e) => { if (!res.headersSent) res.status(404).json({ error: 'Archivo no encontrado' }); else res.destroy(); });
  s.on('open', () => {
    const ascii = f.name.replace(/[^\x20-\x7e]/g, '_').replace(/["\\%]/g, '_');
    res.set({
      'Content-Type': 'application/octet-stream', 'Content-Length': String(f.size), 'X-Content-Type-Options': 'nosniff',
      'Content-Disposition': `attachment; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(f.name)}`,
    });
    s.pipe(res);
  });
}));
router.delete('/api/projects/:pid/tasks/:tid/files/:fid', auth, ah(async (req, res) => {
  const r = await store.deleteFile(req.params.pid, req.params.tid, req.params.fid);
  if (failure(res, r, 'Archivo no encontrado')) return;
  await uploads.remove(r.stored);
  res.json(publicProject(r.project));
}));

// El estado de la tarea es todo | doing | done; `done` se mantiene como derivado por compatibilidad con datos antiguos
const setTaskState = (t, st) => { t.status = st; t.done = st === 'done'; };
listRoutes('tasks',
  (b) => { const t = { id: id(), text: str(b.text, 300).trim() }; setTaskState(t, TASK_STATES.includes(b.status) ? b.status : b.done ? 'done' : 'todo'); return t; },
  (t, b) => {
    if ('text' in b) t.text = str(b.text, 300).trim() || t.text;
    if (TASK_STATES.includes(b.status)) setTaskState(t, b.status);
    else if ('done' in b) setTaskState(t, !!b.done ? 'done' : 'todo');
  });
listRoutes('branches',
  (b) => ({ id: id(), name: str(b.name, 200).trim(), status: str(b.status, 30) || 'activa', note: str(b.note, 500) }),
  (x, b) => { if ('name' in b) x.name = str(b.name, 200).trim() || x.name; if ('status' in b) x.status = str(b.status, 30) || x.status; if ('note' in b) x.note = str(b.note, 500); });

// ---------- Credenciales ----------
function applyCred(c, b) {
  if ('type' in b) c.type = CRED_TYPES.includes(b.type) ? b.type : 'otro';
  for (const [k, max] of [['label', 120], ['host', 300], ['port', 8], ['username', 200], ['notes', 1000]]) if (k in b) c[k] = str(b[k], max);
  if (typeof b.password === 'string' && b.password !== '') c.secret = encrypt(b.password.slice(0, 1000));
  if (b.clearPassword) c.secret = '';
}
router.post('/api/projects/:pid/credentials', auth, ah(async (req, res) => {
  const c = { id: id(), type: 'otro', label: '', host: '', port: '', username: '', secret: '', notes: '' };
  applyCred(c, req.body || {});
  if (!c.label) return res.status(400).json({ error: 'La etiqueta es obligatoria' });
  const r = await store.addChild(req.params.pid, 'credentials', c, 0);
  if (failure(res, r)) return;
  res.status(201).json(publicCred(c));
}));
router.put('/api/projects/:pid/credentials/:cid', auth, ah(async (req, res) => {
  const r = await store.updateChild(req.params.pid, 'credentials', req.params.cid, (c) => {
    applyCred(c, req.body || {});
    if (!c.label) return false;
  });
  if (failure(res, r, 'Credencial no encontrada')) return;
  if (r.code === 'aborted') return res.status(400).json({ error: 'La etiqueta es obligatoria' });
  res.json(publicCred(r.item));
}));
router.delete('/api/projects/:pid/credentials/:cid', auth, ah(async (req, res) => {
  const r = await store.deleteChild(req.params.pid, 'credentials', req.params.cid, false);
  if (failure(res, r)) return;
  res.json({ ok: true });
}));
// La contraseña solo se descifra bajo demanda
router.get('/api/projects/:pid/credentials/:cid/secret', auth, ah(async (req, res) => {
  const p = await store.getProject(req.params.pid);
  if (!p) return res.status(404).json({ error: 'Proyecto no encontrado' });
  const c = p.credentials.find((x) => x.id === req.params.cid);
  if (!c) return res.status(404).json({ error: 'Credencial no encontrada' });
  try { res.json({ password: decrypt(c.secret) }); }
  catch { res.status(500).json({ error: 'No se pudo descifrar (¿cambió ENCRYPTION_KEY?)' }); }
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
  res.json(publicProject(r.project));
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
