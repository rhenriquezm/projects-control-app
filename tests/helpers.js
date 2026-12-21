// Utilidades de prueba para el modo mysql. Usa TEST_DB_* (nunca las DB_* reales) y solo opera sobre bases cuyo nombre contenga "test".
function testDb(forMysql2 = false) {
  const { TEST_DB_HOST, TEST_DB_PORT, TEST_DB_NAME, TEST_DB_USER, TEST_DB_PASSWORD } = process.env;
  if (!TEST_DB_NAME || !TEST_DB_USER) return null;
  if (!/test/i.test(TEST_DB_NAME)) throw new Error('TEST_DB_NAME debe contener "test": las pruebas borran todas las tablas.');
  if (forMysql2) {
    return { host: TEST_DB_HOST || '127.0.0.1', port: parseInt(TEST_DB_PORT, 10) || 3306, database: TEST_DB_NAME, user: TEST_DB_USER, password: TEST_DB_PASSWORD || '', multipleStatements: true, allowPublicKeyRetrieval: true };
  }
  return { DB_HOST: TEST_DB_HOST || '127.0.0.1', DB_PORT: String(TEST_DB_PORT || 3306), DB_NAME: TEST_DB_NAME, DB_USER: TEST_DB_USER, DB_PASSWORD: TEST_DB_PASSWORD || '', DB_ALLOW_PUBLIC_KEY_RETRIEVAL: 'true' };
}

// Deja la base de pruebas vacía (sin tablas), para probar también las migraciones
async function resetTestDb() {
  const conn = await require('mysql2/promise').createConnection(testDb(true));
  try {
    await conn.query('SET FOREIGN_KEY_CHECKS = 0');
    for (const t of ['activity_log', 'url_checks', 'reminders', 'project_files', 'task_files', 'credentials', 'branches', 'tasks', 'projects', 'users', 'schema_migrations']) await conn.query('DROP TABLE IF EXISTS ' + t);
    await conn.query('SET FOREIGN_KEY_CHECKS = 1');
  } finally { await conn.end(); }
}

module.exports = { testDb, resetTestDb };
