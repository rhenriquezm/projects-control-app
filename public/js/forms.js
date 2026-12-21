import { actions } from './actions.js';
import { ico } from './icons.js';
import { state } from './state.js';
import { backdrop, closeLayer, confirmDialog, layers, nextUid, openLayer, withBusy } from './ui.js';
import { LABEL, esc } from './util.js';

// ---------- Modal de formulario ----------
// Campos: k (clave), l (etiqueta), t (select|area|password|number), o (opciones), req, h (ayuda), ac (autocomplete), ph (placeholder)
export function modal(title, fields, values, onSave, opts = {}) {
  const n = nextUid(), fid = (k) => `m${n}-${k}`;
  const bg = document.createElement('div'); bg.className = 'modal-bg';
  const inp = (f) => {
    const v = values[f.k] == null ? '' : values[f.k];
    const c = `id="${fid(f.k)}" name="${f.k}"${f.req ? ' required aria-required="true"' : ''}${f.h ? ` aria-describedby="${fid(f.k)}-h"` : ''}`;
    if (f.t === 'select') return `<select ${c}>${f.o.map((o) => `<option value="${esc(o)}" ${o === v ? 'selected' : ''}>${esc(LABEL[o] || o)}</option>`).join('')}</select>`;
    if (f.t === 'area') return `<textarea ${c}>${esc(v)}</textarea>`;
    const field = `<input ${c} type="${f.t || 'text'}" value="${f.t === 'password' ? '' : esc(v)}" ${f.ph ? `placeholder="${esc(f.ph)}"` : ''} ${f.t === 'number' ? 'min="0" max="100" inputmode="numeric"' : ''} autocomplete="${esc(f.ac || 'off')}">`;
    return f.t === 'password' ? `<div class="pw">${field}<button type="button" class="sm icon" data-a="pwt" aria-label="Mostrar contraseña" aria-pressed="false" title="Mostrar contraseña">${ico('eye')}</button></div>` : field;
  };
  bg.innerHTML = `<form class="modal" role="dialog" aria-modal="true" aria-labelledby="m${n}-t" novalidate><h3 class="mtitle" id="m${n}-t">${esc(title)}</h3>
    ${fields.map((f) => `<label for="${fid(f.k)}">${esc(f.l)}${f.req ? ' <span class="req" aria-hidden="true">*</span>' : ''}</label>${inp(f)}${f.h ? `<div class="help" id="${fid(f.k)}-h">${esc(f.h)}</div>` : ''}`).join('')}${opts.extra || ''}
    <div class="err" role="alert"></div>
    <div class="row actions"><button type="button" data-c="cx">Cancelar</button><button type="submit" class="primary" data-c="ok">Guardar</button></div></form>`;
  const form = bg.querySelector('form'), errBox = bg.querySelector('.err');
  const read = () => {
    const out = {}; fields.forEach((f) => (out[f.k] = form.elements[f.k].value));
    if (form.elements.clearPassword) out.clearPassword = form.elements.clearPassword.checked;
    return out;
  };
  const showErr = (msg, key) => {
    errBox.textContent = msg;
    const el = (key && form.elements[key]) || form.querySelector('input,textarea,select'); if (el) el.focus();
  };
  const layer = openLayer(bg, () => tryClose());
  const initial = JSON.stringify(read());
  async function tryClose() {
    if (JSON.stringify(read()) !== initial && !(await confirmDialog({ title: '¿Descartar los cambios?', message: 'Tienes cambios sin guardar. Si sales ahora se perderán.', confirmText: 'Descartar' }))) return;
    closeLayer(layer);
  }
  bg.querySelector('[data-c="cx"]').onclick = () => tryClose();
  backdrop(bg, () => tryClose());
  (form.querySelector('input,textarea,select') || form.querySelector('[data-c="ok"]')).focus();
  form.onsubmit = async (e) => {
    e.preventDefault();
    const out = read();
    const missing = fields.find((f) => f.req && !String(out[f.k]).trim());
    if (missing) return showErr(`Completa el campo «${missing.l.replace(/ \(.*$/, '')}».`, missing.k);
    errBox.textContent = '';
    const save = form.querySelector('[data-c="ok"]'), cx = form.querySelector('[data-c="cx"]');
    cx.disabled = true;
    await withBusy(save, 'Guardando…', async () => {
      try { await onSave(out); closeLayer(layer); }
      catch (err) { if (layers.includes(layer)) showErr(err.message, err.field); }
    });
    if (cx.isConnected) cx.disabled = false;
  };
}
export const fieldErr = (msg, field) => { const e = new Error(msg); e.field = field; return e; };

