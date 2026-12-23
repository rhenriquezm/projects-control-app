import { actions, setAcct, tOp, uploadFiles } from './actions.js';
import { idFromHref, navigate, refresh } from './nav.js';
import { current, state } from './state.js';
import { fail, focusKey, layers, trapTab } from './ui.js';
import { plistItems, render, syncFilters, tasksHtml } from './views.js';

document.addEventListener('click', (e) => {
  if (state.acctOpen && !e.target.closest('#acct-btn')) setAcct(false); // clic fuera o en una opción: cierra el menú de cuenta
  const nav = e.target.closest('a[data-nav]');
  if (nav && e.button === 0 && !(e.metaKey || e.ctrlKey || e.shiftKey || e.altKey)) { e.preventDefault(); navigate(idFromHref(nav.getAttribute('href'))); return; }
  const el = e.target.closest('[data-a]');
  if (el && actions[el.dataset.a] && el.tagName !== 'SELECT') { state.fk = focusKey(el); actions[el.dataset.a](el); }
});
document.addEventListener('change', async (e) => {
  const el = e.target;
  if (el.id === 'pf-input') { const files = [...el.files]; el.value = ''; uploadFiles(files); return; }
  const fk = { 'f-status': 'fs', 'f-client': 'fc', 'f-tag': 'ft' }[el.id];
  if (fk) { state[fk] = el.value; document.getElementById('plist-items').innerHTML = plistItems(); syncFilters(); return; }
  if (!el.matches || !el.matches('[data-a="ts"]')) return;
  state.fk = focusKey(el);
  document.querySelectorAll('[data-a="ts"]').forEach((x) => (x.disabled = true)); // evita clics a mitad de guardado
  tOp('PUT', 'tasks/' + el.dataset.i, { status: el.value }).catch(async (err) => { fail(err); if (state.user) await refresh().catch(() => {}); });
});
// Arrastrar y soltar archivos sobre la tarjeta de documentos
const dropZone = (e) => (e.dataTransfer && [...(e.dataTransfer.types || [])].includes('Files') ? e.target.closest('#pf-drop') : null);
document.addEventListener('dragover', (e) => {
  const z = dropZone(e);
  document.querySelectorAll('#pf-drop.drop').forEach((x) => { if (x !== z) x.classList.remove('drop'); });
  if (z && !layers.length) { e.preventDefault(); z.classList.add('drop'); }
  else if (e.dataTransfer && [...(e.dataTransfer.types || [])].includes('Files')) { e.preventDefault(); e.dataTransfer.dropEffect = 'none'; } // evita que el navegador abra el archivo
});
document.addEventListener('dragleave', (e) => { if (!e.relatedTarget) document.querySelectorAll('#pf-drop.drop').forEach((x) => x.classList.remove('drop')); });
document.addEventListener('drop', (e) => {
  if (!e.dataTransfer || ![...(e.dataTransfer.types || [])].includes('Files')) return;
  e.preventDefault();
  document.querySelectorAll('#pf-drop.drop').forEach((x) => x.classList.remove('drop'));
  if (dropZone(e) && !layers.length && state.user) uploadFiles([...e.dataTransfer.files]);
});
// Reordenar tareas: arrastrando el asa o con las flechas arriba/abajo (solo dentro del mismo grupo de estado)
let dragId = null;
const clearOver = () => document.querySelectorAll('.task.over-top,.task.over-bottom,.task.dragging').forEach((x) => x.classList.remove('over-top', 'over-bottom', 'dragging'));
export async function moveTask(tid, before) {
  try { await tOp('POST', 'tasks/' + tid + '/move', { before }); } catch (er) { fail(er); }
}
// Id de la tarea antes de la cual se inserta, según la mitad de la fila donde se suelta (null = al final)
function dropBefore(row, clientY) {
  const r = row.getBoundingClientRect();
  if (clientY <= r.top + r.height / 2) return row.dataset.t;
  const next = siblingTask(row, 1);
  return next ? next.dataset.t : null;
}
// Fila de tarea vecina dentro del mismo grupo (las subtareas viven en un contenedor aparte y se saltan)
function siblingTask(row, dir) {
  let n = dir < 0 ? row.previousElementSibling : row.nextElementSibling;
  while (n && !n.classList.contains('task')) n = dir < 0 ? n.previousElementSibling : n.nextElementSibling;
  return n;
}
document.addEventListener('dragstart', (e) => {
  const g = e.target.closest && e.target.closest('[data-a="tgrip"]'); if (!g) return;
  const row = g.closest('.task'); dragId = g.dataset.i;
  e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', dragId);
  if (row) { e.dataTransfer.setDragImage(row, 16, 16); row.classList.add('dragging'); }
});
document.addEventListener('dragover', (e) => {
  if (!dragId) return;
  const row = e.target.closest && e.target.closest('.task'), from = document.querySelector('.task.dragging');
  if (!row || !from || row.parentElement !== from.parentElement) return; // solo dentro del mismo grupo
  e.preventDefault(); e.dataTransfer.dropEffect = 'move';
  const r = row.getBoundingClientRect(), top = e.clientY <= r.top + r.height / 2;
  document.querySelectorAll('.task.over-top,.task.over-bottom').forEach((x) => x.classList.remove('over-top', 'over-bottom'));
  row.classList.add(top ? 'over-top' : 'over-bottom');
});
document.addEventListener('drop', (e) => {
  if (!dragId) return;
  const row = e.target.closest && e.target.closest('.task'), from = document.querySelector('.task.dragging');
  const id = dragId; dragId = null;
  if (!row || !from || row.parentElement !== from.parentElement) return clearOver();
  e.preventDefault();
  const before = dropBefore(row, e.clientY); clearOver();
  if (before !== id) moveTask(id, before);
});
document.addEventListener('dragend', () => { dragId = null; clearOver(); });
document.addEventListener('keydown', (e) => {
  const g = e.target.closest && e.target.closest('[data-a="tgrip"]');
  if (!g || (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') || layers.length) return;
  e.preventDefault();
  const row = g.closest('.task'), nb = siblingTask(row, e.key === 'ArrowUp' ? -1 : 1);
  if (!nb) return;
  state.fk = focusKey(g);
  if (e.key === 'ArrowUp') moveTask(g.dataset.i, nb.dataset.t);
  else { const after = siblingTask(nb, 1); moveTask(g.dataset.i, after ? after.dataset.t : null); }
});
document.addEventListener('input', (e) => {
  if (e.target.id === 'tq') { state.tq = e.target.value; const l = document.getElementById('tasks-list'), p = current(); if (l && p) l.innerHTML = tasksHtml(p); return; }
  if (e.target.id !== 'q') return;
  state.q = e.target.value; document.getElementById('plist-items').innerHTML = plistItems();
});
// Menú de cuenta: flechas entre opciones, Esc cierra y devuelve el foco al botón; Tab fuera lo cierra
document.addEventListener('keydown', (e) => {
  if (!state.acctOpen || layers.length) return;
  const items = [...document.querySelectorAll('#acct-menu [role="menuitem"]')], i = items.indexOf(document.activeElement);
  if (e.key === 'Escape') { e.preventDefault(); setAcct(false); document.getElementById('acct-btn').focus(); }
  else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); items[(i + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length].focus(); }
});
document.addEventListener('focusin', (e) => { if (state.acctOpen && !e.target.closest('.acct')) setAcct(false); });
document.addEventListener('keydown', (e) => {
  const top = layers[layers.length - 1];
  if (top) {
    if (e.key === 'Escape') { e.preventDefault(); top.onEsc(); } else if (e.key === 'Tab') trapTab(e, top.bg);
    return;
  }
  // Atajos: «/» busca, «n» nuevo proyecto (no se activan al escribir en un campo)
  if (!state.user || !state.loaded || e.ctrlKey || e.metaKey || e.altKey) return;
  const t = e.target;
  if (t.closest && t.closest('input,textarea,select,[contenteditable="true"]')) return;
  if (e.key === '/') {
    e.preventDefault();
    let q = document.getElementById('q');
    if (q && q.offsetParent === null) { state.menu = true; render(); q = document.getElementById('q'); }
    if (q) q.focus();
  } else if (e.key === 'n') { e.preventDefault(); actions.newp(); }
});
