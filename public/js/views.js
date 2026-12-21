import { CRED_ICON, brand, ico } from './icons.js';
import { boot, refresh } from './nav.js';
import { api, fmtSize } from './net.js';
import { $app, current, norm, progressOf, state, tstate } from './state.js';
import { focusKey, refocus, withBusy } from './ui.js';
import { BR_CLS, LABEL, esc, linkify, safeUrl } from './util.js';

// ---------- Login ----------
export const pwField = (id, name, ac, label) => `<label for="${id}">${label}</label><div class="pw"><input id="${id}" name="${name}" type="password" autocomplete="${ac}" required>
  <button type="button" class="sm icon" data-a="pwt" aria-label="Mostrar contraseña" aria-pressed="false" title="Mostrar contraseña">${ico('eye')}</button></div>`;
export function renderLogin() {
  state.loaded = false;
  $app.innerHTML = `<form class="login" id="lf">${brand}<h1>Iniciar sesión</h1><div class="mute">Acceso privado</div>
    <label for="lu">Usuario</label><input id="lu" name="u" autocomplete="username" required autofocus>
    ${pwField('lp', 'p', 'current-password', 'Contraseña')}
    <div class="err" id="err" role="alert"></div><button type="submit" class="primary full" id="lsub">Ingresar</button></form>`;
  document.getElementById('lf').onsubmit = async (e) => {
    e.preventDefault();
    const f = e.target, btn = document.getElementById('lsub'), err = document.getElementById('err');
    err.textContent = '';
    let ok = false;
    await withBusy(btn, 'Ingresando…', async () => {
      try { await api('POST', 'login', { username: f.u.value, password: f.p.value }); ok = true; }
      catch (x) { err.textContent = x.message; f.p.focus(); }
    });
    if (ok) await boot();
  };
}

// ---------- Layout ----------
export const ORDER = ['desarrollo', 'pausado', 'idea', 'produccion', 'terminado'];
export const ago = (iso) => {
  const d = Math.floor((Date.now() - new Date(iso)) / 86400000);
  return d <= 0 ? 'hoy' : d === 1 ? 'ayer' : d < 30 ? `hace ${d} días` : d < 365 ? `hace ${Math.floor(d / 30)} mes${d >= 60 ? 'es' : ''}` : 'hace más de un año';
};
export const badge = (st) => `<span class="badge s-${st}">${LABEL[st]}</span>`;
export const dot = (st) => `<span class="dot s-${st}"><span class="sr-only">Estado: ${esc(LABEL[st])}</span></span>`;
export const sortedProjects = () => [...state.projects].sort((a, b) => ORDER.indexOf(a.status) - ORDER.indexOf(b.status) || a.name.localeCompare(b.name));

// Antigüedad de la contraseña y veces que se ha visto (avisa a partir de 90 días sin rotar)
export function credMeta(c) {
  const days = c.rotatedAt ? Math.floor((Date.now() - new Date(c.rotatedAt)) / 86400000) : null;
  const rot = c.rotatedAt ? `Rotada ${ago(c.rotatedAt)}` : 'Sin fecha de rotación';
  const seen = c.revealCount ? ` · Vista ${c.revealCount} ${c.revealCount === 1 ? 'vez' : 'veces'} (última ${ago(c.lastRevealedAt)})` : '';
  return `<div class="mute cmeta${days !== null && days >= 90 ? ' warn' : ''}">${rot}${days !== null && days >= 90 ? ' · conviene rotarla' : ''}${seen}</div>`;
}
const when = (iso) => new Date(iso).toLocaleString('es-CL', { dateStyle: 'short', timeStyle: 'short' });
export function activityHtml(p) {
  if (!state.act || state.act.pid !== p.id) return '<div class="empty">Pulsa «Ver actividad» para cargar el historial de cambios del proyecto.</div>';
  return state.act.items.map((a) => `<div class="fitem"><span class="fn">${esc(a.message)}</span><span class="mute fs">${esc(when(a.at))}</span></div>`).join('') || '<div class="empty">Sin actividad registrada.</div>';
}

