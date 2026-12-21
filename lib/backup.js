// Respaldo exportable: todo el archivo se cifra con una passphrase (AES-256-GCM, clave derivada con scrypt).
// Dentro, las contraseñas guardadas siguen cifradas con ENCRYPTION_KEY: sin esa clave no se pueden leer.
const crypto = require('crypto');

const FORMAT = 'projects-control-backup';
const SCRYPT = { N: 1 << 16, r: 8, p: 1, maxmem: 128 * 1024 * 1024 };
const MIN_PASSPHRASE = 10;
const derive = (pass, salt) => crypto.scryptSync(String(pass), salt, 32, SCRYPT);

// Contenido del respaldo: proyectos con tareas, ramas y accesos (sin usuarios ni adjuntos, que viven en disco)
function snapshot(projects, now = new Date()) {
  return { format: FORMAT, version: 1, createdAt: now.toISOString(),
    projects: projects.map(({ files, ...p }) => JSON.parse(JSON.stringify(p))) };
}

function seal(obj, passphrase) {
  if (typeof passphrase !== 'string' || passphrase.length < MIN_PASSPHRASE) throw new Error('Passphrase demasiado corta');
  const salt = crypto.randomBytes(16), iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', derive(passphrase, salt), iv);
  const data = Buffer.concat([c.update(JSON.stringify(obj), 'utf8'), c.final()]);
  return JSON.stringify({ v: 1, kdf: 'scrypt', salt: salt.toString('base64'), iv: iv.toString('base64'), tag: c.getAuthTag().toString('base64'), data: data.toString('base64') });
}

// Devuelve el contenido o lanza un error genérico (passphrase incorrecta, archivo alterado o formato desconocido)
function open(text, passphrase) {
  let f;
  try { f = JSON.parse(text); } catch { throw new Error('Archivo de respaldo inválido'); }
  if (!f || f.v !== 1 || f.kdf !== 'scrypt') throw new Error('Archivo de respaldo inválido');
  try {
    const d = crypto.createDecipheriv('aes-256-gcm', derive(passphrase, Buffer.from(f.salt, 'base64')), Buffer.from(f.iv, 'base64'));
    d.setAuthTag(Buffer.from(f.tag, 'base64'));
    const obj = JSON.parse(Buffer.concat([d.update(Buffer.from(f.data, 'base64')), d.final()]).toString('utf8'));
    if (obj.format !== FORMAT || !Array.isArray(obj.projects)) throw new Error('formato');
    return obj;
  } catch { throw new Error('Passphrase incorrecta o archivo alterado'); }
}

module.exports = { snapshot, seal, open, MIN_PASSPHRASE };
