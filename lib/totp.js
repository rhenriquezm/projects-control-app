// TOTP (RFC 6238) sin dependencias: HMAC-SHA1, pasos de 30 s, 6 dígitos y tolerancia de ±1 paso.
const crypto = require('crypto');

const B32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
const STEP_S = 30, DIGITS = 6;

function b32encode(buf) {
  let bits = 0, val = 0, out = '';
  for (const b of buf) { val = (val << 8) | b; bits += 8; while (bits >= 5) { out += B32[(val >>> (bits - 5)) & 31]; bits -= 5; } }
  if (bits > 0) out += B32[(val << (5 - bits)) & 31];
  return out;
}
function b32decode(s) {
  const clean = String(s).toUpperCase().replace(/[\s=-]/g, '');
  let bits = 0, val = 0; const out = [];
  for (const c of clean) {
    const i = B32.indexOf(c); if (i < 0) throw new Error('base32 inválido');
    val = (val << 5) | i; bits += 5;
    if (bits >= 8) { out.push((val >>> (bits - 8)) & 255); bits -= 8; }
  }
  return Buffer.from(out);
}

function hotp(secret, counter) {
  const msg = Buffer.alloc(8); msg.writeBigUInt64BE(BigInt(counter));
  const h = crypto.createHmac('sha1', secret).update(msg).digest();
  const o = h[h.length - 1] & 15;
  const n = ((h[o] & 0x7f) << 24) | (h[o + 1] << 16) | (h[o + 2] << 8) | h[o + 3];
  return String(n % 10 ** DIGITS).padStart(DIGITS, '0');
}
const stepOf = (ms = Date.now()) => Math.floor(ms / 1000 / STEP_S);
const codeAt = (secret, ms = Date.now()) => hotp(secret, stepOf(ms));

// Devuelve el paso en que coincide el código (para impedir su reutilización) o null. Compara en tiempo constante.
function verify(secret, code, ms = Date.now()) {
  const given = Buffer.from(String(code).replace(/\s/g, '').padStart(DIGITS, '0'));
  if (!/^\d{6}$/.test(String(code).replace(/\s/g, ''))) return null;
  let found = null;
  for (const d of [-1, 0, 1]) {
    const step = stepOf(ms) + d, want = Buffer.from(hotp(secret, step));
    if (want.length === given.length && crypto.timingSafeEqual(want, given) && found === null) found = step;
  }
  return found;
}

const newSecret = () => crypto.randomBytes(20);
const otpauthUri = (secretB32, account, issuer = 'Control de proyectos') =>
  `otpauth://totp/${encodeURIComponent(issuer)}:${encodeURIComponent(account)}?secret=${secretB32}&issuer=${encodeURIComponent(issuer)}&algorithm=SHA1&digits=${DIGITS}&period=${STEP_S}`;

// Códigos de recuperación: 12 caracteres base32 (60 bits). Se guardan solo como hash SHA-256.
const newRecoveryCodes = (n = 10) => Array.from({ length: n }, () => b32encode(crypto.randomBytes(8)).slice(0, 12));
const normRecovery = (s) => String(s).toUpperCase().replace(/[\s-]/g, '');
const hashRecovery = (s) => crypto.createHash('sha256').update(normRecovery(s)).digest('hex');
const looksRecovery = (s) => /^[A-Z2-7]{12}$/.test(normRecovery(s));

module.exports = { b32encode, b32decode, hotp, codeAt, stepOf, verify, newSecret, otpauthUri, newRecoveryCodes, hashRecovery, looksRecovery };