export function plistItems() {
  const all = sortedProjects();
  if (!all.length) return '<div class="empty pad">Aún no hay proyectos</div>';
  const q = norm(state.q.trim());
  const taskHit = (x) => (q ? (x.tasks || []).find((t) => norm(t.text).includes(q)) : null);
  const list = q ? all.filter((x) => norm(x.name).includes(q) || taskHit(x)) : all;
  if (!list.length) return '<div class="empty pad" role="status">Sin resultados</div>';
  return list.map((x) => `<a class="item ${x.id === state.sel ? 'active' : ''}" href="#p/${esc(x.id)}" data-nav ${x.id === state.sel ? 'aria-current="page"' : ''}>
      <div class="l1">${dot(x.status)}<span class="nm">${esc(x.name)}</span><span class="pc">${progressOf(x)}%</span></div>
      <div class="bar" aria-hidden="true"><i style="width:${progressOf(x)}%"></i></div>${q && !norm(x.name).includes(q) ? `<div class="hit mute">Tarea: ${esc(taskHit(x).text)}</div>` : ''}</a>`).join('');
}

export function render() {
  const p = current();
  const key = focusKey(document.activeElement) || state.fk; state.fk = null;
  $app.innerHTML = `<div class="layout ${p ? 'has-sel' : ''} ${state.menu ? 'menu-open' : ''}"><aside class="side">
    ${brand}
    <div class="plist" id="plist">
      <a class="item ${!p ? 'active' : ''}" href="#" data-nav ${!p ? 'aria-current="page"' : ''}><div class="l1"><span class="nm home">${ico('grid')}Resumen</span></div></a>
      <div class="navlabel"><span>Proyectos (${state.projects.length})</span><button type="button" class="primary sm" data-a="newp">${ico('plus')}Nuevo</button></div>
      ${state.projects.length ? `<input type="search" id="q" class="search" placeholder="Buscar proyecto…" aria-label="Buscar proyecto" autocomplete="off" value="${esc(state.q)}">` : ''}
      <div id="plist-items">${plistItems()}</div>
    </div>
    <div class="sidefoot"><div class="who" title="${esc(state.user)}"><span class="avatar" aria-hidden="true">${esc([...String(state.user || '?')][0].toUpperCase())}</span><span class="wname">${esc(state.user)}</span></div><div class="footacts">
      ${p ? `<button type="button" class="sm only-m" data-a="menu" aria-expanded="${state.menu}" aria-controls="plist">${ico('folder')}Proyectos</button>` : ''}
      <button type="button" class="sm" data-a="chpw" aria-label="Cambiar contraseña" title="Cambiar contraseña">${ico('key')}<span class="flbl">Contraseña</span></button><button type="button" class="sm" data-a="logout">${ico('logout')}Salir</button></div></div>
  </aside><main class="main">${p ? detail(p) : dashboard()}</main></div>`;
  refocus(key);
}

// ---------- Dashboard ----------
export function attention() {
  const out = [];
  for (const p of state.projects) {
    const days = Math.floor((Date.now() - new Date(p.updatedAt || p.createdAt)) / 86400000);
    if (p.status !== 'terminado' && days >= 30) out.push([p, `Sin cambios ${ago(p.updatedAt || p.createdAt)}`]);
    if (!p.repoUrl) out.push([p, 'Sin repositorio de GitHub']);
    if (!p.credentials.length) out.push([p, 'Sin accesos guardados']);
    if (p.status === 'produccion' && !p.prodUrl) out.push([p, 'En producción sin URL']);
    const act = p.branches.filter((b) => b.status === 'activa').length;
    if (act > 4) out.push([p, `${act} ramas activas`]);
    if (p.status === 'desarrollo' && progressOf(p) === 0) out.push([p, 'En desarrollo con 0% de avance']);
  }
  // agrupa los motivos por proyecto
  const g = new Map();
  for (const [p, t] of out) g.set(p, [...(g.get(p) || []), t]);
  return [...g.entries()];
}

