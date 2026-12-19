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
  if (!username || username.length > 100 || password.length < 10) {
    console.error('Usuario requerido (máx. 100 caracteres) y contraseña de al menos 10 caracteres.');
    process.exit(1);
  }
  await store.init();
  const hash = bcrypt.hashSync(password, 12);
  const r = await store.upsertUser({ id: id(), username, hash });
  console.log(r === 'updated' ? 'Contraseña actualizada para' : 'Usuario creado:', username);
  await store.close();
})().catch((e) => { console.error('Error:', e.message); process.exit(1); });
