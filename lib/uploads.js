// Archivos adjuntos de tareas: validación y almacenamiento en disco (fuera de public/, nunca se sirven como estáticos).
// En disco se guardan con un nombre aleatorio; el nombre original solo es un dato de la base.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const DIR = path.resolve(process.env.UPLOAD_DIR || path.join(process.env.DATA_DIR || path.join(__dirname, '..', 'data'), 'uploads'));

const LIMITS = {
  fileBytes: 10 * 1024 * 1024, // por archivo
  perProject: 50,              // archivos por proyecto
  totalBytes: 200 * 1024 * 1024, // total de la aplicación
};
// Lista blanca por extensión. Nada que el navegador pueda ejecutar (html, svg, js…).
const EXTS = new Set(['pdf', 'txt', 'md', 'csv', 'json', 'doc', 'docx', 'xls', 'xlsx', 'ppt', 'pptx', 'odt', 'ods',
  'png', 'jpg', 'jpeg', 'gif', 'webp', 'zip']);
// Firmas de los formatos binarios más comunes: el contenido debe coincidir con la extensión
const MAGIC = {
  pdf: [Buffer.from('%PDF-')], png: [Buffer.from([0x89, 0x50, 0x4e, 0x47])], jpg: [Buffer.from([0xff, 0xd8, 0xff])],
  gif: [Buffer.from('GIF8')], zip: [Buffer.from('PK')],
};
MAGIC.jpeg = MAGIC.jpg; MAGIC.docx = MAGIC.xlsx = MAGIC.pptx = MAGIC.odt = MAGIC.ods = MAGIC.zip;

const STORED_RE = /^[0-9a-f]{32}$/;

// Devuelve { name, ext } o null si el nombre/tipo no está permitido
function cleanName(raw) {
  let name = String(raw == null ? '' : raw).normalize('NFC');
  name = name.split(/[\\/]/).pop().replace(/[\u0000-\u001f\u007f"<>:|?*]/g, '').trim().slice(-150);
  const ext = (name.includes('.') ? name.split('.').pop() : '').toLowerCase();
  if (!name || !EXTS.has(ext)) return null;
  return { name, ext };
}
function contentOk(ext, buf) {
  const sigs = MAGIC[ext];
  return !sigs || sigs.some((s) => buf.length >= s.length && buf.subarray(0, s.length).equals(s));
}

const fileOf = (stored) => {
  if (!STORED_RE.test(stored)) throw new Error('clave de archivo inválida');
  return path.join(DIR, stored);
};

// Escritura atómica: temporal + rename. Devuelve la clave en disco.
async function save(buf) {
  await fs.promises.mkdir(DIR, { recursive: true, mode: 0o700 });
  const stored = crypto.randomBytes(16).toString('hex');
  const dest = fileOf(stored), tmp = dest + '.tmp';
  await fs.promises.writeFile(tmp, buf, { mode: 0o600, flag: 'wx' });
  await fs.promises.rename(tmp, dest);
  return stored;
}
// Borra sin fallar si ya no existe; los errores se registran sin datos sensibles
async function remove(stored) {
  try { await fs.promises.unlink(fileOf(stored)); }
  catch (e) { if (e.code !== 'ENOENT') console.error('No se pudo borrar un adjunto:', e.code || 'error'); }
}
const removeAll = (list) => Promise.all((list || []).map(remove));
const stream = (stored) => fs.createReadStream(fileOf(stored));

module.exports = { DIR, LIMITS, cleanName, contentOk, save, remove, removeAll, stream };
