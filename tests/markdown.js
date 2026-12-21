// El Markdown de las notas nunca debe generar HTML ejecutable (se evalúa el módulo del navegador sin cargarlo como ESM).
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const src = fs.readFileSync(path.join(__dirname, '..', 'public', 'js', 'markdown.js'), 'utf8').replace(/^export /gm, '');
const md = new Function(src + '\nreturn md;')();

// Formato básico
assert.strictEqual(md('# Título'), '<h4>Título</h4>');
assert.strictEqual(md('hola **fuerte** y *suave* y `cod`'), '<p>hola <strong>fuerte</strong> y <em>suave</em> y <code>cod</code></p>');
assert.ok(md('- a\n- b').startsWith('<ul><li>a</li><li>b</li></ul>'));
assert.ok(md('1. a\n2. b').startsWith('<ol><li>a</li><li>b</li></ol>'));
assert.ok(/class="tl"/.test(md('- [ ] pendiente\n- [x] hecho')) && md('- [x] hecho').includes('☑'));
assert.strictEqual(md('```\n<b>x</b>\n```'), '<pre><code>&lt;b&gt;x&lt;/b&gt;</code></pre>');
assert.strictEqual(md('[sitio](https://ejemplo.cl/a?x=1&y=2)'), '<p><a href="https://ejemplo.cl/a?x=1&amp;y=2" target="_blank" rel="noopener noreferrer">sitio</a></p>');
assert.ok(md('visita https://ejemplo.cl.').includes('href="https://ejemplo.cl"') && md('visita https://ejemplo.cl.').includes('</a>.'), 'URL suelta sin el punto final');

// Seguridad: ninguna entrada genera etiquetas ni atributos fuera de la lista
const attacks = [
  '<script>alert(1)</script>', '<img src=x onerror=alert(1)>', '[x](javascript:alert(1))', '[x](JaVaScRiPt:alert(1))', '[x](data:text/html;base64,AAAA)',
  '[x](https://a.cl" onmouseover="alert(1))', '**<img src=x onerror=alert(1)>**', '`<script>`', '![img](https://evil.test/x.png)', '<a href="javascript:alert(1)">x</a>',
  '- <iframe src=//evil></iframe>', '# <svg onload=alert(1)>', '[a](https://x.cl)[b](vbscript:x)', 'https://x.cl/"onmouseover="alert(1)', '```\n</code></pre><script>alert(1)</script>\n```',
];
const ALLOWED = new Set(['h4', 'p', 'ul', 'ol', 'li', 'pre', 'code', 'strong', 'em', 'a', 'br', 'span']);
for (const a of attacks) {
  const out = md(a);
  for (const m of out.matchAll(/<\/?([a-z0-9]+)([^>]*)>/gi)) {
    assert.ok(ALLOWED.has(m[1].toLowerCase()), 'etiqueta no permitida en ' + JSON.stringify(a) + ': ' + m[0]);
    if (m[1].toLowerCase() === 'a' && m[0][1] !== '/') assert.ok(/^ href="(https?:\/\/|mailto:)[^"<>]*" target="_blank" rel="noopener noreferrer"$/i.test(m[2]), 'enlace inseguro en ' + JSON.stringify(a) + ': ' + m[0]);
    else if (!['span', 'li', 'a'].includes(m[1].toLowerCase())) assert.strictEqual(m[2], '', 'atributos inesperados en ' + JSON.stringify(a) + ': ' + m[0]);
  }
  assert.ok(!/<[a-z]*[^>]*\son[a-z]+=/i.test(out), 'manejador de evento en ' + JSON.stringify(a));
  assert.ok(!/href="\s*(javascript|data|vbscript):/i.test(out), 'esquema peligroso en ' + JSON.stringify(a));
}
console.log('OK: markdown');
