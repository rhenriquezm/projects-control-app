// Conexión a MySQL/MariaDB (solo se carga con STORAGE=mysql) y migraciones automáticas.
const fs = require('fs');
const path = require('path');

const MIGRATIONS_DIR = path.join(__dirname, '..', 'migrations');
let pool = null;

function config() {
  const missing = ['DB_NAME', 'DB_USER'].filter((k) => !process.env[k]);
  if (missing.length) throw new Error('Falta configurar la base de datos (' + missing.join(', ') + ') en el .env. Con STORAGE=mysql se requieren DB_HOST, DB_NAME, DB_USER y DB_PASSWORD.');
  return {
    host: process.env.DB_HOST || 'localhost',
    port: parseInt(process.env.DB_PORT, 10) || 3306,
    database: process.env.DB_NAME,
    user: process.env.DB_USER,
    password: process.env.DB_PASSWORD || '',
    charset: 'utf8mb4',
    timezone: 'Z',
    // Solo para pruebas en loopback (MySQL 8 con caching_sha2_password sin TLS); en producción déjalo sin definir
    allowPublicKeyRetrieval: process.env.DB_ALLOW_PUBLIC_KEY_RETRIEVAL === 'true',
  };
}

const wrap = (e) => new Error('No se pudo conectar a MySQL (' + (e.code || 'error') + '). Revisa DB_HOST, DB_PORT, DB_NAME, DB_USER y DB_PASSWORD en el .env.');

function listMigrations() {
  return fs.readdirSync(MIGRATIONS_DIR).filter((f) => /^\d+_.*\.sql$/.test(f)).sort();
}

// Aplica las migraciones pendientes. Un bloqueo con nombre evita carreras entre procesos de Passenger.
async function migrate(cfg) {
  const mysql = require('mysql2/promise');
  const conn = await mysql.createConnection({ ...cfg, multipleStatements: true });
  try {
    const [[lock]] = await conn.query("SELECT GET_LOCK('projects_control_migrations', 60) AS ok");
    if (lock.ok !== 1) throw new Error('No se pudo obtener el bloqueo de migraciones');
    try {
      await conn.query('CREATE TABLE IF NOT EXISTS schema_migrations (version VARCHAR(100) NOT NULL PRIMARY KEY, applied_at DATETIME(3) NOT NULL) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci');
      const [rows] = await conn.query('SELECT version FROM schema_migrations');
      const done = new Set(rows.map((r) => r.version));
      for (const file of listMigrations()) {
        if (done.has(file)) continue;
        await conn.query(fs.readFileSync(path.join(MIGRATIONS_DIR, file), 'utf8'));
        await conn.query('INSERT INTO schema_migrations (version, applied_at) VALUES (?, ?)', [file, new Date()]);
        console.log('Migración aplicada:', file);
      }
    } finally {
      await conn.query("SELECT RELEASE_LOCK('projects_control_migrations')").catch(() => {});
    }
  } finally { await conn.end(); }
}

async function init() {
  if (pool) return pool;
  const cfg = config();
  const mysql = require('mysql2/promise');
  const p = mysql.createPool({ ...cfg, connectionLimit: 5, waitForConnections: true });
  try { await p.query('SELECT 1'); } catch (e) { await p.end().catch(() => {}); throw wrap(e); }
  try { await migrate(cfg); } catch (e) { await p.end().catch(() => {}); throw new Error('Falló la migración de la base de datos (' + (e.code || e.message) + ').'); }
  pool = p;
  return pool;
}

async function close() { if (pool) { const p = pool; pool = null; await p.end(); } }

module.exports = { init, close, config, listMigrations, MIGRATIONS_DIR, get pool() { return pool; } };