export function dashboard() {
  const ps = state.projects;
  if (!ps.length) return `<div class="card hero"><h2>Bienvenido</h2><p class="mute">Aún no tienes proyectos. Crea el primero para guardar sus accesos, ramas y avance.</p><button type="button" class="primary" data-a="newp">${ico('plus')}Nuevo proyecto</button></div>`;
  const n = (st) => ps.filter((p) => p.status === st).length;
  const avg = Math.round(ps.reduce((a, p) => a + progressOf(p), 0) / ps.length);
  const pending = ps.reduce((a, p) => a + p.tasks.filter((t) => tstate(t) !== 'done').length, 0);
  const branches = ps.reduce((a, p) => a + p.branches.filter((b) => b.status === 'activa').length, 0);
  const creds = ps.reduce((a, p) => a + p.credentials.length, 0);
  const tile = (k, v, extra = '') => `<div class="tile"><div class="k">${k}</div><div class="v">${v}</div>${extra}</div>`;
  const byStatus = ORDER.map((st) => [st, n(st)]).filter((x) => x[1]).sort((a, b) => b[1] - a[1]);
  const sorted = [...ps].sort((a, b) => progressOf(a) - progressOf(b));
  const alerts = attention();
  const recent = [...ps].sort((a, b) => new Date(b.updatedAt || b.createdAt) - new Date(a.updatedAt || a.createdAt)).slice(0, 5);

  return `<div class="pagehead"><div><h1>Resumen</h1><div class="sub mute">${ps.length} proyecto${ps.length === 1 ? '' : 's'} · ${creds} acceso${creds === 1 ? '' : 's'} guardado${creds === 1 ? '' : 's'}</div></div></div>
  <div class="tiles">
    ${tile(ico('trend') + 'Avance promedio', `${avg}<small>%</small>`, `<div class="bar" aria-hidden="true"><i style="width:${avg}%"></i></div>`)}
    ${tile(ico('code') + 'En desarrollo', n('desarrollo'))}${tile(ico('rocket') + 'En producción', n('produccion'))}
    ${tile(ico('tasks') + 'Tareas pendientes', pending)}${tile(ico('branch') + 'Ramas activas', branches)}
  </div>
  <div class="cols">
    <div class="card"><h3>${ico('trend')}Avance por proyecto <span class="mute lite">menor avance primero</span></h3>
      ${sorted.map((p) => `<a class="meter" href="#p/${esc(p.id)}" data-nav title="${esc(p.name)}: ${progressOf(p)}%"><span class="nm">${dot(p.status)}<span>${esc(p.name)}</span></span>
        <div class="bar" aria-hidden="true"><i style="width:${progressOf(p)}%"></i></div><span class="pc">${progressOf(p)}%</span></a>`).join('')}</div>
    <div class="card"><h3>${ico('pie')}Por estado</h3>
      ${byStatus.map(([st, c]) => `<div class="meter static" title="${esc(LABEL[st])}: ${c}">
        <span class="nm">${badge(st)}</span><div class="bar neutral" aria-hidden="true"><i style="width:${Math.round(100 * c / ps.length)}%"></i></div><span class="pc">${c}</span></div>`).join('')}</div>
  </div>
  <div class="cols">
    <div class="card"><h3>${ico('alert')}Requiere atención ${alerts.length ? `<span class="badge plain">${alerts.length} proyecto${alerts.length === 1 ? '' : 's'}</span>` : ''}</h3>
      ${alerts.length ? alerts.slice(0, 6).map(([p, ts]) => `<a class="alert" href="#p/${esc(p.id)}" data-nav><span class="ic" aria-hidden="true">${ico('alert')}</span><div><b>${esc(p.name)}</b><div class="mute">${ts.map(esc).join(' · ')}</div></div></a>`).join('')
        + (alerts.length > 6 ? `<div class="mute more">y ${alerts.length - 6} proyecto(s) más…</div>` : '') : `<div class="ok">${ico('check')} Todo en orden</div>`}</div>
    <div class="card"><h3>${ico('clock')}Actividad reciente</h3>
      ${recent.map((p) => `<a class="act" href="#p/${esc(p.id)}" data-nav><span class="nm">${esc(p.name)}</span><span class="mute when">${ago(p.updatedAt || p.createdAt)}</span></a>`).join('')}</div>
  </div>`;
}

