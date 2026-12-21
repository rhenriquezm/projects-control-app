// Restaura un respaldo exportado desde la app en un almacenamiento VACÍO (json o mysql, según STORAGE).
//   node scripts/restore-backup.js archivo.pcbackup       (la clave se pide por pantalla o va en BACKUP_PASSPHRASE)
// Los usuarios no van en el respaldo (crea el tuyo con `npm run create-user`) ni los documentos adjuntos (cópialos a mano).
// Las contraseñas guardadas siguen cifradas: solo se pueden leer con la misma ENCRYPTION_KEY con que se crearon.
require('dotenv').config({ path: require('path').join(__dirname, '..', '.env') });
const fs = require('fs');
const readline = require('readline');
const backup = require('../lib/backup');
const store = require('../lib/store');
const { decrypt } = require('../lib/crypto');

const file = process.argv[2];
if (!file) { console.error('Uso: node scripts/restore-backup.js archivo.pcbackup'); process.exit(1); }
const ask = (q) => new Promise((r) => { const rl = readline.createInterface({ input: process.stdin, output: process.stdout }); rl.question(q, (a) => { rl.close(); r(a); }); });

(async () => {
  const pass = process.env.BACKUP_PASSPHRASE || (await ask('Clave del respaldo: '));
  const b = backup.open(fs.readFileSync(file, 'utf8'), pass);
  await store.init();
  if ((await store.listProjects()).length) throw new Error('El almacenamiento ya tiene proyectos: la restauración solo se hace sobre uno vacío.');
  const sample = b.projects.flatMap((p) => p.credentials || []).find((c) => c.secret);
  if (sample) { try { decrypt(sample.secret); } catch { console.warn('AVISO: ENCRYPTION_KEY de este entorno no descifra las contraseñas del respaldo; se restauran, pero no se podrán ver.'); } }
  let n = 0;
  for (const { tasks = [], branches = [], credentials = [], reminders = [], ...p } of b.projects) {
    await store.createProject({ ...p, tasks: [], branches: [], credentials: [], reminders: [], files: [] });
    for (const [kind, list] of [['tasks', tasks], ['branches', branches], ['credentials', credentials], ['reminders', reminders]]) {
      for (const item of list) await store.addChild(p.id, kind, item, 0);
    }
    n++;
  }
  console.log(`Restaurados ${n} proyectos.`);
  await store.close();
})().catch((e) => { console.error('Error:', e.message); process.exit(1); });
