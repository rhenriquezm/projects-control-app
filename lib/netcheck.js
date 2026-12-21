// Comprobación manual de una URL (código HTTP, tiempo y vencimiento del certificado), con controles contra SSRF:
//  - solo http/https, sin credenciales en la URL y solo los puertos 80, 443, 8080 y 8443;
//  - el nombre se resuelve y se rechaza si CUALQUIER dirección es privada, loopback, link-local, de metadatos, etc.;
//  - la conexión se ancla a la dirección ya validada (sin segunda resolución: anti DNS rebinding);
//  - redirecciones manuales (máx. 3) que repiten todas las validaciones en cada salto;
//  - tiempo total de 5 s, sin leer el cuerpo y salida mínima: nunca cabeceras, cuerpos ni mensajes del sistema.
const dns = require('dns');
const net = require('net');
const http = require('http');
const https = require('https');

const PORTS = new Set([80, 443, 8080, 8443]);
const MAX_HOPS = 3, TOTAL_MS = 5000;

// ---------- Direcciones bloqueadas ----------
const V4 = [ // [base, bits]
  ['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16], ['172.16.0.0', 12], ['192.0.0.0', 24],
  ['192.0.2.0', 24], ['192.88.99.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15], ['198.51.100.0', 24], ['203.0.113.0', 24], ['224.0.0.0', 4], ['240.0.0.0', 4],
];
const v4num = (s) => s.split('.').reduce((a, o) => (a * 256) + Number(o), 0);
const v4blocked = (ip) => { const n = v4num(ip); return V4.some(([b, bits]) => Math.floor(n / 2 ** (32 - bits)) === Math.floor(v4num(b) / 2 ** (32 - bits))); };

// Expande una IPv6 a 8 grupos de 16 bits (acepta «::» y un IPv4 final); devuelve null si no es válida
function v6groups(ip) {
  let s = ip.split('%')[0].toLowerCase();
  const m = /(\d+\.\d+\.\d+\.\d+)$/.exec(s);
  if (m) { if (!net.isIPv4(m[1])) return null; const n = v4num(m[1]); s = s.slice(0, -m[1].length) + ((n >>> 16) & 0xffff).toString(16) + ':' + (n & 0xffff).toString(16); }
  const parts = s.split('::');
  if (parts.length > 2) return null;
  const head = parts[0] ? parts[0].split(':') : [], tail = parts.length === 2 && parts[1] ? parts[1].split(':') : [];
  const fill = 8 - head.length - tail.length;
  if ((parts.length === 1 && fill !== 0) || fill < 0) return null;
  const g = [...head, ...Array(parts.length === 2 ? fill : 0).fill('0'), ...tail].map((x) => parseInt(x || '0', 16));
  return g.length === 8 && g.every((x) => x >= 0 && x <= 0xffff) ? g : null;
}
function v6blocked(ip) {
  const g = v6groups(ip);
  if (!g) return true; // lo que no se puede interpretar, se bloquea
  const [a, b, c, d, e, f, x, y] = g;
  if (g.every((v) => v === 0)) return true; // ::
  if (g.slice(0, 7).every((v) => v === 0) && y === 1) return true; // ::1
  if (a === 0 && b === 0 && c === 0 && d === 0 && e === 0 && f === 0xffff) return v4blocked(`${x >> 8}.${x & 255}.${y >> 8}.${y & 255}`); // ::ffff:a.b.c.d
  if (a === 0 && b === 0 && c === 0 && d === 0 && e === 0 && f === 0) return true; // IPv4 compatible (::a.b.c.d) obsoleta
  if ((a & 0xfe00) === 0xfc00) return true; // fc00::/7 (únicas locales)
  if ((a & 0xffc0) === 0xfe80) return true; // fe80::/10 (link-local)
  if ((a & 0xff00) === 0xff00) return true; // ff00::/8 (multicast)
  if (a === 0x64 && b === 0xff9b) return true; // 64:ff9b::/96 (NAT64)
  if (a === 0x2002) return true; // 2002::/16 (6to4)
  if (a === 0 && b === 0 && c === 0 && d === 0 && e === 0xffff && f === 0) return true; // ::ffff:0:a.b.c.d (SIIT)
  if ((a & 0xffc0) === 0xfec0) return true; // fec0::/10 (site-local)
  if (a === 0x100 && b === 0 && c === 0 && d === 0) return true; // 100::/64
  if (a === 0x2001 && b < 0x200) return true; // 2001::/23 (protocolos IETF, Teredo)
  if (a === 0x2001 && b === 0xdb8) return true; // 2001::/32 (Teredo) y 2001:db8::/32 (documentación)
  return false;
}
const isBlockedIp = (ip) => (net.isIPv4(ip) ? v4blocked(ip) : net.isIPv6(ip) ? v6blocked(ip) : true);

// ---------- Errores y fechas ----------
function errKind(e) {
  const c = e && e.code;
  if (c === 'ENOTFOUND' || c === 'EAI_AGAIN' || c === 'EAI_NODATA') return 'dns';
  if (c === 'ECONNREFUSED' || c === 'ECONNRESET' || c === 'EHOSTUNREACH' || c === 'ENETUNREACH') return 'refused';
  if (c === 'ETIMEDOUT' || e.message === 'timeout') return 'timeout';
  if (/^(CERT_|DEPTH_ZERO|UNABLE_TO|SELF_SIGNED|ERR_TLS|ERR_SSL|HOSTNAME_MISMATCH)/.test(c || '') || /certificate|handshake|ssl|tls/i.test((e && e.message) || '')) return 'tls';
  return 'other';
}
const day = (v) => { const d = new Date(v); return isNaN(d) ? null : d.toISOString().slice(0, 10); };

// ---------- Una petición anclada a una IP validada ----------
function request(url, method, ip, family, remaining) {
  return new Promise((resolve, reject) => {
    const mod = url.protocol === 'https:' ? https : http;
    const req = mod.request({
      hostname: url.hostname.replace(/^\[|\]$/g, ''), port: url.port || (url.protocol === 'https:' ? 443 : 80), path: url.pathname + url.search, method,
      headers: { 'User-Agent': 'projects-control-app', Accept: '*/*', Connection: 'close' }, agent: false,
      // la conexión usa SIEMPRE la dirección ya validada; el nombre original se conserva para SNI y el certificado
      lookup: (h, o, cb) => (o && o.all ? cb(null, [{ address: ip, family }]) : cb(null, ip, family)),
    }, (res) => {
      let cert = null;
      try { if (res.socket && res.socket.getPeerCertificate) cert = res.socket.getPeerCertificate(); } catch { /* sin certificado */ }
      const out = { code: res.statusCode, location: res.headers.location || null, sslExpires: cert && cert.valid_to ? day(cert.valid_to) : null };
      res.destroy(); // no se lee el cuerpo
      resolve(out);
    });
    const hard = setTimeout(() => req.destroy(Object.assign(new Error('timeout'), { code: 'ETIMEDOUT' })), Math.max(1, remaining)); // tope absoluto
    req.setTimeout(Math.max(1, remaining), () => req.destroy(Object.assign(new Error('timeout'), { code: 'ETIMEDOUT' })));
    req.on('close', () => clearTimeout(hard));
    req.on('error', reject);
    req.end();
  });
}

async function resolveAll(host) {
  const h = host.replace(/^\[|\]$/g, '');
  if (net.isIP(h)) return [{ address: h, family: net.isIP(h) }];
  let timer;
  const limit = new Promise((_, rej) => { timer = setTimeout(() => rej(Object.assign(new Error('timeout'), { code: 'ETIMEDOUT' })), TOTAL_MS); });
  try { return await Promise.race([dns.promises.lookup(h, { all: true, verbatim: true }), limit]); } finally { clearTimeout(timer); }
}

// opts.allowHosts: lista de «host:puerto» exentos de los bloqueos (SOLO para pruebas; app.js la llena solo con NODE_ENV=test)
async function check(urlStr, opts = {}) {
  const t0 = Date.now(), allow = new Set(opts.allowHosts || []);
  const fail = (errorKind) => ({ code: null, ms: Date.now() - t0, errorKind, sslExpires: null });
  let url;
  try { url = new URL(String(urlStr)); } catch { return fail('other'); }
  let sslExpires = null;
  for (let hop = 0; hop <= MAX_HOPS; hop++) {
    const port = Number(url.port || (url.protocol === 'https:' ? 443 : 80));
    const exempt = allow.has(url.hostname.replace(/^\[|\]$/g, '') + ':' + port);
    if (!/^https?:$/.test(url.protocol) || url.username || url.password || (!PORTS.has(port) && !exempt)) return fail('blocked');
    let addrs;
    try { addrs = await resolveAll(url.hostname); } catch (e) { return fail(errKind(e)); }
    if (!addrs.length) return fail('dns');
    if (!exempt && addrs.some((a) => isBlockedIp(a.address))) return fail('blocked');
    const left = () => TOTAL_MS - (Date.now() - t0);
    if (left() <= 0) return fail('timeout');
    let r;
    try {
      r = await request(url, 'HEAD', addrs[0].address, addrs[0].family, left());
      if ((r.code === 405 || r.code === 501) && left() > 0) r = await request(url, 'GET', addrs[0].address, addrs[0].family, left());
    } catch (e) { return fail(errKind(e)); }
    if (url.protocol === 'https:' && r.sslExpires) sslExpires = r.sslExpires;
    if (r.code >= 300 && r.code < 400 && r.location) {
      try { url = new URL(r.location, url); } catch { return fail('other'); }
      continue;
    }
    return { code: r.code, ms: Date.now() - t0, errorKind: null, sslExpires };
  }
  return fail('other'); // demasiadas redirecciones
}

module.exports = { check, isBlockedIp };
