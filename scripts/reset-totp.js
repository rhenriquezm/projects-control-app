// Desactiva la verificación en dos pasos de un usuario (para cuando se pierde el teléfono y los códigos de recuperación).
// Se ejecuta en el servidor, con acceso al .env:  node scripts/reset-totp.js usuario
require('dotenv').config({ path: require('path').join(__dirname, '..', '.env') });
const store = require('../lib/store');

(async () => {
  const username = (process.argv[2] || '').trim().toLowerCase();
  if (!username) { console.error('Uso: node scripts/reset-totp.js usuario'); process.exit(1); }
  await store.init();
  const u = await store.findUserByName(username);
  if (!u) { console.error('No existe el usuario', username); process.exit(1); }
  await store.totpDisable(u.id);
  console.log('Verificación en dos pasos desactivada para', username, '(las sesiones abiertas se cierran).');
  await store.close();
})().catch((e) => { console.error('Error:', e.message); process.exit(1); });
