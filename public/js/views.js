import { CRED_ICON, brand, ico } from './icons.js';
import { boot, refresh } from './nav.js';
import { api, fmtSize } from './net.js';
import { $app, current, norm, progressOf, state, tops, tstate } from './state.js';
import { md } from './markdown.js';
import { focusKey, refocus, withBusy } from './ui.js';
import { BR_CLS, LABEL, esc, linkify, safeUrl, today } from './util.js';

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
    let ok = false, mfa = null;
    await withBusy(btn, 'Ingresando…', async () => {
      try { const r = await api('POST', 'login', { username: f.u.value, password: f.p.value }); if (r.mfa) { mfa = r.ticket; } else ok = true; }
      catch (x) { err.textContent = x.message; f.p.focus(); }
    });
    if (mfa) return renderMfa(mfa);
    if (ok) await boot();
  };
}

// Segundo paso del login: código de la app de autenticación o de recuperación
export function renderMfa(ticket) {
  state.loaded = false;
  $app.innerHTML = `<form class="login" id="mf">${brand}<h1>Verificación en dos pasos</h1><div class="mute">Escribe el código de 6 dígitos de tu app de autenticación o uno de tus códigos de recuperación.</div>
    <label for="mc">Código</label><input id="mc" name="c" autocomplete="one-time-code" autocapitalize="characters" spellcheck="false" required autofocus>
    <div class="err" id="err" role="alert"></div><button type="submit" class="primary full" id="msub">Verificar</button>
    <button type="button" class="ghost full" id="mback">Volver</button></form>`;
  document.getElementById('mback').onclick = () => renderLogin();
  document.getElementById('mc').focus(); // el atributo autofocus no actúa en contenido insertado con innerHTML
  document.getElementById('mf').onsubmit = async (e) => {
    e.preventDefault();
    const err = document.getElementById('err'); err.textContent = '';
    let ok = false;
    await withBusy(document.getElementById('msub'), 'Verificando…', async () => {
      try { await api('POST', 'login/totp', { ticket, code: e.target.c.value }); ok = true; }
      catch (x) { if (x.expired) return renderLogin(); err.textContent = x.message; e.target.c.select(); }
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

// Días que faltan para una fecha YYYY-MM-DD (negativo = ya venció), contando desde hoy en la zona del usuario
export const daysLeft = (due) => Math.round((Date.parse(due + 'T00:00:00Z') - Date.parse(today() + 'T00:00:00Z')) / 86400000);
export function remindersHtml(p) {
  const list = [...(p.reminders || [])].sort((a, b) => a.dueDate.localeCompare(b.dueDate));
  if (!list.length) return '<div class="empty">Sin vencimientos. Agrega dominio, SSL, hosting o licencias para que el resumen te avise a tiempo.</div>';
  return list.map((r) => {
    const left = daysLeft(r.dueDate), soon = left <= r.notifyDays;
    const when = left < 0 ? `venció hace ${-left} día${left === -1 ? '' : 's'}` : left === 0 ? 'vence hoy' : `vence en ${left} día${left === 1 ? '' : 's'}`;
    const i = esc(r.id), lb = esc(r.label);
    return `<div class="rowitem"><div class="ri-main"><b>${lb}</b> <span class="badge plain">${esc(LABEL[r.kind] || r.kind)}</span>
      <div class="mute">${esc(r.dueDate.split('-').reverse().join('/'))} · <span class="${left < 0 ? 'bad' : soon ? 'warn' : ''}">${when}</span>${r.notes ? ' · ' + linkify(r.notes) : ''}</div></div>
      <span class="row acts"><button type="button" class="sm" data-a="renrem" data-i="${i}" aria-label="Renovar un año: ${lb}" title="Mover el vencimiento un año">${ico('refresh')}<span class="lbl">+1 año</span></button><button type="button" class="sm" data-a="erem" data-i="${i}" aria-label="Editar vencimiento ${lb}" title="Editar vencimiento">${ico('edit')}</button><button type="button" class="sm danger" data-a="drem" data-i="${i}" aria-label="Quitar vencimiento ${lb}" title="Quitar vencimiento">${ico('x')}</button></span></div>`;
  }).join('');
}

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

// Filtros del listado lateral (panel plegable): estado siempre; cliente y etiqueta solo si hay alguno cargado
export const filterCount = () => [state.fs, state.fc, state.ft].filter(Boolean).length;
export function filtersHtml() {
  if (!state.projects.length) return '';
  const clients = [...new Set(state.projects.map((x) => x.client).filter(Boolean))].sort((a, b) => a.localeCompare(b));
  const tags = [...new Set(state.projects.flatMap((x) => x.tags || []))].sort();
  const sel = (id, label, cur, opts, fmt = (o) => o) => `<select id="${id}" class="filter" aria-label="${label}"><option value="">${label}</option>${opts.map((o) => `<option value="${esc(o)}" ${o === cur ? 'selected' : ''}>${esc(fmt(o))}</option>`).join('')}</select>`;
  const n = filterCount();
  return `<div class="filters" id="filters-panel" ${state.filtersOpen ? '' : 'hidden'}>${sel('f-status', 'Todos los estados', state.fs, ORDER, (o) => LABEL[o])}${clients.length ? sel('f-client', 'Todos los clientes', state.fc, clients) : ''}${tags.length ? sel('f-tag', 'Todas las etiquetas', state.ft, tags) : ''}<button type="button" class="linkbtn" id="f-clear" data-a="fclear" ${n ? '' : 'hidden'}>Limpiar filtros</button></div>`;
}
// Botón de ícono «Filtros»: marca con la cuenta de filtros activos
export function filterBtnHtml() {
  const n = filterCount();
  return `<button type="button" class="sm filt-btn ${n ? 'on' : ''}" id="filt-btn" data-a="filt" aria-expanded="${!!state.filtersOpen}" aria-controls="filters-panel" aria-label="Filtros${n ? ` (${n} activos)` : ''}" title="Filtros">${ico('filter')}<span class="fcount" ${n ? '' : 'hidden'}>${n || ''}</span></button>`;
}
// Actualiza solo el botón y el enlace «Limpiar» (sin re-render, para no perder el foco del select)
export function syncFilters() {
  const b = document.getElementById('filt-btn'), c = document.getElementById('f-clear'); if (!b) return;
  const n = filterCount();
  b.classList.toggle('on', !!n); b.setAttribute('aria-label', 'Filtros' + (n ? ` (${n} activos)` : ''));
  const s = b.querySelector('.fcount'); s.textContent = n || ''; s.hidden = !n; if (c) c.hidden = !n;
}
// Resultado de la última comprobación manual de una URL (el servidor la consulta; nunca el navegador)
const CHK_ERR = { timeout: 'sin respuesta (tiempo agotado)', dns: 'el nombre no resuelve', refused: 'conexión rechazada', tls: 'error de certificado TLS', blocked: 'destino no permitido (red interna o puerto no admitido)', other: 'no se pudo comprobar' };
export function checkHtml(p, target) {
  if (!(target === 'prod' ? p.prodUrl : p.stagingUrl)) return '';
  const c = (p.urlChecks || {})[target];
  const res = !c ? '' : c.errorKind ? `<span class="warn">${esc(CHK_ERR[c.errorKind] || CHK_ERR.other)}</span>` : `<span class="${c.code >= 500 ? 'bad' : c.code >= 400 ? 'warn' : 'okc'}">HTTP ${c.code}</span> · ${c.ms} ms${c.sslExpires ? ` · SSL vence ${esc(c.sslExpires.split('-').reverse().join('/'))}` : ''}`;
  return `<div class="chk"><button type="button" class="sm" data-a="chk" data-t="${target}" aria-label="Comprobar la URL de ${target === 'prod' ? 'producción' : 'staging'}">${ico('refresh')}Comprobar</button>${c ? `<span class="mute chkres">${res} · ${ago(c.checkedAt)}</span>` : ''}</div>`;
}

// Estado del repo en GitHub (se consulta bajo demanda: el cupo sin token es de 60 consultas por hora)
const CI = { success: ['Pasa', 'br-activa'], failure: ['Falla', 'br-abandonada'], pending: ['En curso', 'br-revision'], none: ['Sin CI', 'plain'] };
export function githubHtml(p) {
  const g = state.gh && state.gh.pid === p.id ? state.gh.info : null;
  if (!g) return '<div class="empty">Pulsa «Ver estado» para consultar los PR abiertos, el último commit y el CI en GitHub.</div>';
  const ci = CI[g.ci] || CI.none;
  return `<div class="rowitem"><div class="ri-main"><b class="mono">${esc(g.defaultBranch)}</b> <span class="badge ${ci[1]}">CI: ${ci[0]}</span>
      <div class="mute">${g.commit.sha ? `<a href="${esc(safeUrl(g.commit.url))}" target="_blank" rel="noopener noreferrer" class="mono">${esc(g.commit.sha)}</a> ${esc(g.commit.message)} · ${esc(g.commit.author)}${g.commit.date ? ' · ' + ago(g.commit.date) : ''}` : 'Sin commits'}</div></div></div>
    ${g.pulls.length ? g.pulls.map((x) => `<div class="rowitem"><div class="ri-main"><a href="${esc(safeUrl(x.url))}" target="_blank" rel="noopener noreferrer">#${x.number} ${esc(x.title)}</a>${x.draft ? ' <span class="badge plain">borrador</span>' : ''}
      <div class="mute">${esc(x.author)} · <span class="mono">${esc(x.branch)}</span> · ${x.updatedAt ? ago(x.updatedAt) : ''}</div></div></div>`).join('') : '<div class="empty">Sin pull requests abiertos.</div>'}`;
}

export function plistItems() {
  const all = sortedProjects();
  if (!all.length) return '<div class="empty pad">Aún no hay proyectos</div>';
  const q = norm(state.q.trim());
  const taskHit = (x) => (q ? (x.tasks || []).find((t) => norm(t.text).includes(q)) : null);
  const meta = (x) => norm([x.client || '', ...(x.tags || [])].join(' '));
  const base = all.filter((x) => (!state.fs || x.status === state.fs) && (!state.fc || x.client === state.fc) && (!state.ft || (x.tags || []).includes(state.ft)));
  const list = q ? base.filter((x) => norm(x.name).includes(q) || meta(x).includes(q) || taskHit(x)) : base;
  if (!list.length) return '<div class="empty pad" role="status">Sin resultados</div>';
  return list.map((x) => `<a class="item ${x.id === state.sel ? 'active' : ''}" href="#p/${esc(x.id)}" data-nav ${x.id === state.sel ? 'aria-current="page"' : ''}>
      <div class="l1">${dot(x.status)}<span class="nm">${esc(x.name)}</span><span class="pc">${progressOf(x)}%</span></div>
      ${x.id === state.sel ? `<div class="bar" aria-hidden="true"><i style="width:${progressOf(x)}%"></i></div>` : ''}${q && !norm(x.name).includes(q) && !meta(x).includes(q) ? `<div class="hit mute">Tarea: ${esc(taskHit(x).text)}</div>` : ''}</a>`).join('');
}

export const displayName = () => { const pr = state.profile || {}; return [pr.firstName, pr.lastName].filter(Boolean).join(' ') || state.user; };
export function render() {
  const p = current();
  const key = focusKey(document.activeElement) || state.fk; state.fk = null;
  $app.innerHTML = `<div class="layout ${p ? 'has-sel' : ''} ${state.menu ? 'menu-open' : ''}"><aside class="side">
    ${brand}
    <div class="plist" id="plist">
      <nav class="pnav" aria-label="Principal">
        <a class="item ${!p && !state.today && !state.account ? 'active' : ''}" href="#" data-nav ${!p && !state.today && !state.account ? 'aria-current="page"' : ''}><div class="l1"><span class="nm home">${ico('grid')}Resumen</span></div></a>
        <a class="item ${state.today ? 'active' : ''}" href="#hoy" data-nav ${state.today ? 'aria-current="page"' : ''}><div class="l1"><span class="nm home">${ico('clock')}Hoy</span>${dueTasks().length ? `<span class="pc">${dueTasks().length}</span>` : ''}</div></a>
      </nav>
      <div class="navlabel"><span>Proyectos (${state.projects.length})</span><button type="button" class="primary sm" data-a="newp" aria-label="Nuevo proyecto" title="Nuevo proyecto">${ico('plus')}</button></div>
      ${state.projects.length ? `<div class="searchrow"><input type="search" id="q" class="search" placeholder="Buscar proyecto…" aria-label="Buscar proyecto" autocomplete="off" value="${esc(state.q)}">${filterBtnHtml()}</div>` : ''}
      ${filtersHtml()}
      <div id="plist-items">${plistItems()}</div>
    </div>
    <div class="sidefoot">
      ${p ? `<button type="button" class="sm only-m" data-a="menu" aria-expanded="${state.menu}" aria-controls="plist">${ico('folder')}Proyectos</button>` : ''}
      <div class="acct"><button type="button" class="who ${state.account ? 'active' : ''}" id="acct-btn" data-a="acct" aria-haspopup="menu" aria-expanded="${!!state.acctOpen}" aria-controls="acct-menu" aria-label="Cuenta de ${esc(displayName())}"><span class="avatar" aria-hidden="true">${esc([...String(displayName() || '?')][0].toUpperCase())}</span><span class="wname">${esc(displayName())}</span>${ico('chev', 'wchev')}</button>
        <div class="acct-menu" id="acct-menu" role="menu" aria-label="Cuenta" ${state.acctOpen ? '' : 'hidden'}>
          <a role="menuitem" class="mi ${state.account ? 'active' : ''}" href="#perfil" data-nav ${state.account ? 'aria-current="page"' : ''}>${ico('shield')}Mi perfil</a>
          <button type="button" role="menuitem" class="mi" data-a="logout">${ico('logout')}Salir</button>
        </div></div>
    </div>
  </aside><main class="main">${p ? detail(p) : state.account ? profileView() : state.today ? todayView() : dashboard()}</main></div>`;
  refocus(key);
}

// ---------- Mi perfil ----------
export function profileView() {
  const pr = state.profile || {};
  const row = (k, v) => `<div class="prow"><span class="mute">${k}</span><span>${v ? esc(v) : '<span class="mute">Sin definir</span>'}</span></div>`;
  return `<div class="pagehead"><div><h1>Mi perfil</h1><div class="sub mute">Tus datos y la seguridad de tu cuenta</div></div></div>
  <div class="card"><h3>${ico('edit')}Datos personales</h3>
    ${row('Usuario', state.user)}${row('Nombre', pr.firstName)}${row('Apellido', pr.lastName)}${row('Correo', pr.email)}
    <div class="row heads"><button type="button" data-a="profile">${ico('edit')}Editar</button></div></div>
  <div class="card"><h3>${ico('shield')}Seguridad</h3>
    <div class="prow"><span class="mute">Contraseña</span><button type="button" class="sm" data-a="chpw">${ico('key')}Cambiar contraseña</button></div>
    <div class="prow"><span class="mute">Verificación en dos pasos</span><button type="button" class="sm" data-a="sec">${ico('shield')}${state.totp ? 'Activa · Desactivar' : 'Activar'}</button></div></div>`;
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

// Avisos calculados por el servidor (respaldo atrasado, accesos sin rotar…)
export function alertsCard() {
  const list = (state.alerts || []).filter((a) => a.kind !== 'backup'); // el respaldo está oculto por ahora
  if (!list.length) return '';
  const item = (a) => {
    const inner = `<span class="ic" aria-hidden="true">${ico('alert')}</span><div><b>${esc(a.text)}</b></div>`;
    return a.pid ? `<a class="alert" href="#p/${esc(a.pid)}" data-nav>${inner}</a>` : `<button type="button" class="alert as-btn" data-a="backup">${inner}</button>`;
  };
  return `<div class="card"><h3>${ico('alert')}Avisos <span class="badge plain">${list.length}</span></h3>${list.map(item).join('')}</div>`;
}

export function dashboard() {
  const ps = state.projects;
  if (!ps.length) return `<div class="card hero"><h2>Bienvenido</h2><p class="mute">Aún no tienes proyectos. Crea el primero para guardar sus accesos, ramas y avance.</p><button type="button" class="primary" data-a="newp">${ico('plus')}Nuevo proyecto</button></div>`;
  const n = (st) => ps.filter((p) => p.status === st).length;
  const avg = Math.round(ps.reduce((a, p) => a + progressOf(p), 0) / ps.length);
  const pending = ps.reduce((a, p) => a + tops(p).filter((t) => tstate(t) !== 'done').length, 0);
  const branches = ps.reduce((a, p) => a + p.branches.filter((b) => b.status === 'activa').length, 0);
  const creds = ps.reduce((a, p) => a + p.credentials.length, 0);
  const tile = (k, v, extra = '') => `<div class="tile"><div class="k">${k}</div><div class="v">${v}</div>${extra}</div>`;
  const byStatus = ORDER.map((st) => [st, n(st)]).filter((x) => x[1]).sort((a, b) => b[1] - a[1]);
  const sorted = [...ps].sort((a, b) => progressOf(a) - progressOf(b));
  const alerts = attention();
  const recent = [...ps].sort((a, b) => new Date(b.updatedAt || b.createdAt) - new Date(a.updatedAt || a.createdAt)).slice(0, 5);

  return `<div class="pagehead"><div><h1>Resumen</h1><div class="sub mute">${ps.length} proyecto${ps.length === 1 ? '' : 's'} · ${creds} acceso${creds === 1 ? '' : 's'} guardado${creds === 1 ? '' : 's'}</div></div></div>
  ${alertsCard()}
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

// ---------- Hoy: tareas abiertas con fecha límite vencida o de hoy, de todos los proyectos ----------
export function dueTasks() {
  const t = today(), out = [];
  for (const p of state.projects) for (const k of p.tasks || []) if (k.dueDate && k.dueDate <= t && tstate(k) !== 'done') out.push({ p, k });
  return out.sort((a, b) => a.k.dueDate.localeCompare(b.k.dueDate) || (b.k.priority || 0) - (a.k.priority || 0));
}
export function todayView() {
  const list = dueTasks(), t = today();
  const row = ({ p, k }) => {
    const sub = k.parentId ? (p.tasks.find((x) => x.id === k.parentId) || {}).text : '';
    return `<a class="alert" href="#p/${esc(p.id)}" data-nav><span class="ic" aria-hidden="true">${ico(k.dueDate < t ? 'alert' : 'clock')}</span>
      <div><b>${esc(k.text)}</b>${taskMeta(k)}<div class="mute">${esc(p.name)}${sub ? ' · subtarea de «' + esc(sub) + '»' : ''} · ${LABEL[tstate(k)]}</div></div></a>`;
  };
  const late = list.filter((x) => x.k.dueDate < t), now = list.filter((x) => x.k.dueDate === t);
  return `<div class="pagehead"><div><h1>Hoy</h1><div class="sub mute">Tareas abiertas con fecha límite vencida o de hoy</div></div></div>
  ${list.length ? `${late.length ? `<div class="card"><h3>${ico('alert')}Vencidas <span class="badge plain">${late.length}</span></h3>${late.map(row).join('')}</div>` : ''}
  ${now.length ? `<div class="card"><h3>${ico('clock')}Para hoy <span class="badge plain">${now.length}</span></h3>${now.map(row).join('')}</div>` : ''}`
    : `<div class="card"><div class="ok">${ico('check')} Nada vence hoy. Ponle fecha límite a una tarea para verla aquí.</div></div>`}`;
}

// ---------- Detalle ----------
// Fecha límite y prioridad de una tarea (la fecha se marca si ya pasó y la tarea sigue abierta)
const taskMeta = (t) => {
  const bits = [];
  if (t.priority >= 2) bits.push(`<span class="prio p${t.priority}">${esc(LABEL[String(t.priority)])}</span>`);
  if (t.dueDate) { const late = tstate(t) !== 'done' && daysLeft(t.dueDate) < 0; bits.push(`<span class="due${late ? ' late' : ''}">${ico('clock')}${esc(t.dueDate.split('-').reverse().join('/'))}</span>`); }
  return bits.length ? `<span class="tmeta">${bits.join('')}</span>` : '';
};
export function taskRow(t, canMove, subs = [], isSub = false) {
  isSub = isSub || !!t.parentId;
  const st = tstate(t), tx = esc(t.text), i = esc(t.id);
  const grip = canMove ? `<button type="button" class="sm grip" draggable="true" data-a="tgrip" data-i="${i}" aria-label="Reordenar tarea: ${tx}. Arrastra o usa las flechas arriba y abajo" title="Arrastra para reordenar">${ico('grip')}</button>` : '';
  const addSub = !isSub ? `<button type="button" class="sm" data-a="addsub" data-i="${i}" aria-label="Agregar subtarea a: ${tx}" title="Agregar subtarea">${ico('plus')}</button>` : '';
  return `<div class="task ${st}${isSub ? ' sub' : ''}" data-t="${i}">${grip}<select class="tstate" data-a="ts" data-i="${i}" aria-label="Estado de la tarea: ${tx}">${['todo', 'doing', 'done'].map((o) => `<option value="${o}" ${o === st ? 'selected' : ''}>${LABEL[o]}</option>`).join('')}</select>
    <span class="tx">${tx}${taskMeta(t)}</span>${addSub}<button type="button" class="sm" data-a="et" data-i="${i}" aria-label="Editar tarea: ${tx}" title="Editar tarea">${ico('edit')}</button><button type="button" class="sm danger" data-a="dt" data-i="${i}" aria-label="Quitar tarea: ${tx}" title="Quitar tarea">${ico('x')}</button></div>`;
}
export function tasksHtml(p) {
  const all = p.tasks || [], q = norm(state.tq.trim());
  // Sin filtro: tareas principales agrupadas por estado con sus subtareas debajo; con filtro: coincidencias en lista plana
  const ts = q ? all.filter((t) => norm(t.text).includes(q)) : tops(p), canMove = !q;
  const subsOf = (t) => (q ? [] : all.filter((s) => s.parentId === t.id));
  const row = (t) => { const ss = subsOf(t); return taskRow(t, canMove, ss) + (ss.length ? `<div class="subs">${ss.map((s) => taskRow(s, false, [], true)).join('')}</div>` : ''); };
  if (all.length && !ts.length) return '<div class="empty" role="status">Ninguna tarea coincide con la búsqueda.</div>';
  if (!ts.length) return `<div class="empty">Sin tareas: el avance usa el % manual.<div class="emptyact"><button type="button" class="sm" data-a="addtask">${ico('plus')}Agregar la primera tarea</button></div></div>`;
  const grp = (st) => ts.filter((t) => tstate(t) === st);
  return ['doing', 'todo', 'done'].map((st) => {
    const g = grp(st); if (!g.length) return '';
    if (st !== 'done') return `<div class="tgroup">${LABEL[st]}<span class="n">${g.length}</span></div><div class="tlist">${g.map(row).join('')}</div>`;
    const open = !state.doneCollapsed;
    return `<button type="button" class="tgroup tgbtn" data-a="toggleDone" aria-expanded="${open}">${ico('chev', open ? '' : 'rot')}${LABEL.done}<span class="n">${g.length}</span></button>${open ? `<div class="tlist">${g.map(row).join('')}</div>` : ''}`;
  }).join('');
}

export function detail(p) {
  const link = (u) => (safeUrl(u) ? `<a href="${esc(u)}" target="_blank" rel="noopener noreferrer">${esc(u)} ${ico('link')}</a>` : '<span class="mute">—</span>');
  const pr = progressOf(p);
  return `
  <div class="pagehead"><div><a href="#" data-nav class="mute back">${ico('arrowLeft')} Resumen</a><h1>${esc(p.name)}</h1>
    <div class="sub">${badge(p.status)}${p.client ? `<span class="mute">Cliente: ${esc(p.client)}</span>` : ''}${(p.tags || []).map((t) => `<span class="badge plain">${esc(t)}</span>`).join('')}<span class="mute">Actualizado ${ago(p.updatedAt || p.createdAt)}</span></div></div>
    <div class="row heads"><button type="button" data-a="editp">${ico('edit')}Editar</button><button type="button" class="sm ghost danger" data-a="delp">${ico('trash')}Eliminar proyecto</button></div></div>
  <div class="card"><div>${esc(p.description) || '<span class="mute">Sin descripción</span>'}</div>
    <div class="grid2 links">
      <div><label>Producción</label>${link(p.prodUrl)}${checkHtml(p, 'prod')}</div><div><label>Staging / pruebas</label>${link(p.stagingUrl)}${checkHtml(p, 'staging')}</div>
      <div><label>Repositorio</label>${link(p.repoUrl)}</div></div></div>

  <div class="card"><h3><span class="row ttl">${ico('tasks')}Avance — ${pr}%</span><button type="button" class="sm" data-a="addtask">${ico('plus')}Tarea</button></h3>
    <div class="bar big" role="progressbar" aria-label="Avance del proyecto" aria-valuenow="${pr}" aria-valuemin="0" aria-valuemax="100"><i style="width:${pr}%"></i></div>
    ${(p.tasks || []).length >= 6 || state.tq ? `<input type="search" id="tq" class="search" placeholder="Buscar en las tareas…" aria-label="Buscar en las tareas" autocomplete="off" value="${esc(state.tq)}">` : ''}
    <div id="tasks-list">${tasksHtml(p)}</div></div>

  <div class="card"><h3><span class="row ttl">${ico('clock')}Vencimientos</span><button type="button" class="sm" data-a="addrem">${ico('plus')}Vencimiento</button></h3>
    ${remindersHtml(p)}</div>

  <div class="card" id="pf-drop"><h3><span class="row ttl">${ico('note')}Documentos</span><span class="row"><input type="file" multiple hidden id="pf-input" aria-label="Elegir archivos para subir"><button type="button" class="sm" data-a="pfup">${ico('plus')}Subir archivos</button></span></h3>
    <div id="pf-prog" aria-live="polite"></div>
    ${(p.files || []).length ? (p.files || []).map((f) => `<div class="fitem"><span class="fn">${ico('note')}<a href="api/projects/${esc(p.id)}/files/${esc(f.id)}" download>${esc(f.name)}</a></span>
      <span class="mute fs">${fmtSize(f.size)} · ${ago(f.createdAt)}</span><button type="button" class="sm danger" data-a="pfdel" data-i="${esc(f.id)}" aria-label="Quitar archivo: ${esc(f.name)}" title="Quitar archivo">${ico('trash')}</button></div>`).join('')
      : `<div class="empty">Sin documentos. Sube archivos de documentación del proyecto (máx. 10 MB cada uno; PDF, texto, Office, imágenes, ZIP). También puedes arrastrarlos aquí.</div>`}</div>

  ${p.repoUrl ? `<div class="card"><h3><span class="row ttl">${ico('code')}Repositorio</span><button type="button" class="sm" data-a="ghinfo">${ico('refresh')}${state.gh && state.gh.pid === p.id ? 'Actualizar' : 'Ver estado'}</button></h3>${githubHtml(p)}</div>` : ''}

  <div class="card"><h3><span class="row ttl">${ico('branch')}Ramas de GitHub</span><span class="row"><button type="button" class="sm" data-a="sync">${ico('refresh')}Sincronizar</button><button type="button" class="sm" data-a="addbr">${ico('plus')}Rama</button></span></h3>
    ${(p.branches || []).map((b) => `<div class="rowitem">
      <div class="ri-main"><b class="mono">${esc(b.name)}</b><div class="mute">${esc(b.note)}</div></div>
      <span class="badge ${BR_CLS[b.status] || 'plain'}">${esc(b.status)}</span>
      <span class="row acts"><button type="button" class="sm" data-a="eb" data-i="${esc(b.id)}" aria-label="Editar rama ${esc(b.name)}" title="Editar rama">${ico('edit')}<span class="lbl">Editar</span></button><button type="button" class="sm danger" data-a="db" data-i="${esc(b.id)}" aria-label="Quitar rama ${esc(b.name)}" title="Quitar rama">${ico('x')}</button></span></div>`).join('')
      || '<div class="empty">Sin ramas. Usa “Sincronizar” (requiere URL de GitHub) o agrégalas a mano.</div>'}</div>

  <div class="card"><h3><span class="row ttl">${ico('key')}Accesos y credenciales</span><span class="row"><button type="button" class="sm" data-a="impcsv">${ico('download')}Importar CSV</button><button type="button" class="sm" data-a="addc">${ico('plus')}Acceso</button></span></h3>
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

  <div class="card"><h3>${ico('note')}Notas</h3><div class="notes md">${p.notes ? md(p.notes) : '<span class="mute">—</span>'}</div></div>`;
}
