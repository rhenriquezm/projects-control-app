// Selecciona el almacenamiento: STORAGE=json (por defecto, data/db.json) o STORAGE=mysql.
const mode = (process.env.STORAGE || 'json').trim().toLowerCase();
if (mode !== 'json' && mode !== 'mysql') {
  console.error('STORAGE inválido: usa "json" o "mysql".');
  process.exit(1);
}
module.exports = mode === 'mysql' ? require('./store-mysql') : require('./store-json');
