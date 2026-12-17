require('dotenv').config({ path: require('path').join(__dirname, '..', '.env') });
const readline = require('readline');
const bcrypt = require('bcryptjs');
const store = require('../lib/store');
const { id } = require('../lib/crypto');

const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
const ask = (q) => new Promise((r) => rl.question(q, r));

(async () => {
  const username = (process.argv[2] || (await ask('Usuario: '))).trim().toLowerCase();
  const password = process.argv[3] || (await ask('Contraseña (mín. 10 caracteres): '));
  rl.close();
  if (!username || password.length < 10) {
    console.error('Usuario requerido y contraseña de al menos 10 caracteres.');
    process.exit(1);
  }
  const hash = bcrypt.hashSync(password, 12);
  const existing = store.db.users.find((u) => u.username === username);
  if (existing) { existing.hash = hash; console.log('Contraseña actualizada para', username); }
  else { store.db.users.push({ id: id(), username, hash }); console.log('Usuario creado:', username); }
  store.save();
})();
