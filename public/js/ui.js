import { actions } from './actions.js';
import { modal } from './forms.js';
import { ico } from './icons.js';
import { $app } from './state.js';
import { esc } from './util.js';

// ---------- Avisos (toasts) ----------
export const toastBox = (() => {
  const box = document.createElement('div'); box.id = 'toasts'; box.setAttribute('aria-live', 'polite'); document.body.appendChild(box); return box;
})();
export function toast(msg, o = {}) {
  const bad = o.type === 'error';
  const t = document.createElement('div'); t.className = 'toast ' + (bad ? 'bad' : 'good');
  if (bad) t.setAttribute('role', 'alert');
  t.innerHTML = ico(bad ? 'alert' : 'check') + '<span class="tmsg"></span>';
  t.querySelector('.tmsg').textContent = msg;
  if (o.action) {
    const b = document.createElement('button'); b.type = 'button'; b.className = 'sm'; b.textContent = o.action.label;
    b.onclick = async () => { b.disabled = true; t.remove(); try { await o.action.fn(); } catch (e) { toast(e.message, { type: 'error' }); } };
    t.appendChild(b);
  }
  toastBox.appendChild(t);
  setTimeout(() => t.remove(), o.ms || (bad ? 5000 : 3500));
}
export const fail = (e) => toast(e.message, { type: 'error' });

// ---------- Botones ocupados (evita dobles envíos) ----------
export async function withBusy(btn, label, fn) {
  if (!btn || btn.disabled) return;
  const html = btn.innerHTML; btn.disabled = true; btn.setAttribute('aria-busy', 'true');
  if (label) btn.textContent = label;
  try { return await fn(); }
  finally { if (btn.isConnected) { btn.disabled = false; btn.removeAttribute('aria-busy'); btn.innerHTML = html; } }
}

// ---------- Capas (modales y confirmaciones): foco, Escape y trampa de Tab ----------
export const layers = [];
export function focusKey(el) {
  if (!el || el === document.body || !$app.contains(el)) return null;
  if (el.id) return '#' + el.id;
  const a = el.getAttribute('data-a');
  if (a) { const i = el.getAttribute('data-i'); return `[data-a="${a}"]` + (i ? `[data-i="${i}"]` : ''); }
  if (el.matches('a[href]')) return `a[href="${el.getAttribute('href')}"]`;
  return null;
}
export const refocus = (key) => { const t = key && $app.querySelector(key); if (t) t.focus({ preventScroll: true }); };
export function openLayer(bg, onEsc) {
  const l = { bg, onEsc, opener: document.activeElement, key: focusKey(document.activeElement) };
  if (layers.length) layers[layers.length - 1].bg.inert = true;
  layers.push(l); document.body.appendChild(bg); $app.inert = true; return l;
}
export function closeLayer(l) {
  const i = layers.indexOf(l); if (i < 0) return;
  layers.splice(i, 1); l.bg.remove();
  if (layers.length) layers[layers.length - 1].bg.inert = false; else $app.inert = false;
  if (l.opener && l.opener.isConnected && !$app.inert) l.opener.focus({ preventScroll: true });
  else if (!layers.length) refocus(l.key);
  else if (l.opener && l.opener.isConnected) l.opener.focus({ preventScroll: true });
}
export function closeAllLayers() { while (layers.length) closeLayer(layers[layers.length - 1]); }
// Cierra solo si el clic empezó y terminó en el fondo (no al arrastrar para seleccionar texto)
export function backdrop(bg, fn) {
  let down = false;
  bg.addEventListener('mousedown', (e) => { down = e.target === bg; });
  bg.addEventListener('click', (e) => { if (e.target === bg && down) fn(); down = false; });
}
export const FOCUSABLE = 'button:not([disabled]),[href],input:not([disabled]),select:not([disabled]),textarea:not([disabled])';
export function trapTab(e, bg) {
  const els = [...bg.querySelectorAll(FOCUSABLE)].filter((x) => x.offsetParent !== null);
  if (!els.length) return;
  const first = els[0], last = els[els.length - 1];
  if (!bg.contains(document.activeElement)) { e.preventDefault(); first.focus(); }
  else if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
  else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
}

let uid = 0;
export const nextUid = () => ++uid;
export function confirmDialog({ title, message, confirmText = 'Confirmar', danger = true }) {
  return new Promise((resolve) => {
    const n = nextUid();
    const bg = document.createElement('div'); bg.className = 'modal-bg';
    bg.innerHTML = `<div class="modal confirm" role="alertdialog" aria-modal="true" aria-labelledby="cd${n}-t" aria-describedby="cd${n}-m">
      <h3 id="cd${n}-t" class="mtitle">${esc(title)}</h3><p id="cd${n}-m" class="mute">${esc(message)}</p>
      <div class="row actions"><button type="button" data-c="0">Cancelar</button><button type="button" class="${danger ? 'danger solid' : 'primary'}" data-c="1">${esc(confirmText)}</button></div></div>`;
    const done = (v) => { closeLayer(l); resolve(v); };
    const l = openLayer(bg, () => done(false));
    bg.querySelector('[data-c="0"]').onclick = () => done(false);
    bg.querySelector('[data-c="1"]').onclick = () => done(true);
    backdrop(bg, () => done(false));
    bg.querySelector('[data-c="0"]').focus();
  });
}