// ---------- Detalle ----------
export function taskRow(t, canMove) {
  const st = tstate(t), tx = esc(t.text), i = esc(t.id);
  const grip = canMove ? `<button type="button" class="sm grip" draggable="true" data-a="tgrip" data-i="${i}" aria-label="Reordenar tarea: ${tx}. Arrastra o usa las flechas arriba y abajo" title="Arrastra para reordenar">${ico('grip')}</button>` : '';
  return `<div class="task ${st}" data-t="${i}">${grip}<select class="tstate" data-a="ts" data-i="${i}" aria-label="Estado de la tarea: ${tx}">${['todo', 'doing', 'done'].map((o) => `<option value="${o}" ${o === st ? 'selected' : ''}>${LABEL[o]}</option>`).join('')}</select>
    <span>${tx}</span><button type="button" class="sm" data-a="et" data-i="${i}" aria-label="Editar tarea: ${tx}" title="Editar tarea">${ico('edit')}</button><button type="button" class="sm danger" data-a="dt" data-i="${i}" aria-label="Quitar tarea: ${tx}" title="Quitar tarea">${ico('x')}</button></div>`;
}
export function tasksHtml(p) {
  const all = p.tasks || [], q = norm(state.tq.trim());
  const ts = q ? all.filter((t) => norm(t.text).includes(q)) : all, canMove = !q;
  if (all.length && !ts.length) return '<div class="empty" role="status">Ninguna tarea coincide con la búsqueda.</div>';
  if (!ts.length) return `<div class="empty">Sin tareas: el avance usa el % manual.<div class="emptyact"><button type="button" class="sm" data-a="addtask">${ico('plus')}Agregar la primera tarea</button></div></div>`;
  const grp = (st) => ts.filter((t) => tstate(t) === st);
  return ['doing', 'todo', 'done'].map((st) => {
    const g = grp(st); if (!g.length) return '';
    if (st !== 'done') return `<div class="tgroup">${LABEL[st]}<span class="n">${g.length}</span></div><div class="tlist">${g.map((t) => taskRow(t, canMove)).join('')}</div>`;
    const open = !state.doneCollapsed;
    return `<button type="button" class="tgroup tgbtn" data-a="toggleDone" aria-expanded="${open}">${ico('chev', open ? '' : 'rot')}${LABEL.done}<span class="n">${g.length}</span></button>${open ? `<div class="tlist">${g.map((t) => taskRow(t, canMove)).join('')}</div>` : ''}`;
  }).join('');
}

