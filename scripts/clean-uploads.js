// Busca archivos adjuntos huérfanos: presentes en disco pero sin registro en la base (p. ej. si el proceso
// se cayó a mitad de una subida). Por defecto solo informa; con --delete los borra.
// También avisa de registros cuyo archivo ya no existe en disco (no los modifica).
require('dotenv').config({ path: require('path').join(__dirname, '..', '.env') });
const fs = require('fs');
const path = require('path');
const store = require('../lib/store');
const uploads = require('../lib/uploads');

const DELETE = process.argv.includes('--delete');
const TMP_MAX_AGE = 60 * 60 * 1000; // un temporal de más de 1 h es de una subida que no terminó

(async () => {
  await store.init();
  const known = new Set();
  for (const p of await store.listProjects()) for (const f of p.files || []) known.add(f.stored);

  let names = [];
  try { names = fs.readdirSync(uploads.DIR); } catch (e) { if (e.code !== 'ENOENT') throw e; }
  const orphans = [], onDisk = new Set();
  for (const n of names) {
    const m = /^([0-9a-f]{32})(\.tmp)?$/.exec(n);
    if (!m) continue; // lo que no sea un adjunto de la app no se toca
    if (m[2]) {
      if (Date.now() - fs.statSync(path.join(uploads.DIR, n)).mtimeMs > TMP_MAX_AGE) orphans.push(n);
    } else if (known.has(m[1])) onDisk.add(m[1]);
    else orphans.push(n);
  }
  const missing = [...known].filter((k) => !onDisk.has(k));

  console.log(`Carpeta: ${uploads.DIR}`);
  console.log(`Registrados: ${known.size} · Huérfanos en disco: ${orphans.length} · Registros sin archivo: ${missing.length}`);
  for (const n of orphans) {
    if (DELETE) { fs.unlinkSync(path.join(uploads.DIR, n)); console.log('Borrado:', n); } else console.log('Huérfano:', n);
  }
  if (orphans.length && !DELETE) console.log('Ejecuta con --delete para borrarlos.');
  if (missing.length) console.log('Aviso: hay registros cuyo archivo falta en disco (restaura el respaldo o quita el documento desde la app).');
  await store.close();
})().catch((e) => { console.error('Error:', e.message); process.exit(1); });
