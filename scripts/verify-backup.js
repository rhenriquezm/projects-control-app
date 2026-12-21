// Verifica un respaldo exportado desde la app: lo descifra y muestra solo conteos (nunca contraseñas).
//   node scripts/verify-backup.js archivo.pcbackup        (la clave se pide por pantalla o va en BACKUP_PASSPHRASE)
const fs = require('fs');
const readline = require('readline');
const backup = require('../lib/backup');

const file = process.argv[2];
if (!file) { console.error('Uso: node scripts/verify-backup.js archivo.pcbackup'); process.exit(1); }
const ask = (q) => new Promise((r) => { const rl = readline.createInterface({ input: process.stdin, output: process.stdout }); rl.question(q, (a) => { rl.close(); r(a); }); });

(async () => {
  const pass = process.env.BACKUP_PASSPHRASE || (await ask('Clave del respaldo: '));
  const b = backup.open(fs.readFileSync(file, 'utf8'), pass);
  const sum = (k) => b.projects.reduce((a, p) => a + (p[k] || []).length, 0);
  console.log(`Respaldo válido, creado el ${b.createdAt}: ${b.projects.length} proyectos, ${sum('tasks')} tareas, ${sum('branches')} ramas, ${sum('credentials')} accesos.`);
})().catch((e) => { console.error('Error:', e.message); process.exit(1); });
