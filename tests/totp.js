// TOTP: vectores del RFC 6238 (SHA-1, secreto "12345678901234567890") y utilidades.
const assert = require('assert');
const t = require('../lib/totp');

const secret = Buffer.from('12345678901234567890');
// Apéndice B del RFC 6238 (los de 8 dígitos truncados a 6)
for (const [time, code] of [[59, '287082'], [1111111109, '081804'], [1111111111, '050471'], [1234567890, '005924'], [2000000000, '279037'], [20000000000, '353130']]) {
  assert.strictEqual(t.codeAt(secret, time * 1000), code, 'vector RFC 6238 en t=' + time);
}
// base32 ida y vuelta
const raw = Buffer.from('Hola mundo 123!'); assert.deepStrictEqual(t.b32decode(t.b32encode(raw)), raw);
assert.strictEqual(t.b32encode(Buffer.from('foobar')), 'MZXW6YTBOI');
assert.deepStrictEqual(t.b32decode('mzxw 6ytb-oi'), Buffer.from('foobar'));
assert.throws(() => t.b32decode('1!'), /base32/);
// verificación: ventana ±1 y devuelve el paso
const now = 1111111109000, step = t.stepOf(now);
assert.strictEqual(t.verify(secret, '081804', now), step);
assert.strictEqual(t.verify(secret, t.codeAt(secret, now - 30000), now), step - 1, 'un paso antes');
assert.strictEqual(t.verify(secret, t.codeAt(secret, now + 30000), now), step + 1, 'un paso después');
assert.strictEqual(t.verify(secret, t.codeAt(secret, now + 90000), now), null, 'fuera de la ventana');
assert.strictEqual(t.verify(secret, '000000', now), null);
for (const bad of ['', 'abcdef', '12345', '1234567', '08180 4x']) assert.strictEqual(t.verify(secret, bad, now), null, 'formato inválido: ' + bad);
assert.strictEqual(t.verify(secret, '081 804', now), step, 'acepta espacios');
// recuperación
const codes = t.newRecoveryCodes(); assert.strictEqual(codes.length, 10); assert.strictEqual(new Set(codes).size, 10);
for (const c of codes) { assert.ok(/^[A-Z2-7]{12}$/.test(c)); assert.ok(t.looksRecovery(c.slice(0, 4) + '-' + c.slice(4, 8) + ' ' + c.slice(8))); }
assert.strictEqual(t.hashRecovery('abcd-efgh ijkl'), t.hashRecovery('ABCDEFGHIJKL'));
assert.ok(!t.looksRecovery('123456'));
assert.ok(/^otpauth:\/\/totp\/.+secret=[A-Z2-7]+/.test(t.otpauthUri(t.b32encode(secret), 'admin')));
console.log('OK: totp');
