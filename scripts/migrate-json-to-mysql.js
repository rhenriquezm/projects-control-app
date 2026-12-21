// Migra data/db.json a MySQL.
//   Modo A (inserta en MySQL, requiere DB_* en el .env):  node scripts/migrate-json-to-mysql.js [db.json]
//   Modo B (genera un .sql para phpMyAdmin):              node scripts/migrate-json-to-mysql.js --sql [salida.sql] [db.json]
// Es idempotente: se puede repetir sin duplicar datos. Los secretos cifrados se copian tal cual.
require('dotenv').config({ path: require('path').join(__dirname, '..', '.env') });
const fs = require('fs');
const path = require('path');

const STATUSES = ['idea', 'desarrollo', 'pausado', 'produccion', 'terminado'];
const TASK_STATES = ['todo', 'doing', 'done'];
const CRED_TYPES = ['servidor', 'ssh', 'ftp', 'panel', 'base_datos', 'usuario', 'api', 'otro'];
const s = (v, max) => (v == null ? '' : String(v)).slice(0, max);
const date = (v, fallback) => { const d = new Date(v); return v && !isNaN(d) ? d : fallback; };
const fmt = (d) => d.toISOString().replace('T', ' ').replace('Z', '');
const checkId = (v, what) => {
  if (typeof v !== 'string' || !v || v.length > 16) throw new Error('Id inválido en ' + what + ': ' + JSON.stringify(v));
  return v;
};

// Convierte el contenido de db.json en filas listas para insertar (misma lógica de límites que la app)
function normalize(json, now = new Date()) {
  const out = { users: [], projects: [], tasks: [], branches: [], credentials: [], reminders: [] };
  const seen = { users: new Set(), names: new Set(), projects: new Set(), tasks: new Set(), creds: new Set(), branches: new Set(), reminders: new Set() };
  for (const u of json.users || []) {
    const id = checkId(u.id, 'usuario'), username = s(u.username, 100).trim().toLowerCase();
    if (!username || !u.hash || seen.users.has(id) || seen.names.has(username)) continue;
    seen.users.add(id); seen.names.add(username);
    out.users.push({ id, username, hash: s(u.hash, 100), created_at: date(u.createdAt, now) });
  }
  for (const p of json.projects || []) {
    const id = checkId(p.id, 'proyecto');
    if (seen.projects.has(id)) continue;
    seen.projects.add(id);
    const created = date(p.createdAt, now);
    out.projects.push({
      id, name: s(p.name, 120).trim() || '(sin nombre)', description: s(p.description, 2000),
      status: STATUSES.includes(p.status) ? p.status : 'idea',
      progress: Math.max(0, Math.min(100, parseInt(p.progress, 10) || 0)),
      repo_url: s(p.repoUrl, 500), prod_url: s(p.prodUrl, 500), staging_url: s(p.stagingUrl, 500),
      notes: s(p.notes, 10000), client: s(p.client, 120).trim(), tags: JSON.stringify((Array.isArray(p.tags) ? p.tags : []).map((t) => s(t, 30)).slice(0, 10)),
      created_at: created, updated_at: date(p.updatedAt, created),
    });
    // Las subtareas se insertan después de sus padres (clave foránea); `position` conserva el orden original
    const taskIds = new Set((p.tasks || []).filter((t) => !t.parentId).map((t) => t.id));
    const ordered = (p.tasks || []).map((t, i) => [t, i]).sort((a, b) => (a[0].parentId ? 1 : 0) - (b[0].parentId ? 1 : 0));
    ordered.forEach(([t, i]) => {
      const tid = checkId(t.id, 'tarea');
      if (seen.tasks.has(tid)) return; seen.tasks.add(tid);
      // Tareas antiguas solo tienen `done`; las nuevas tienen `status`
      const status = TASK_STATES.includes(t.status) ? t.status : t.done ? 'done' : 'todo';
      out.tasks.push({ id: tid, project_id: id, text: s(t.text, 300), status, position: i + 1,
        parent_id: t.parentId && taskIds.has(t.parentId) ? t.parentId : null, due_date: /^\d{4}-\d{2}-\d{2}$/.test(t.dueDate || '') ? t.dueDate : null,
        priority: Math.max(0, Math.min(3, parseInt(t.priority, 10) || 0)) });
    });
    (p.branches || []).forEach((b, i) => {
      const bid = checkId(b.id, 'rama'), name = s(b.name, 200);
      const key = id + '\u0000' + name;
      if (!name || seen.branches.has(key)) return; seen.branches.add(key);
      out.branches.push({ id: bid, project_id: id, name, status: s(b.status, 30) || 'activa', note: s(b.note, 500), position: i + 1 });
    });
    (p.reminders || []).forEach((r, i) => {
      const rid = checkId(r.id, 'vencimiento');
      if (seen.reminders.has(rid) || !/^\d{4}-\d{2}-\d{2}$/.test(r.dueDate || '')) return; seen.reminders.add(rid);
      out.reminders.push({ id: rid, project_id: id, kind: s(r.kind, 20) || 'otro', label: s(r.label, 120) || '(sin etiqueta)', due_date: r.dueDate,
        notify_days: Math.max(0, Math.min(365, parseInt(r.notifyDays, 10) || 0)), notes: s(r.notes, 500), position: i + 1 });
    });
    (p.credentials || []).forEach((c, i) => {
      const cid = checkId(c.id, 'credencial');
      if (seen.creds.has(cid)) return; seen.creds.add(cid);
      out.credentials.push({
        id: cid, project_id: id, type: CRED_TYPES.includes(c.type) ? c.type : 'otro', label: s(c.label, 120) || '(sin etiqueta)',
        host: s(c.host, 300), port: s(c.port, 8), username: s(c.username, 200), secret: c.secret ? String(c.secret) : '',
        notes: s(c.notes, 1000), position: i + 1,
        rotated_at: date(c.rotatedAt, null), reveal_count: Math.max(0, parseInt(c.revealCount, 10) || 0), last_revealed_at: date(c.lastRevealedAt, null),
      });
    });
  }
  return out;
}

