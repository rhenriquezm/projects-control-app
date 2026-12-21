// Comprobaciones estáticas ligeras de public/js/*.js (sin navegador):
// 1) ningún literal entre comillas simples/dobles contiene "${" (interpolación que nunca ocurre);
// 2) todo <button> de las plantillas declara type.
const fs = require('fs');
const path = require('path');
const assert = require('assert');

function badStrings(src) {
  const bad = []; const stack = []; // pila de contextos: 'tpl' (dentro de plantilla) o 'expr' (dentro de ${...})
  let i = 0, line = 1, last = '';
  const n = src.length;
  let mode = 'code'; // code | tpl
  const depth = [];
  while (i < n) {
    const ch = src[i];
    if (ch === '\n') line++;
    if (mode === 'tpl') {
      if (ch === '\\') { i += 2; continue; }
      if (ch === '`') { mode = depth.length ? 'code' : 'code'; i++; last = '`'; continue; }
      if (ch === '$' && src[i + 1] === '{') { stack.push('tpl'); depth.push(1); mode = 'code'; i += 2; last = '{'; continue; }
      i++; continue;
    }
    // modo código
    if (ch === '/' && src[i + 1] === '/') { while (i < n && src[i] !== '\n') i++; continue; }
    if (ch === '/' && src[i + 1] === '*') { i = src.indexOf('*/', i + 2) + 2; continue; }
    if (ch === "'" || ch === '"') {
      const q = ch; const start = i; const startLine = line; i++;
      while (i < n && src[i] !== q) { if (src[i] === '\\') i++; i++; }
      const lit = src.slice(start, i + 1); i++;
      if (lit.includes('${')) bad.push(`línea ${startLine}: ${lit.slice(0, 60)}`);
      last = q; continue;
    }
    if (ch === '`') { mode = 'tpl'; i++; continue; }
    if (ch === '/' && /[(,=:\[!&|?{};]/.test(last || ';')) { // literal de expresión regular
      i++; let cls = false;
      while (i < n && (src[i] !== '/' || cls)) { if (src[i] === '\\') i++; else if (src[i] === '[') cls = true; else if (src[i] === ']') cls = false; i++; }
      i++; last = '/'; continue;
    }
    if (ch === '{') depth.length && (depth[depth.length - 1]++);
    if (ch === '}' && depth.length) {
      depth[depth.length - 1]--;
      if (depth[depth.length - 1] === 0) { depth.pop(); stack.pop(); mode = 'tpl'; i++; continue; }
    }
    if (!/\s/.test(ch)) last = ch;
    i++;
  }
  return bad;
}

const JS = path.join(__dirname, '..', 'public', 'js');
const files = fs.readdirSync(JS).filter((f) => f.endsWith('.js')).sort();
const mods = Object.fromEntries(files.map((f) => [f, fs.readFileSync(path.join(JS, f), 'utf8')]));
const src = Object.values(mods).join('\n');
// cada import nombrado debe existir como export del módulo destino (un olvido solo se vería en el navegador)
const exportsOf = (t) => new Set([...t.matchAll(/^export (?:async function|function|const|let|class) ([\w$]+)/gm)].map((m) => m[1]));
for (const [f, t] of Object.entries(mods)) {
  for (const m of t.matchAll(/^import \{([^}]+)\} from '\.\/([\w-]+\.js)';$/gm)) {
    assert.ok(mods[m[2]], f + ' importa un módulo que no existe: ' + m[2]);
    const ex = exportsOf(mods[m[2]]);
    for (const n of m[1].split(',').map((x) => x.trim())) assert.ok(ex.has(n), f + ' importa ' + n + ' que ' + m[2] + ' no exporta');
  }
}
// autoprueba del detector con el error original
assert.strictEqual(badStrings("const a = cond ? 'x' : '<div>${ico(\"check\")}</div>';").length, 1, 'el detector debe encontrar el literal con ${');
assert.strictEqual(badStrings('const a = `<div>${x ? `it\'s ${y}` : ""}</div>`; const r = /[\'"]/g;').length, 0, 'sin falsos positivos');
assert.deepStrictEqual(badStrings(src), [], 'public/js tiene literales con ${ sin interpolar');
const noType = [...src.matchAll(/<button(?![^>]*\btype=)[^>]*>/g)].map((m) => m[0].slice(0, 60));
assert.deepStrictEqual(noType, [], 'botones sin type en plantillas');
// PWA mínima: manifiesto con rutas relativas (sirve bajo cualquier BASE_PATH) y los íconos que declara; sin service worker (chocaría con Cache-Control: no-store)
const pub = path.join(__dirname, '..', 'public');
const manifest = JSON.parse(fs.readFileSync(path.join(pub, 'manifest.webmanifest'), 'utf8'));
assert.ok(manifest.start_url === './' && manifest.scope === './', 'start_url y scope relativos');
for (const ic of manifest.icons) assert.ok(fs.existsSync(path.join(pub, ic.src)) && !/^(https?:)?\//.test(ic.src), 'ícono del manifiesto: ' + ic.src);
assert.ok(/<link rel="manifest" href="manifest\.webmanifest">/.test(fs.readFileSync(path.join(pub, 'index.html'), 'utf8')), 'index.html enlaza el manifiesto');
assert.ok(!/serviceWorker/.test(src), 'sin service worker');
console.log('OK: ui-static');
