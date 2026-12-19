require('dotenv').config({ path: require('path').join(__dirname, '.env') });
const fs = require('fs');
const path = require('path');
const express = require('express');
const bcrypt = require('bcryptjs');
const store = require('./lib/store');
const { encrypt, decrypt, sign, safeEqual, id } = require('./lib/crypto');
const { fetchBranches } = require('./lib/github');

if (!process.env.SESSION_SECRET || process.env.SESSION_SECRET.length < 16 || process.env.SESSION_SECRET === 'cambiame') {
  console.error('SESSION_SECRET no definida o débil. Copia .env.example a .env y complétalo.');
  process.exit(1);
}
decrypt(encrypt('test')); // falla temprano si ENCRYPTION_KEY es inválida

// Primer usuario sin terminal: si no hay usuarios y existen ADMIN_USER / ADMIN_PASSWORD, se crea al arrancar.
if (!store.db.users.length && process.env.ADMIN_USER && process.env.ADMIN_PASSWORD) {
  if (process.env.ADMIN_PASSWORD.length < 10) {
    console.error('ADMIN_PASSWORD debe tener al menos 10 caracteres; no se creó el usuario.');
  } else {
    store.db.users.push({ id: id(), username: process.env.ADMIN_USER.trim().toLowerCase(), hash: bcrypt.hashSync(process.env.ADMIN_PASSWORD, 12) });
    store.save();
    console.log('Usuario inicial creado. Ya puedes borrar ADMIN_USER y ADMIN_PASSWORD de las variables de entorno.');
  }
}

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