export function detail(p) {
  const link = (u) => (safeUrl(u) ? `<a href="${esc(u)}" target="_blank" rel="noopener noreferrer">${esc(u)} ${ico('link')}</a>` : '<span class="mute">—</span>');
  const pr = progressOf(p);
  return `
  <div class="pagehead"><div><a href="#" data-nav class="mute back">${ico('arrowLeft')} Resumen</a><h1>${esc(p.name)}</h1>
    <div class="sub">${badge(p.status)}<span class="mute">Actualizado ${ago(p.updatedAt || p.createdAt)}</span></div></div>
    <div class="row heads"><button type="button" data-a="editp">${ico('edit')}Editar</button><button type="button" class="sm ghost danger" data-a="delp">${ico('trash')}Eliminar proyecto</button></div></div>
  <div class="card"><div>${esc(p.description) || '<span class="mute">Sin descripción</span>'}</div>
    <div class="grid2 links">
      <div><label>Producción</label>${link(p.prodUrl)}</div><div><label>Staging / pruebas</label>${link(p.stagingUrl)}</div>
      <div><label>Repositorio</label>${link(p.repoUrl)}</div></div></div>

  <div class="card"><h3><span class="row ttl">${ico('tasks')}Avance — ${pr}%</span><button type="button" class="sm" data-a="addtask">${ico('plus')}Tarea</button></h3>
    <div class="bar big" role="progressbar" aria-label="Avance del proyecto" aria-valuenow="${pr}" aria-valuemin="0" aria-valuemax="100"><i style="width:${pr}%"></i></div>
    ${(p.tasks || []).length >= 6 || state.tq ? `<input type="search" id="tq" class="search" placeholder="Buscar en las tareas…" aria-label="Buscar en las tareas" autocomplete="off" value="${esc(state.tq)}">` : ''}
    <div id="tasks-list">${tasksHtml(p)}</div></div>

  <div class="card" id="pf-drop"><h3><span class="row ttl">${ico('note')}Documentos</span><span class="row"><input type="file" multiple hidden id="pf-input" aria-label="Elegir archivos para subir"><button type="button" class="sm" data-a="pfup">${ico('plus')}Subir archivos</button></span></h3>
    <div id="pf-prog" aria-live="polite"></div>
    ${(p.files || []).length ? (p.files || []).map((f) => `<div class="fitem"><span class="fn">${ico('note')}<a href="api/projects/${esc(p.id)}/files/${esc(f.id)}" download>${esc(f.name)}</a></span>
      <span class="mute fs">${fmtSize(f.size)} · ${ago(f.createdAt)}</span><button type="button" class="sm danger" data-a="pfdel" data-i="${esc(f.id)}" aria-label="Quitar archivo: ${esc(f.name)}" title="Quitar archivo">${ico('trash')}</button></div>`).join('')
      : `<div class="empty">Sin documentos. Sube archivos de documentación del proyecto (máx. 10 MB cada uno; PDF, texto, Office, imágenes, ZIP). También puedes arrastrarlos aquí.</div>`}</div>

  <div class="card"><h3><span class="row ttl">${ico('branch')}Ramas de GitHub</span><span class="row"><button type="button" class="sm" data-a="sync">${ico('refresh')}Sincronizar</button><button type="button" class="sm" data-a="addbr">${ico('plus')}Rama</button></span></h3>
    ${(p.branches || []).map((b) => `<div class="rowitem">
      <div class="ri-main"><b class="mono">${esc(b.name)}</b><div class="mute">${esc(b.note)}</div></div>
      <span class="badge ${BR_CLS[b.status] || 'plain'}">${esc(b.status)}</span>
      <span class="row acts"><button type="button" class="sm" data-a="eb" data-i="${esc(b.id)}" aria-label="Editar rama ${esc(b.name)}" title="Editar rama">${ico('edit')}<span class="lbl">Editar</span></button><button type="button" class="sm danger" data-a="db" data-i="${esc(b.id)}" aria-label="Quitar rama ${esc(b.name)}" title="Quitar rama">${ico('x')}</button></span></div>`).join('')
      || '<div class="empty">Sin ramas. Usa “Sincronizar” (requiere URL de GitHub) o agrégalas a mano.</div>'}</div>

  <div class="card"><h3><span class="row ttl">${ico('key')}Accesos y credenciales</span><button type="button" class="sm" data-a="addc">${ico('plus')}Acceso</button></h3>
    ${(p.credentials || []).map((c) => {
      const shown = state.revealed[c.id], i = esc(c.id), lb = esc(c.label);
      return `<div class="cred"><span class="typeic" title="${esc(LABEL[c.type] || c.type)}">${ico(CRED_ICON[c.type] || 'key')}</span>
      <div class="cr-main"><b>${lb}</b><div class="mono">${linkify(c.host)}${c.port ? ':' + esc(c.port) : ''}</div>
        <div class="mono mute">${c.username ? 'usuario: ' + linkify(c.username) : ''}</div>
        ${c.hasPassword ? `<div class="mono">clave: ${shown !== undefined ? esc(shown) : '••••••••'}</div>${credMeta(c)}` : ''}
        ${c.notes ? `<div class="mute">${linkify(c.notes)}</div>` : ''}</div>
      <span class="row acts">${c.hasPassword ? `<button type="button" class="sm" data-a="rot" data-i="${i}" aria-label="Marcar como rotada la contraseña de ${lb}" title="Marcar como rotada (ya la cambiaste en el sistema de destino)">${ico('refresh')}<span class="lbl">Rotada</span></button><button type="button" class="sm" data-a="rv" data-i="${i}" aria-label="${shown !== undefined ? 'Ocultar' : 'Ver'} contraseña de ${lb}" title="${shown !== undefined ? 'Ocultar' : 'Ver'} contraseña">${shown !== undefined ? ico('eyeOff') : ico('eye')}<span class="lbl">${shown !== undefined ? 'Ocultar' : 'Ver'}</span></button><button type="button" class="sm" data-a="cp" data-i="${i}" aria-label="Copiar contraseña de ${lb}" title="Copiar contraseña">${ico('copy')}<span class="lbl">Copiar</span></button>` : ''}
        <button type="button" class="sm" data-a="ec" data-i="${i}" aria-label="Editar acceso ${lb}" title="Editar acceso">${ico('edit')}<span class="lbl">Editar</span></button><button type="button" class="sm danger" data-a="dc" data-i="${i}" aria-label="Quitar acceso ${lb}" title="Quitar acceso">${ico('x')}</button></span></div>`;
    }).join('') || '<div class="empty">Sin accesos guardados.</div>'}</div>

  <div class="card"><h3><span class="row ttl">${ico('clock')}Actividad</span><button type="button" class="sm" data-a="act">${ico('refresh')}${state.act && state.act.pid === p.id ? 'Actualizar' : 'Ver actividad'}</button></h3>
    ${activityHtml(p)}</div>

  <div class="card"><h3>${ico('note')}Notas</h3><div class="notes">${esc(p.notes) || '<span class="mute">—</span>'}</div></div>`;
}
