// Markdown básico y seguro: TODO el texto se escapa primero y solo se emiten etiquetas fijas (h4, p, ul, ol, li, pre, code, strong, em, a).
// Sin HTML crudo, sin imágenes, sin tablas. Los enlaces solo admiten http, https y mailto.
const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const e = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ESC[c]);
const SAFE_URL = /^(https?:\/\/|mailto:)[^\s]*$/i;

// Reglas en línea sobre texto ya escapado; el código en línea no se procesa
function inline(escaped) {
  return escaped.split(/(`[^`\n]+`)/).map((part, i) => {
    if (i % 2 === 1) return `<code>${part.slice(1, -1)}</code>`;
    let t = part
      .replace(/\[([^\]\n]+)\]\(([^)\s]+)\)/g, (m, label, url) => (SAFE_URL.test(url) ? `<a href="${url}" target="_blank" rel="noopener noreferrer">${label}</a>` : m))
      .replace(/\*\*([^*\n]+)\*\*/g, '<strong>$1</strong>')
      .replace(/(^|[^*\w])\*([^*\n]+)\*(?![*\w])/g, '$1<em>$2</em>');
    // URL sueltas: se enlazan solo las que no están ya dentro de un enlace o atributo
    t = t.replace(/(<a [^>]*>.*?<\/a>)|(https?:\/\/[^\s<]+)/g, (m, anchor, url) => {
      if (anchor) return anchor;
      const k = /^(.*?)([.,;:!?)\]]*)$/.exec(url);
      return `<a href="${k[1]}" target="_blank" rel="noopener noreferrer">${k[1]}</a>${k[2]}`;
    });
    return t;
  }).join('');
}

export function md(text) {
  const lines = String(text == null ? '' : text).replace(/\r\n?/g, '\n').split('\n');
  const out = [];
  let para = [], list = null, code = null;
  const flushPara = () => { if (para.length) { out.push(`<p>${inline(e(para.join('\n'))).replace(/\n/g, '<br>')}</p>`); para = []; } };
  const flushList = () => { if (list) { out.push(`<${list.tag}>${list.items.join('')}</${list.tag}>`); list = null; } };
  for (const line of lines) {
    if (code) {
      if (/^```/.test(line)) { out.push(`<pre><code>${e(code.join('\n'))}</code></pre>`); code = null; } else code.push(line);
      continue;
    }
    if (/^```/.test(line)) { flushPara(); flushList(); code = []; continue; }
    const h = /^(#{1,3})\s+(.+)$/.exec(line);
    if (h) { flushPara(); flushList(); out.push(`<h4>${inline(e(h[2]))}</h4>`); continue; }
    const li = /^\s*(?:([-*])|(\d+)\.)\s+(.*)$/.exec(line);
    if (li) {
      flushPara();
      const tag = li[1] ? 'ul' : 'ol';
      if (list && list.tag !== tag) flushList();
      if (!list) list = { tag, items: [] };
      const task = /^\[([ xX])\]\s+(.*)$/.exec(li[3]);
      list.items.push(task
        ? `<li class="tl"><span aria-hidden="true">${task[1] === ' ' ? '☐' : '☑'}</span><span class="sr-only">${task[1] === ' ' ? 'Pendiente: ' : 'Hecho: '}</span> ${inline(e(task[2]))}</li>`
        : `<li>${inline(e(li[3]))}</li>`);
      continue;
    }
    if (!line.trim()) { flushPara(); flushList(); continue; }
    flushList(); para.push(line);
  }
  if (code) out.push(`<pre><code>${e(code.join('\n'))}</code></pre>`); // bloque sin cerrar
  flushPara(); flushList();
  return out.join('');
}