const TABLES = [
  ['users', ['id', 'username', 'password_hash', 'created_at'], (r) => [r.id, r.username, r.hash, r.created_at], ['username', 'password_hash']],
  ['projects', ['id', 'name', 'description', 'status', 'progress', 'repo_url', 'prod_url', 'staging_url', 'notes', 'client', 'tags', 'created_at', 'updated_at'],
    (r) => [r.id, r.name, r.description, r.status, r.progress, r.repo_url, r.prod_url, r.staging_url, r.notes, r.client, r.tags, r.created_at, r.updated_at],
    ['name', 'description', 'status', 'progress', 'repo_url', 'prod_url', 'staging_url', 'notes', 'client', 'tags', 'updated_at']],
  ['tasks', ['id', 'project_id', 'text', 'status', 'position', 'parent_id', 'due_date', 'priority'], (r) => [r.id, r.project_id, r.text, r.status, r.position, r.parent_id, r.due_date, r.priority], ['text', 'status', 'position', 'parent_id', 'due_date', 'priority']],
  ['branches', ['id', 'project_id', 'name', 'status', 'note', 'position'], (r) => [r.id, r.project_id, r.name, r.status, r.note, r.position], ['status', 'note', 'position']],
  ['credentials', ['id', 'project_id', 'type', 'label', 'host', 'port', 'username', 'secret', 'notes', 'position', 'rotated_at', 'reveal_count', 'last_revealed_at'],
    (r) => [r.id, r.project_id, r.type, r.label, r.host, r.port, r.username, r.secret, r.notes, r.position, r.rotated_at, r.reveal_count, r.last_revealed_at],
    ['type', 'label', 'host', 'port', 'username', 'secret', 'notes', 'position', 'rotated_at', 'reveal_count', 'last_revealed_at']],
  ['reminders', ['id', 'project_id', 'kind', 'label', 'due_date', 'notify_days', 'notes', 'position'],
    (r) => [r.id, r.project_id, r.kind, r.label, r.due_date, r.notify_days, r.notes, r.position], ['kind', 'label', 'due_date', 'notify_days', 'notes', 'position']],
];
const DATA_KEY = { users: 'users', projects: 'projects', tasks: 'tasks', branches: 'branches', credentials: 'credentials', reminders: 'reminders' };
const upsertSql = (cols, upd) => ' ON DUPLICATE KEY UPDATE ' + upd.map((c) => c + ' = VALUES(' + c + ')').join(', ');
const val = (v) => (v instanceof Date ? fmt(v) : v);

