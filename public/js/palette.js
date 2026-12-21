import { actions } from './actions.js';
import { ico } from './icons.js';
import { navigate } from './nav.js';
import { current, norm, state } from './state.js';
import { backdrop, closeLayer, layers, nextUid, openLayer } from './ui.js';
import { esc } from './util.js';
import { sortedProjects } from './views.js';

// Paleta de comandos (Ctrl/Cmd + K): salta a un proyecto o ejecuta una acción sin usar el ratón
const dummy = () => document.createElement('button'); // las acciones que bloquean su botón reciben uno descartable
function items() {
  const p = current();
  const go = (label, id, hint = '') => ({ label, hint, group: 'Ir a', run: () => navigate(id) });
  const act = (label, name, hint = '') => ({ label, hint, group: 'Acciones', run: () => actions[name](dummy()) });
  const list = [go('Resumen', null), go('Hoy', 'hoy'), ...sortedProjects().map((x) => go(x.name, x.id, x.client || ''))];
  list.push(act('Nuevo proyecto', 'newp'));
  if (p) list.push(act('Nueva tarea', 'addtask', p.name), act('Nuevo acceso', 'addc', p.name), act('Nuevo vencimiento', 'addrem', p.name), act('Subir archivos', 'pfup', p.name),
    act('Sincronizar ramas de GitHub', 'sync', p.name), act('Editar proyecto', 'editp', p.name));
  list.push(act('Exportar respaldo', 'backup'), act('Cambiar contraseña', 'chpw'), act('Cerrar sesión', 'logout'));
  return list;
}

export function openPalette() {
  if (layers.length || !state.user || !state.loaded) return;
  const n = nextUid(), all = items();
  let shown = all, cur = 0;
  const bg = document.createElement('div'); bg.className = 'modal-bg palette-bg';
  bg.innerHTML = `<div class="modal palette" role="dialog" aria-modal="true" aria-label="Paleta de comandos">
    <input type="text" id="pal${n}" class="search" placeholder="Busca un proyecto o una acción…" autocomplete="off" role="combobox" aria-expanded="true" aria-controls="pal${n}-l" aria-label="Buscar proyecto o acción">
    <div id="pal${n}-l" role="listbox" class="pal-list"></div>
    <div class="mute pal-foot">↑↓ moverse · Enter elegir · Esc cerrar · «/» busca · «n» nuevo proyecto</div></div>`;
  const input = bg.querySelector('input'), box = bg.querySelector('.pal-list');
  const draw = () => {
    box.innerHTML = shown.length ? shown.map((it, i) => `<button type="button" role="option" id="pal${n}-${i}" class="pal-item${i === cur ? ' on' : ''}" aria-selected="${i === cur}" data-k="${i}"><span>${esc(it.label)}</span><span class="mute">${esc(it.hint || it.group)}</span></button>`).join('')
      : '<div class="empty pad" role="status">Sin resultados</div>';
    input.setAttribute('aria-activedescendant', shown.length ? `pal${n}-${cur}` : '');
    const on = box.querySelector('.on'); if (on) on.scrollIntoView({ block: 'nearest' });
  };
  const l = openLayer(bg, () => closeLayer(l));
  const run = (it) => { closeLayer(l); if (it) setTimeout(() => it.run(), 0); };
  input.addEventListener('input', () => { const q = norm(input.value.trim()); shown = q ? all.filter((it) => norm(it.label + ' ' + (it.hint || '')).includes(q)) : all; cur = 0; draw(); });
  input.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); if (shown.length) { cur = (cur + (e.key === 'ArrowDown' ? 1 : -1) + shown.length) % shown.length; draw(); } }
    else if (e.key === 'Enter') { e.preventDefault(); run(shown[cur]); }
  });
  box.addEventListener('click', (e) => { const b = e.target.closest('[data-k]'); if (b) run(shown[+b.dataset.k]); });
  backdrop(bg, () => closeLayer(l));
  draw(); input.focus();
}

document.addEventListener('keydown', (e) => {
  if ((e.ctrlKey || e.metaKey) && !e.altKey && e.key.toLowerCase() === 'k') { e.preventDefault(); openPalette(); }
});
