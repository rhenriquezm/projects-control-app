// Prueba de la migración json -> mysql con un db.json de ejemplo (tareas antiguas con `done` y nuevas con `status`).
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { normalize, buildSql } = require('../scripts/migrate-json-to-mysql');
const { testDb, resetTestDb } = require('./helpers');

const fixture = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', 'db-ejemplo.json'), 'utf8'));

function checkNormalize() {
  const d = normalize(fixture);
  assert.deepStrictEqual([d.users.length, d.projects.length, d.tasks.length, d.branches.length, d.credentials.length], [1, 2, 5, 2, 2]);
  assert.deepStrictEqual(d.tasks.map((t) => t.status), ['done', 'todo', 'doing', 'done', 'todo'], 'done antiguo -> status');
  assert.deepStrictEqual(d.tasks.map((t) => t.position), [2, 3, 4, 5, 1], 'las subtareas se insertan después de su padre y conservan su posición');
  assert.strictEqual(d.tasks[4].parent_id, 'ccccccccccccccc1');
  assert.strictEqual(d.credentials[0].secret, fixture.projects[0].credentials[0].secret, 'el secreto se copia tal cual');
  assert.strictEqual(d.projects[0].updated_at.toISOString(), '2025-02-01T08:30:00.000Z');
  const sql = buildSql(d);
  assert.ok(sql.includes('INSERT INTO credentials') && sql.includes('ON DUPLICATE KEY UPDATE') && sql.includes('CREATE TABLE IF NOT EXISTS projects'));
  assert.throws(() => normalize({ projects: [{ id: 'x'.repeat(17) }] }), /Id inválido/);
  console.log('OK: normalización y generación de SQL');
}

async function checkMysql() {
  const mysql = require('mysql2/promise');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pca-mig-'));
  try {
    // Modo B: el .sql generado se ejecuta en una base vacía
    await resetTestDb();
    const sqlFile = path.join(dir, 'out.sql');
    const r = require('child_process').spawnSync('node', ['scripts/migrate-json-to-mysql.js', '--sql', sqlFile, path.join(__dirname, 'fixtures', 'db-ejemplo.json')], { cwd: path.join(__dirname, '..'), encoding: 'utf8' });
    assert.strictEqual(r.status, 0, r.stderr);
    const conn = await mysql.createConnection(testDb(true));
    await conn.query(fs.readFileSync(sqlFile, 'utf8'));
    await conn.query(fs.readFileSync(sqlFile, 'utf8')); // idempotente
    const [[c]] = await conn.query('SELECT (SELECT COUNT(*) FROM tasks) AS t, (SELECT COUNT(*) FROM credentials) AS c, (SELECT COUNT(*) FROM branches) AS b');
    assert.deepStrictEqual([Number(c.t), Number(c.c), Number(c.b)], [5, 2, 2], 'modo B: conteos');
    await conn.end();

    // Modo A: sobre base vacía (la app crea el esquema) y repetido
    await resetTestDb();
    Object.assign(process.env, testDb(), { STORAGE: 'mysql', SESSION_SECRET: 'x'.repeat(32), ENCRYPTION_KEY: crypto.randomBytes(16).toString('hex') });
    const { migrate } = require('../scripts/migrate-json-to-mysql');
    let res = await migrate(normalize(fixture));
    res = await migrate(normalize(fixture));
    assert.deepStrictEqual(Object.values(res).map((x) => x.actual), [1, 2, 5, 2, 2, 1], 'modo A idempotente');

    // Lectura con la capa de datos: forma idéntica a la del modo json
    const store = require('../lib/store');
    await store.init();
    const ps = await store.listProjects();
    assert.strictEqual(ps.length, 2);
    const p = ps.find((x) => x.id === 'bbbbbbbbbbbbbbb1');
    assert.strictEqual(p.name, 'Proyecto ñandú 🚀');
    assert.strictEqual(p.notes, fixture.projects[0].notes);
    assert.deepStrictEqual(p.tasks.map((t) => [t.status, t.done]), [['todo', false], ['done', true], ['todo', false], ['doing', false], ['done', true]]);
    assert.deepStrictEqual([p.client, p.tags], ['Cliente Ñandú', ['wordpress', 'chile']], 'cliente y etiquetas migrados');
    assert.deepStrictEqual([p.tasks[0].parentId, p.tasks[0].dueDate, p.tasks[0].priority], ['ccccccccccccccc1', '2027-05-06', 2], 'subtarea migrada');
    assert.deepStrictEqual(p.branches.map((b) => b.name), ['main', 'Main'], 'ramas distinguen mayúsculas');
    assert.strictEqual(p.credentials[0].secret, fixture.projects[0].credentials[0].secret);
    assert.deepStrictEqual(p.reminders.map((r) => [r.kind, r.label, r.dueDate, r.notifyDays]), [['dominio', 'ejemplo.test', '2027-03-01', 20]], 'vencimientos migrados');
    assert.strictEqual(p.updatedAt, '2025-02-01T08:30:00.000Z');
    assert.strictEqual((await store.findUserByName('admin')).id, 'aaaaaaaaaaaaaaa1');
    // sync-branches: añade nuevas, marca como eliminadas las activas que ya no existen, sin duplicar
    const { id } = require('../lib/crypto');
    let sr = await store.syncBranches('bbbbbbbbbbbbbbb1', ['Main', 'dev'], id);
    sr = await store.syncBranches('bbbbbbbbbbbbbbb1', ['Main', 'dev'], id);
    assert.deepStrictEqual(sr.project.branches.map((b) => [b.name, b.status]), [['main', 'eliminada'], ['Main', 'eliminada'], ['dev', 'activa']]);
    assert.ok(new Date(sr.project.updatedAt) > new Date('2025-02-01T08:30:00.000Z'), 'updatedAt se actualiza al tocar hijos');
    assert.strictEqual((await store.addChild('bbbbbbbbbbbbbbb1', 'tasks', { id: id(), text: 'x', status: 'todo' }, 4)).code, 'limit');
    await store.close();
    console.log('OK: migración en MySQL (modos A y B)');
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
}

(async () => {
  checkNormalize();
  if (testDb()) await checkMysql();
  else if (process.env.CI_REQUIRE_MYSQL) throw new Error('CI_REQUIRE_MYSQL activo pero faltan las variables TEST_DB_*');
  else console.warn('AVISO: sin TEST_DB_* definidas; se omite la prueba de migración en MySQL.');
})().catch((e) => { console.error(e); process.exit(1); });