// Modo A: inserta en una transacción; luego valida los conteos
async function migrate(data) {
  const db = require('../lib/db');
  const pool = await db.init();
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    for (const [table, cols, pick, upd] of TABLES) {
      for (const r of data[DATA_KEY[table]]) {
        await conn.query('INSERT INTO ' + table + ' (' + cols.join(', ') + ') VALUES (?)' + upsertSql(cols, upd), [pick(r).map(val)]);
      }
    }
    const result = {};
    for (const [table] of TABLES) {
      const expected = data[DATA_KEY[table]].length;
      const [[c]] = await conn.query('SELECT COUNT(*) AS n FROM ' + table);
      result[table] = { expected, actual: Number(c.n) };
      if (result[table].actual < expected) throw new Error('Conteo inválido en ' + table + ': esperado ' + expected + ', hay ' + c.n);
    }
    await conn.commit();
    return result;
  } catch (e) {
    await conn.rollback().catch(() => {});
    throw e;
  } finally { conn.release(); await db.close(); }
}

// Modo B: SQL autocontenido (crea el esquema si falta y hace los INSERT)
function buildSql(data) {
  const { escape } = require('mysql2');
  const db = require('../lib/db');
  const lines = ['-- Generado por scripts/migrate-json-to-mysql.js. Contiene hashes y secretos cifrados: bórralo tras importarlo.',
    'SET NAMES utf8mb4;', "SET time_zone = '+00:00';",
    'CREATE TABLE IF NOT EXISTS schema_migrations (version VARCHAR(100) NOT NULL PRIMARY KEY, applied_at DATETIME(3) NOT NULL) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;'];
  for (const f of db.listMigrations()) {
    lines.push(fs.readFileSync(path.join(db.MIGRATIONS_DIR, f), 'utf8').trim());
    lines.push('INSERT IGNORE INTO schema_migrations (version, applied_at) VALUES (' + escape(f) + ', UTC_TIMESTAMP(3));');
  }
  lines.push('START TRANSACTION;');
  for (const [table, cols, pick, upd] of TABLES) {
    for (const r of data[DATA_KEY[table]]) {
      lines.push('INSERT INTO ' + table + ' (' + cols.join(', ') + ') VALUES (' + pick(r).map((v) => escape(val(v))).join(', ') + ')' + upsertSql(cols, upd) + ';');
    }
  }
  lines.push('COMMIT;');
  for (const [table] of TABLES) lines.push('SELECT ' + escape(table) + ' AS tabla, COUNT(*) AS filas, ' + data[DATA_KEY[table]].length + ' AS esperadas FROM ' + table + ';');
  return lines.join('\n') + '\n';
}

async function main() {
  const args = process.argv.slice(2);
  const sqlMode = args[0] === '--sql';
  const rest = sqlMode ? args.slice(1) : args;
  const defaultJson = path.join(process.env.DATA_DIR || path.join(__dirname, '..', 'data'), 'db.json');
  let out = null, input = defaultJson;
  if (sqlMode) {
    const files = rest;
    if (files.length === 2) { out = files[0]; input = files[1]; }
    else if (files.length === 1) { if (files[0].endsWith('.sql')) out = files[0]; else input = files[0]; }
    out = out || path.join(path.dirname(defaultJson), 'migracion-mysql.sql');
  } else if (rest[0]) input = rest[0];
  if (!fs.existsSync(input)) throw new Error('No existe ' + input);
  const data = normalize(JSON.parse(fs.readFileSync(input, 'utf8')));
  const counts = Object.fromEntries(TABLES.map(([t]) => [t, data[DATA_KEY[t]].length]));
  if (sqlMode) {
    fs.writeFileSync(out, buildSql(data), { mode: 0o600 });
    console.log('SQL generado en', out, JSON.stringify(counts));
    console.log('Impórtalo por phpMyAdmin y bórralo después: contiene hashes y secretos cifrados.');
  } else {
    const res = await migrate(data);
    console.log('Migración completa:', JSON.stringify(res));
  }
}

if (require.main === module) main().catch((e) => { console.error('Error:', e.message); process.exit(1); });
module.exports = { normalize, buildSql, migrate };