export const PROJECT_FIELDS = () => [
  { k: 'name', l: 'Nombre', req: true }, { k: 'description', l: 'Descripción', t: 'area' },
  { k: 'status', l: 'Estado', t: 'select', o: state.meta.statuses },
  { k: 'client', l: 'Cliente', ph: 'Opcional' }, { k: 'tags', l: 'Etiquetas', ph: 'wordpress, chile, urgente', h: 'Separadas por coma (máx. 10).' },
  { k: 'progress', l: 'Avance manual (%) — se ignora si hay tareas', t: 'number' },
  { k: 'prodUrl', l: 'URL producción', ph: 'https://' }, { k: 'stagingUrl', l: 'URL staging', ph: 'https://' },
  { k: 'repoUrl', l: 'Repositorio GitHub', ph: 'https://github.com/usuario/repo' }, { k: 'notes', l: 'Notas', t: 'area', h: 'Admite Markdown básico: # título, **negrita**, *cursiva*, `código`, listas, - [ ] tareas y [texto](https://…).' },
];
export const NEW_FIELDS = () => [{ k: 'name', l: 'Nombre', req: true }, { k: 'status', l: 'Estado', t: 'select', o: state.meta.statuses },
  { k: 'client', l: 'Cliente', ph: 'Opcional' },
  { k: 'template', l: 'Plantilla', t: 'select', o: ['', ...(state.meta.templates || []).map((t) => t.id)], h: 'Trae tareas, ramas y vencimientos típicos para empezar.' },
  { k: 'repoUrl', l: 'Repositorio GitHub', ph: 'https://github.com/usuario/repo' }];
export const PRIO = ['0', '1', '2', '3'];
export const TASK_FIELDS = (withStatus) => [{ k: 'text', l: 'Tarea', req: true }, ...(withStatus ? [{ k: 'status', l: 'Estado', t: 'select', o: ['todo', 'doing', 'done'] }] : []),
  { k: 'priority', l: 'Prioridad', t: 'select', o: PRIO }, { k: 'dueDate', l: 'Fecha límite (opcional)', t: 'date' }];
export const REM = [{ k: 'kind', l: 'Tipo', t: 'select', o: ['dominio', 'ssl', 'hosting', 'licencia', 'otro'] }, { k: 'label', l: 'Nombre', req: true, ph: 'p. ej. saldev.cl' },
  { k: 'dueDate', l: 'Fecha de vencimiento', t: 'date', req: true }, { k: 'notifyDays', l: 'Avisar con (días de anticipación)', t: 'number', h: 'Entre 0 y 100.' }, { k: 'notes', l: 'Notas' }];
export const BR = [{ k: 'name', l: 'Rama', req: true }, { k: 'status', l: 'Estado', t: 'select', o: ['activa', 'en revisión', 'mergeada', 'abandonada', 'eliminada'] }, { k: 'note', l: 'Nota' }];
export const CR = (editing) => [{ k: 'type', l: 'Tipo', t: 'select', o: state.meta.credTypes }, { k: 'label', l: 'Etiqueta (ej. Servidor producción)', req: true },
  { k: 'host', l: 'Host / URL' }, { k: 'port', l: 'Puerto' }, { k: 'username', l: 'Usuario' },
  { k: 'password', l: editing ? 'Contraseña (vacío = no cambiar)' : 'Contraseña', t: 'password', ac: 'new-password' }, { k: 'notes', l: 'Notas', t: 'area' }];