// ---------- Sesión (cookie firmada, sin estado) ----------
function parseCookies(req) {
  return Object.fromEntries((req.headers.cookie || '').split(';').map((c) => c.trim().split(/=(.*)/s).slice(0, 2)).filter((p) => p[0]));
}
function setSession(res, userId) {
  const payload = Buffer.from(JSON.stringify({ u: userId, e: Date.now() + SESSION_MS })).toString('base64url');
  res.cookie('sid', payload + '.' + sign(payload), {
    httpOnly: true, sameSite: 'strict', secure: SECURE, path: BASE || '/', maxAge: SESSION_MS,
  });
}
function currentUser(req) {
  const [payload, sig] = (parseCookies(req).sid || '').split('.');
  if (!payload || !sig || !safeEqual(sig, sign(payload))) return null;
  try {
    const s = JSON.parse(Buffer.from(payload, 'base64url').toString());
    if (s.e < Date.now()) return null;
    return store.db.users.find((u) => u.id === s.u) || null;
  } catch { return null; }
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

router.post('/api/login', (req, res) => {
  const ip = req.ip;
  if (rateLimited(ip)) return res.status(429).json({ error: 'Demasiados intentos. Espera 15 minutos.' });
  const { username = '', password = '' } = req.body || {};
  const user = store.db.users.find((u) => u.username === String(username).trim().toLowerCase());
  const ok = bcrypt.compareSync(String(password), user ? user.hash : DUMMY_HASH) && user;
  if (!ok) {
    attempts.get(ip).push(Date.now());
    return res.status(401).json({ error: 'Usuario o contraseña incorrectos' });
  }
  attempts.delete(ip);
  setSession(res, user.id);
  res.json({ username: user.username });
});
router.post('/api/logout', (req, res) => {
  res.clearCookie('sid', { path: BASE || '/' });
  res.json({ ok: true });
});

const auth = (req, res, next) => {
  const u = currentUser(req);
  if (!u) return res.status(401).json({ error: 'No autenticado' });
  req.user = u;
  next();
};
router.get('/api/me', auth, (req, res) => res.json({ username: req.user.username }));

// ---------- Helpers de proyectos ----------
const str = (v, max = 2000) => (v == null ? '' : String(v).slice(0, max));
const STATUSES = ['idea', 'desarrollo', 'pausado', 'produccion', 'terminado'];
const TASK_STATES = ['todo', 'doing', 'done'];
const CRED_TYPES = ['servidor', 'ssh', 'ftp', 'panel', 'base_datos', 'usuario', 'api', 'otro'];

function publicCred(c) {
  const { secret, ...rest } = c;
  return { ...rest, hasPassword: !!secret };
}
function publicProject(p) {
  return { ...p, credentials: (p.credentials || []).map(publicCred) };
}
function applyProjectFields(p, b) {
  if ('name' in b) p.name = str(b.name, 120).trim();
  if ('description' in b) p.description = str(b.description);
  if ('status' in b && STATUSES.includes(b.status)) p.status = b.status;
  if ('progress' in b) p.progress = Math.max(0, Math.min(100, parseInt(b.progress, 10) || 0));
  for (const k of ['repoUrl', 'prodUrl', 'stagingUrl', 'notes']) if (k in b) p[k] = str(b[k], k === 'notes' ? 10000 : 500);
}
function findProject(req, res) {
  const p = store.db.projects.find((x) => x.id === req.params.pid);
  if (!p) res.status(404).json({ error: 'Proyecto no encontrado' });
  return p;
}

// ---------- API de proyectos ----------
router.get('/api/meta', auth, (req, res) => res.json({ statuses: STATUSES, taskStates: TASK_STATES, credTypes: CRED_TYPES }));
router.get('/api/projects', auth, (req, res) => res.json(store.db.projects.map(publicProject)));

router.post('/api/projects', auth, (req, res) => {
  const p = { id: id(), name: '', description: '', status: 'idea', progress: 0, repoUrl: '', prodUrl: '', stagingUrl: '', notes: '',
    tasks: [], branches: [], credentials: [], createdAt: new Date().toISOString() };
  applyProjectFields(p, req.body || {});
  if (!p.name) return res.status(400).json({ error: 'El nombre es obligatorio' });
  p.updatedAt = p.createdAt;
  store.db.projects.push(p);
  store.save();
  res.status(201).json(publicProject(p));
});

router.put('/api/projects/:pid', auth, (req, res) => {
  const p = findProject(req, res); if (!p) return;
  applyProjectFields(p, req.body || {});
  if (!p.name) return res.status(400).json({ error: 'El nombre es obligatorio' });
  p.updatedAt = new Date().toISOString();
  store.save();
  res.json(publicProject(p));
});

router.delete('/api/projects/:pid', auth, (req, res) => {
  const i = store.db.projects.findIndex((x) => x.id === req.params.pid);
  if (i < 0) return res.status(404).json({ error: 'Proyecto no encontrado' });
  store.db.projects.splice(i, 1);
  store.save();
  res.json({ ok: true });
});

// ---------- Tareas y ramas (operaciones individuales: nunca se reemplaza la lista completa) ----------
function listRoutes(kind, make, patch) {
  router.post(`/api/projects/:pid/${kind}`, auth, (req, res) => {
    const p = findProject(req, res); if (!p) return;
    const item = make(req.body || {});
    if (!item.text && !item.name) return res.status(400).json({ error: 'Falta el texto o el nombre' });
    if (p[kind].length >= 200) return res.status(400).json({ error: 'Límite de 200 elementos' });
    p[kind].push(item);
    p.updatedAt = new Date().toISOString();
    store.save();
    res.status(201).json(publicProject(p));
  });
  router.put(`/api/projects/:pid/${kind}/:iid`, auth, (req, res) => {
    const p = findProject(req, res); if (!p) return;
    const item = p[kind].find((x) => x.id === req.params.iid);
    if (!item) return res.status(404).json({ error: 'No encontrado' });
    patch(item, req.body || {});
    p.updatedAt = new Date().toISOString();
    store.save();
    res.json(publicProject(p));
  });
  router.delete(`/api/projects/:pid/${kind}/:iid`, auth, (req, res) => {
    const p = findProject(req, res); if (!p) return;
    p[kind] = p[kind].filter((x) => x.id !== req.params.iid);
    p.updatedAt = new Date().toISOString();
    store.save();
    res.json(publicProject(p));
  });
}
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
router.post('/api/projects/:pid/credentials', auth, (req, res) => {
  const p = findProject(req, res); if (!p) return;
  const c = { id: id(), type: 'otro', label: '', host: '', port: '', username: '', secret: '', notes: '' };
  applyCred(c, req.body || {});
  if (!c.label) return res.status(400).json({ error: 'La etiqueta es obligatoria' });
  p.credentials.push(c);
  p.updatedAt = new Date().toISOString();
  store.save();
  res.status(201).json(publicCred(c));
});
router.put('/api/projects/:pid/credentials/:cid', auth, (req, res) => {
  const p = findProject(req, res); if (!p) return;
  const c = p.credentials.find((x) => x.id === req.params.cid);
  if (!c) return res.status(404).json({ error: 'Credencial no encontrada' });
  applyCred(c, req.body || {});
  if (!c.label) return res.status(400).json({ error: 'La etiqueta es obligatoria' });
  p.updatedAt = new Date().toISOString();
  store.save();
  res.json(publicCred(c));
});
router.delete('/api/projects/:pid/credentials/:cid', auth, (req, res) => {
  const p = findProject(req, res); if (!p) return;
  p.credentials = p.credentials.filter((x) => x.id !== req.params.cid);
  store.save();
  res.json({ ok: true });
});
// La contraseña solo se descifra bajo demanda
router.get('/api/projects/:pid/credentials/:cid/secret', auth, (req, res) => {
  const p = findProject(req, res); if (!p) return;
  const c = p.credentials.find((x) => x.id === req.params.cid);
  if (!c) return res.status(404).json({ error: 'Credencial no encontrada' });
  try { res.json({ password: decrypt(c.secret) }); }
  catch { res.status(500).json({ error: 'No se pudo descifrar (¿cambió ENCRYPTION_KEY?)' }); }
});

// ---------- Ramas de GitHub ----------
router.post('/api/projects/:pid/sync-branches', auth, async (req, res) => {
  const first = findProject(req, res); if (!first) return;
  try {
    const names = await fetchBranches(first.repoUrl);
    // Tras esperar a GitHub, los datos pudieron cambiar: se vuelve a leer el proyecto antes de modificarlo
    const p = store.db.projects.find((x) => x.id === req.params.pid);
    if (!p) return res.status(404).json({ error: 'Proyecto no encontrado' });
    const known = new Set(p.branches.map((b) => b.name));
    for (const n of names) if (!known.has(n)) p.branches.push({ id: id(), name: n, status: 'activa', note: '' });
    for (const b of p.branches) if (!names.includes(b.name) && b.status === 'activa') b.status = 'eliminada';
    p.updatedAt = new Date().toISOString();
    store.save();
    res.json(publicProject(p));
  } catch (e) { res.status(502).json({ error: e.message }); }
});

// ---------- Frontend ----------
const PUB = path.join(__dirname, 'public');
const indexHtml = fs.readFileSync(path.join(PUB, 'index.html'), 'utf8').replace('__BASE__', (BASE || '') + '/');
router.get('/', (req, res) => res.type('html').send(indexHtml));
router.use(express.static(PUB, { index: false }));

app.use(BASE || '/', router);
if (BASE) app.get('/', (req, res) => res.redirect(BASE + '/'));
app.use((err, req, res, next) => { console.error(err); res.status(500).json({ error: 'Error interno' }); });

const port = process.env.PORT || 3000;
app.listen(port, () => console.log(`Control de proyectos en http://localhost:${port}${BASE}/`));
