const crypto = require('crypto');

let key;
function getKey() {
  if (key) return key;
  const secret = process.env.ENCRYPTION_KEY;
  if (!secret || secret === 'cambiame' || secret.length < 16) {
    throw new Error('ENCRYPTION_KEY no definida o demasiado débil (mínimo 16 caracteres). Revisa tu .env');
  }
  key = crypto.scryptSync(secret, 'projects-control-app/v1', 32);
  return key;
}

// AES-256-GCM. Formato: v1:iv:tag:ciphertext (base64)
function encrypt(plain) {
  if (plain == null || plain === '') return '';
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', getKey(), iv);
  const enc = Buffer.concat([c.update(String(plain), 'utf8'), c.final()]);
  return ['v1', iv.toString('base64'), c.getAuthTag().toString('base64'), enc.toString('base64')].join(':');
}

function decrypt(payload) {
  if (!payload) return '';
  const [v, iv, tag, data] = payload.split(':');
  if (v !== 'v1') throw new Error('Formato de secreto desconocido');
  const d = crypto.createDecipheriv('aes-256-gcm', getKey(), Buffer.from(iv, 'base64'));
  d.setAuthTag(Buffer.from(tag, 'base64'));
  return Buffer.concat([d.update(Buffer.from(data, 'base64')), d.final()]).toString('utf8');
}

function sign(value) {
  return crypto.createHmac('sha256', process.env.SESSION_SECRET).update(value).digest('base64url');
}

function safeEqual(a, b) {
  const x = Buffer.from(a), y = Buffer.from(b);
  return x.length === y.length && crypto.timingSafeEqual(x, y);
}

const id = () => crypto.randomBytes(8).toString('hex');

module.exports = { encrypt, decrypt, sign, safeEqual, id };
