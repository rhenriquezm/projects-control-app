// Controles anti-SSRF de lib/netcheck.js: tabla de direcciones, bloqueos de URL, redirecciones y anclaje a la IP validada.
const assert = require('assert');
const http = require('http');
const { check, isBlockedIp } = require('../lib/netcheck');

const BLOCKED = ['0.0.0.0', '0.1.2.3', '10.0.0.1', '10.255.255.255', '100.64.0.1', '100.127.255.255', '127.0.0.1', '127.255.255.254', '169.254.169.254', '172.16.0.1', '172.31.255.255',
  '192.0.0.1', '192.0.2.5', '192.168.1.1', '198.18.0.1', '198.19.255.255', '198.51.100.7', '203.0.113.9', '224.0.0.1', '239.255.255.255', '240.0.0.1', '255.255.255.255',
  '::', '::1', '::ffff:127.0.0.1', '::ffff:7f00:1', '::ffff:10.0.0.1', '::ffff:169.254.169.254', '::127.0.0.1', 'fc00::1', 'fd12:3456::1', 'fe80::1', 'febf::1', 'ff02::1',
  '64:ff9b::7f00:1', '2002:7f00:1::1', '2001:0:4136:e378:8000:63bf:3fff:fdd2', '2001:db8::1', '::ffff:0:7f00:1', 'fec0::1', '100::1', '2001:20::1', '192.88.99.1', 'no-es-una-ip', ''];
const ALLOWED = ['8.8.8.8', '1.1.1.1', '93.184.216.34', '172.15.255.255', '172.32.0.1', '100.63.255.255', '100.128.0.1', '169.253.1.1', '192.169.0.1', '198.17.0.1', '198.20.0.1',
  '2606:4700:4700::1111', '2a00:1450:4001::1', '::ffff:8.8.8.8', '2001:4860:4860::8888'];
for (const ip of BLOCKED) assert.ok(isBlockedIp(ip), 'debe bloquearse: ' + ip);
for (const ip of ALLOWED) assert.ok(!isBlockedIp(ip), 'no debe bloquearse: ' + ip);

(async () => {
  const kind = async (u, o) => (await check(u, o)).errorKind;
  // Bloqueos por URL (ninguno llega a abrir una conexión)
  assert.strictEqual(await kind('http://127.0.0.1/'), 'blocked');
  assert.strictEqual(await kind('http://[::1]/'), 'blocked');
  assert.strictEqual(await kind('http://169.254.169.254/latest/meta-data/'), 'blocked');
  assert.strictEqual(await kind('http://2130706433/'), 'blocked', 'IPv4 decimal (se normaliza a 127.0.0.1)');
  assert.strictEqual(await kind('http://0x7f.1/'), 'blocked', 'IPv4 hexadecimal');
  assert.strictEqual(await kind('http://0177.0.0.1/'), 'blocked', 'IPv4 octal');
  assert.strictEqual(await kind('http://localhost/'), 'blocked', 'localhost resuelve a loopback');
  assert.strictEqual(await kind('http://[::ffff:127.0.0.1]/'), 'blocked');
  assert.strictEqual(await kind('ftp://ejemplo.cl/'), 'blocked', 'solo http y https');
  assert.strictEqual(await kind('file:///etc/passwd'), 'blocked');
  assert.strictEqual(await kind('http://user:pass@8.8.8.8/'), 'blocked', 'sin credenciales en la URL');
  assert.strictEqual(await kind('http://8.8.8.8:22/'), 'blocked', 'solo puertos 80, 443, 8080 y 8443');
  assert.strictEqual(await kind('http://8.8.8.8:3306/'), 'blocked');
  assert.strictEqual(await kind('esto no es una url'), 'other');

  // Servidor local de pruebas (exento SOLO por «host:puerto» explícito)
  let hits = 0;
  const srv = http.createServer((req, res) => {
    hits++;
    if (req.url === '/ok') { res.writeHead(200); return res.end('x'.repeat(10000)); }
    if (req.url === '/head405') { if (req.method === 'HEAD') { res.writeHead(405); return res.end(); } res.writeHead(200); return res.end('ok'); }
    if (req.url === '/to-metadata') { res.writeHead(302, { Location: 'http://169.254.169.254/latest/' }); return res.end(); }
    if (req.url === '/to-loopback-other') { res.writeHead(302, { Location: 'http://127.0.0.1:1/' }); return res.end(); }
    if (req.url === '/loop') { res.writeHead(302, { Location: '/loop' }); return res.end(); }
    if (req.url === '/slow') return; // nunca responde
    res.writeHead(404); res.end();
  });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  const port = srv.address().port, allow = { allowHosts: ['127.0.0.1:' + port] }, base = `http://127.0.0.1:${port}`;

  assert.strictEqual(await kind(base + '/ok'), 'blocked', 'sin exención explícita, el loopback se bloquea');
  assert.strictEqual(hits, 0, 'un destino bloqueado no recibe ninguna petición');
  const ok = await check(base + '/ok', allow);
  assert.strictEqual(ok.code, 200); assert.strictEqual(ok.errorKind, null); assert.ok(ok.ms >= 0 && ok.ms < 5000);
  assert.deepStrictEqual(Object.keys(ok).sort(), ['code', 'errorKind', 'ms', 'sslExpires'], 'salida mínima: sin cabeceras ni cuerpo');
  assert.strictEqual((await check(base + '/head405', allow)).code, 200, 'si HEAD no se admite, se reintenta con GET');
  assert.strictEqual((await check(base + '/missing', allow)).code, 404);
  const hitsBefore = hits;
  assert.strictEqual((await check(base + '/to-metadata', allow)).errorKind, 'blocked', 'una redirección a metadatos se corta');
  assert.strictEqual((await check(base + '/to-loopback-other', allow)).errorKind, 'blocked', 'una redirección a otro puerto local se corta');
  assert.strictEqual(hits, hitsBefore + 2, 'solo se visitó el primer salto de cada redirección');
  assert.strictEqual((await check(base + '/loop', allow)).errorKind, 'other', 'demasiadas redirecciones');
  const t0 = Date.now();
  assert.strictEqual((await check(base + '/slow', allow)).errorKind, 'timeout');
  assert.ok(Date.now() - t0 < 7000, 'tiempo total acotado');
  srv.closeAllConnections && srv.closeAllConnections(); srv.close();
  assert.strictEqual(await kind('http://127.0.0.1:' + port + '/ok', allow), 'refused', 'servidor caído -> conexión rechazada');
  console.log('OK: netcheck');
})().catch((e) => { console.error(e); process.exit(1); });
