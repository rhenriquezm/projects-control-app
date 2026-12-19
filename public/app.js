(function () {
  'use strict';
  const $app = document.getElementById('app');
  const state = { user: null, projects: [], sel: null, meta: { statuses: [], credTypes: [] }, revealed: {} };

  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const safeUrl = (u) => (/^https?:\/\//i.test(u || '') ? u : '');
  const LABEL = { todo: 'To do', doing: 'Doing', done: 'Done', idea: 'Idea', desarrollo: 'En desarrollo', pausado: 'Pausado', produccion: 'En producción', terminado: 'Terminado',
    servidor: 'Servidor', ssh: 'SSH', ftp: 'FTP', panel: 'Panel', base_datos: 'Base de datos', usuario: 'Usuario', api: 'API', otro: 'Otro' };

  // ---------- Íconos (trazos estilo Lucide) ----------
  const IC = {
    grid: '<rect width="7" height="9" x="3" y="3" rx="1"/><rect width="7" height="5" x="14" y="3" rx="1"/><rect width="7" height="9" x="14" y="12" rx="1"/><rect width="7" height="5" x="3" y="16" rx="1"/>',
    plus: '<path d="M5 12h14"/><path d="M12 5v14"/>',
    x: '<path d="M18 6 6 18"/><path d="m6 6 12 12"/>',
    arrowLeft: '<path d="m12 19-7-7 7-7"/><path d="M19 12H5"/>',
    server: '<rect width="20" height="8" x="2" y="2" rx="2"/><rect width="20" height="8" x="2" y="14" rx="2"/><path d="M6 6h.01"/><path d="M6 18h.01"/>',
    terminal: '<polyline points="4 17 10 11 4 5"/><line x1="12" x2="20" y1="19" y2="19"/>',
    ftp: '<path d="m17 2 4 4-4 4"/><path d="M3 11v-1a4 4 0 0 1 4-4h14"/><path d="m7 22-4-4 4-4"/><path d="M21 13v1a4 4 0 0 1-4 4H3"/>',
    database: '<ellipse cx="12" cy="5" rx="9" ry="3"/><path d="M3 5V19A9 3 0 0 0 21 19V5"/><path d="M3 12A9 3 0 0 0 21 12"/>',
    globe: '<circle cx="12" cy="12" r="10"/><path d="M12 2a14.5 14.5 0 0 0 0 20 14.5 14.5 0 0 0 0-20"/><path d="M2 12h20"/>',
    user: '<path d="M19 21v-2a4 4 0 0 0-4-4H9a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/>',
    key: '<path d="m21 2-9.6 9.6"/><circle cx="7.5" cy="15.5" r="5.5"/><path d="m21 2-3 3"/><path d="m15.5 7.5 3 3L22 7l-3-3"/>',
    plug: '<path d="M12 22v-5"/><path d="M9 8V2"/><path d="M15 8V2"/><path d="M18 8v5a4 4 0 0 1-4 4h-4a4 4 0 0 1-4-4V8Z"/>',
    branch: '<line x1="6" x2="6" y1="3" y2="15"/><circle cx="18" cy="6" r="3"/><circle cx="6" cy="18" r="3"/><path d="M18 9a9 9 0 0 1-9 9"/>',
    tasks: '<path d="m9 11 3 3L22 4"/><path d="M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11"/>',
    alert: '<path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3"/><path d="M12 9v4"/><path d="M12 17h.01"/>',
    clock: '<circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/>',
    eye: '<path d="M2 12s3-7 10-7 10 7 10 7-3 7-10 7-10-7-10-7Z"/><circle cx="12" cy="12" r="3"/>',
    eyeOff: '<path d="M9.88 9.88a3 3 0 1 0 4.24 4.24"/><path d="M10.73 5.08A10.43 10.43 0 0 1 12 5c7 0 10 7 10 7a13.16 13.16 0 0 1-1.67 2.68"/><path d="M6.61 6.61A13.526 13.526 0 0 0 2 12s3 7 10 7a9.74 9.74 0 0 0 5.39-1.61"/><line x1="2" x2="22" y1="2" y2="22"/>',
    copy: '<rect width="14" height="14" x="8" y="8" rx="2"/><path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2"/>',
    edit: '<path d="M17 3a2.85 2.83 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z"/><path d="m15 5 4 4"/>',
    trash: '<path d="M3 6h18"/><path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6"/><path d="M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2"/>',
    logout: '<path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><polyline points="16 17 21 12 16 7"/><line x1="21" x2="9" y1="12" y2="12"/>',
    link: '<path d="M15 3h6v6"/><path d="M10 14 21 3"/><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/>',
    refresh: '<path d="M3 12a9 9 0 0 1 9-9 9.75 9.75 0 0 1 6.74 2.74L21 8"/><path d="M21 3v5h-5"/><path d="M21 12a9 9 0 0 1-9 9 9.75 9.75 0 0 1-6.74-2.74L3 16"/><path d="M8 16H3v5"/>',
    trend: '<polyline points="22 7 13.5 15.5 8.5 10.5 2 17"/><polyline points="16 7 22 7 22 13"/>',
    code: '<polyline points="16 18 22 12 16 6"/><polyline points="8 6 2 12 8 18"/>',
    rocket: '<path d="M4.5 16.5c-1.5 1.26-2 5-2 5s3.74-.5 5-2c.71-.84.7-2.13-.09-2.91a2.18 2.18 0 0 0-2.91-.09z"/><path d="m12 15-3-3a22 22 0 0 1 2-3.95A12.88 12.88 0 0 1 22 2c0 2.72-.78 7.5-6 11a22.35 22.35 0 0 1-4 2z"/><path d="M9 12H4s.55-3.03 2-4c1.62-1.08 5 0 5 0"/><path d="M12 15v5s3.03-.55 4-2c1.08-1.62 0-5 0-5"/>',
    folder: '<path d="M20 20a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.9a2 2 0 0 1-1.69-.9L9.6 3.9A2 2 0 0 0 7.93 3H4a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2Z"/>',
    note: '<path d="M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7Z"/><path d="M14 2v4a2 2 0 0 0 2 2h4"/><path d="M10 9H8"/><path d="M16 13H8"/><path d="M16 17H8"/>',
    activity: '<path d="M22 12h-4l-3 9L9 3l-3 9H2"/>',
    pie: '<path d="M21.21 15.89A10 10 0 1 1 8 2.83"/><path d="M22 12A10 10 0 0 0 12 2v10z"/>',
    check: '<path d="M20 6 9 17l-5-5"/>',
  };
  const ico = (n, cls = '') => `<svg class="i ${cls}" viewBox="0 0 24 24" aria-hidden="true">${IC[n] || ''}</svg>`;
  const CRED_ICON = { servidor: 'server', ssh: 'terminal', ftp: 'ftp', panel: 'globe', base_datos: 'database', usuario: 'user', api: 'plug', otro: 'key' };
  const logo = '<svg class="logo" viewBox="0 0 64 64" aria-hidden="true"><defs><linearGradient id="lg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#7c5cff"/><stop offset="1" stop-color="#22d3ee"/></linearGradient></defs><rect width="64" height="64" rx="14" fill="url(#lg)"/><g fill="none" stroke="#fff" stroke-width="6" stroke-linecap="round" stroke-linejoin="round"><path d="M20 21 9 32l11 11M44 21l11 11-11 11M37 17 27 47"/></g></svg>';
  const brand = `<div class="brand">${logo}<span>sal<b>dev</b>/proyectos</span></div>`;

  async function api(method, url, body) {
    const res = await fetch('api/' + url, {
      method, credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'projects-app' },
      body: body ? JSON.stringify(body) : undefined,
    });
    const data = await res.json().catch(() => ({}));
    if (res.status === 401 && url !== 'login' && url !== 'password') { state.user = null; renderLogin(); throw new Error('Sesión expirada'); }
    if (!res.ok) throw new Error(data.error || 'Error ' + res.status);
    return data;
  }
  function toast(msg) {
    const t = document.createElement('div'); t.className = 'toast'; t.textContent = msg; document.body.appendChild(t);
    setTimeout(() => t.remove(), 1800);
  }
  const fail = (e) => alert(e.message);
  const current = () => state.projects.find((p) => p.id === state.sel);
  const tstate = (t) => t.status || (t.done ? 'done' : 'todo');
  const progressOf = (p) => (p.tasks && p.tasks.length ? Math.round(100 * p.tasks.filter((t) => tstate(t) === 'done').length / p.tasks.length) : p.progress || 0);

  // ---------- Login ----------
  function renderLogin() {
    $app.innerHTML = `<form class="login" id="lf">${brand}<h1>Iniciar sesión</h1><div class="mute">Acceso privado</div>
      <label>Usuario</label><input name="u" autocomplete="username" required autofocus>
      <label>Contraseña</label><input name="p" type="password" autocomplete="current-password" required>
      <div class="err" id="err"></div><button class="primary" style="width:100%;margin-top:8px">Ingresar</button></form>`;
    document.getElementById('lf').onsubmit = async (e) => {
      e.preventDefault();
      const f = e.target;
      try { await api('POST', 'login', { username: f.u.value, password: f.p.value }); await boot(); }
      catch (err) { document.getElementById('err').textContent = err.message; }
    };
  }

  // ---------- Layout ----------
  const ORDER = ['desarrollo', 'pausado', 'idea', 'produccion', 'terminado'];
  const ago = (iso) => {
    const d = Math.floor((Date.now() - new Date(iso)) / 86400000);
    return d <= 0 ? 'hoy' : d === 1 ? 'ayer' : d < 30 ? `hace ${d} días` : d < 365 ? `hace ${Math.floor(d / 30)} mes${d >= 60 ? 'es' : ''}` : 'hace más de un año';
  };
  const badge = (st) => `<span class="badge s-${st}">${LABEL[st]}</span>`;

  function render() {
    const p = current();
    const list = [...state.projects].sort((a, b) => ORDER.indexOf(a.status) - ORDER.indexOf(b.status) || a.name.localeCompare(b.name));
    $app.innerHTML = `<div class="layout"><aside class="side">
      ${brand}
      <div class="item ${!p ? 'active' : ''}" data-home><div class="l1"><span class="nm" style="display:flex;align-items:center;gap:9px">${ico("grid")}Resumen</span></div></div>
      <div class="navlabel"><span>Proyectos (${list.length})</span><button class="primary sm" id="newp">${ico("plus")}Nuevo</button></div>
      ${list.map((x) => `<div class="item ${x.id === state.sel ? 'active' : ''}" data-id="${x.id}">
        <div class="l1"><span class="dot s-${x.status}" title="${LABEL[x.status]}"></span><span class="nm">${esc(x.name)}</span><span class="pc">${progressOf(x)}%</span></div>
        <div class="bar"><i style="width:${progressOf(x)}%"></i></div></div>`).join('') || '<div class="empty" style="padding:6px 10px">Aún no hay proyectos</div>'}
      <div class="sidefoot"><span class="mute">${esc(state.user)}</span><span class="row"><button class="sm" id="chpw" aria-label="Cambiar contraseña" title="Cambiar contraseña">${ico("key")}</button><button class="sm" id="logout">${ico("logout")}Salir</button></span></div>
    </aside><main class="main">${p ? detail(p) : dashboard()}</main></div>`;
    bind(p);
  }

  // ---------- Dashboard ----------
  function attention() {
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

  function dashboard() {
    const ps = state.projects;
    if (!ps.length) return `<div class="card hero"><h2>Bienvenido</h2><p class="mute">Aún no tienes proyectos. Crea el primero para guardar sus accesos, ramas y avance.</p><button class="primary" id="np2">${ico("plus")}Nuevo proyecto</button></div>`;
    const n = (st) => ps.filter((p) => p.status === st).length;
    const avg = Math.round(ps.reduce((a, p) => a + progressOf(p), 0) / ps.length);
    const pending = ps.reduce((a, p) => a + p.tasks.filter((t) => tstate(t) !== 'done').length, 0);
    const branches = ps.reduce((a, p) => a + p.branches.filter((b) => b.status === 'activa').length, 0);
    const creds = ps.reduce((a, p) => a + p.credentials.length, 0);
    const tile = (k, v, extra = '') => `<div class="tile"><div class="k">${k}</div><div class="v">${v}</div>${extra}</div>`;
    const byStatus = ORDER.map((st) => [st, n(st)]).filter((x) => x[1]).sort((a, b) => b[1] - a[1]);
    const max = Math.max(...byStatus.map((x) => x[1]));
    const sorted = [...ps].sort((a, b) => progressOf(a) - progressOf(b));
    const alerts = attention();
    const recent = [...ps].sort((a, b) => new Date(b.updatedAt || b.createdAt) - new Date(a.updatedAt || a.createdAt)).slice(0, 5);

    return `<div class="pagehead"><div><h1>Resumen</h1><div class="sub mute">${ps.length} proyecto${ps.length === 1 ? '' : 's'} · ${creds} acceso${creds === 1 ? '' : 's'} guardado${creds === 1 ? '' : 's'}</div></div></div>
    <div class="tiles">
      ${tile(ico('trend') + 'Avance promedio', `${avg}<small>%</small>`, `<div class="bar"><i style="width:${avg}%"></i></div>`)}
      ${tile(ico('code') + 'En desarrollo', n('desarrollo'))}${tile(ico('rocket') + 'En producción', n('produccion'))}
      ${tile(ico('tasks') + 'Tareas pendientes', pending)}${tile(ico('branch') + 'Ramas activas', branches)}
    </div>
    <div class="cols">
      <div class="card"><h3>${ico("trend")}Avance por proyecto <span class="mute" style="font-weight:400">menor avance primero</span></h3>
        ${sorted.map((p) => `<div class="meter" data-id="${p.id}" title="${esc(p.name)}: ${progressOf(p)}%"><span class="nm"><span class="dot s-${p.status}"></span><span>${esc(p.name)}</span></span>
          <div class="bar"><i style="width:${progressOf(p)}%"></i></div><span class="pc">${progressOf(p)}%</span></div>`).join('')}</div>
      <div class="card"><h3>${ico("pie")}Por estado</h3>
        ${byStatus.map(([st, c]) => `<div class="meter" style="cursor:default;grid-template-columns:minmax(0,1.4fr) minmax(0,2fr) 28px" title="${LABEL[st]}: ${c}">
          <span class="nm">${badge(st)}</span><div class="bar"><i style="width:${Math.round(100 * c / max)}%"></i></div><span class="pc">${c}</span></div>`).join('')}</div>
    </div>
    <div class="cols">
      <div class="card"><h3>${ico("alert")}Requiere atención ${alerts.length ? `<span class="badge plain">${alerts.length} proyecto${alerts.length === 1 ? '' : 's'}</span>` : ''}</h3>
        ${alerts.length ? alerts.slice(0, 6).map(([p, ts]) => `<div class="alert" data-id="${p.id}"><span class="ic" aria-hidden="true">${ico("alert")}</span><div><b>${esc(p.name)}</b><div class="mute">${ts.map(esc).join(' · ')}</div></div></div>`).join('')
          + (alerts.length > 6 ? `<div class="mute" style="padding-top:8px">y ${alerts.length - 6} proyecto(s) más…</div>` : '') : '<div class="ok">${ico("check")} Todo en orden</div>'}</div>
      <div class="card"><h3>${ico("clock")}Actividad reciente</h3>
        ${recent.map((p) => `<div class="act" data-id="${p.id}"><span style="min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(p.name)}</span><span class="mute" style="white-space:nowrap">${ago(p.updatedAt || p.createdAt)}</span></div>`).join('')}</div>
    </div>`;
  }

  function detail(p) {
    const link = (u) => (safeUrl(u) ? `<a href="${esc(u)}" target="_blank" rel="noopener noreferrer">${esc(u)} ${ico('link')}</a>` : '<span class="mute">—</span>');
    const pr = progressOf(p);
    return `
    <div class="pagehead"><div><a href="#" data-home class="mute">${ico("arrowLeft")} Resumen</a><h1 style="margin-top:6px">${esc(p.name)}</h1>
      <div class="sub">${badge(p.status)}<span class="mute">Actualizado ${ago(p.updatedAt || p.createdAt)}</span></div></div>
      <div class="row"><button id="editp">${ico("edit")}Editar</button><button class="danger" id="delp">${ico("trash")}Eliminar</button></div></div>
    <div class="card"><div>${esc(p.description) || '<span class="mute">Sin descripción</span>'}</div>
      <div class="grid2 links" style="margin-top:12px">
        <div><label>Producción</label>${link(p.prodUrl)}</div><div><label>Staging / pruebas</label>${link(p.stagingUrl)}</div>
        <div><label>Repositorio</label>${link(p.repoUrl)}</div></div></div>

    <div class="card"><h3><span class="row" style="gap:8px">${ico("tasks")}Avance — ${pr}%</span><button class="sm" id="addtask">${ico("plus")}Tarea</button></h3>
      <div class="bar big"><i style="width:${pr}%"></i></div>
      ${(p.tasks || []).map((t) => `<div class="task ${tstate(t)}"><select class="tstate" data-t="${t.id}" aria-label="Estado de la tarea">${['todo', 'doing', 'done'].map((o) => `<option value="${o}" ${o === tstate(t) ? 'selected' : ''}>${LABEL[o]}</option>`).join('')}</select>
        <span style="flex:1">${esc(t.text)}</span><button class="sm" data-et="${t.id}" aria-label="Editar tarea">${ico("edit")}</button><button class="sm danger" data-dt="${t.id}" aria-label="Quitar tarea">${ico("x")}</button></div>`).join('')
        || '<div class="empty">Sin tareas: el avance usa el % manual (edítalo en el proyecto). Agrega tareas para calcularlo automático.</div>'}</div>

    <div class="card"><h3><span class="row" style="gap:8px">${ico("branch")}Ramas de GitHub</span><span class="row"><button class="sm" id="sync">${ico("refresh")}Sincronizar</button><button class="sm" id="addbr">${ico("plus")}Rama</button></span></h3>
      ${(p.branches || []).map((b) => `<div class="rowitem">
        <div><b class="mono">${esc(b.name)}</b><div class="mute">${esc(b.note)}</div></div>
        <span class="badge plain ${b.status === 'eliminada' ? 'eliminada' : ''}">${esc(b.status)}</span>
        <span class="row"><button class="sm" data-eb="${b.id}">${ico("edit")}Editar</button><button class="sm danger" data-db="${b.id}" aria-label="Quitar rama">${ico("x")}</button></span></div>`).join('')
        || '<div class="empty">Sin ramas. Usa “Sincronizar” (requiere URL de GitHub) o agrégalas a mano.</div>'}</div>

    <div class="card"><h3><span class="row" style="gap:8px">${ico("key")}Accesos y credenciales</span><button class="sm" id="addc">${ico("plus")}Acceso</button></h3>
      ${(p.credentials || []).map((c) => {
        const shown = state.revealed[c.id];
        return `<div class="cred"><span class="typeic" title="${LABEL[c.type] || c.type}">${ico(CRED_ICON[c.type] || "key")}</span>
        <div><b>${esc(c.label)}</b><div class="mono">${esc(c.host)}${c.port ? ':' + esc(c.port) : ''}</div>
          <div class="mono mute">${c.username ? 'usuario: ' + esc(c.username) : ''}</div>
          ${c.hasPassword ? `<div class="mono">clave: ${shown !== undefined ? esc(shown) : '••••••••'}</div>` : ''}
          ${c.notes ? `<div class="mute">${esc(c.notes)}</div>` : ''}</div>
        <span class="row">${c.hasPassword ? `<button class="sm" data-rv="${c.id}">${shown !== undefined ? ico('eyeOff') + 'Ocultar' : ico('eye') + 'Ver'}</button><button class="sm" data-cp="${c.id}">${ico('copy')}Copiar</button>` : ''}
          <button class="sm" data-ec="${c.id}">${ico("edit")}Editar</button><button class="sm danger" data-dc="${c.id}" aria-label="Quitar acceso">${ico("x")}</button></span></div>`;
      }).join('') || '<div class="empty">Sin accesos guardados.</div>'}</div>

    <div class="card"><h3>${ico("note")}Notas</h3><div style="white-space:pre-wrap">${esc(p.notes) || '<span class="mute">—</span>'}</div></div>`;
  }

  // ---------- Modal ----------
  function modal(title, fields, values, onSave, extra) {
    const bg = document.createElement('div'); bg.className = 'modal-bg';
    const inp = (f) => {
      const v = values[f.k] == null ? '' : values[f.k];
      if (f.t === 'select') return `<select name="${f.k}">${f.o.map((o) => `<option value="${o}" ${o === v ? 'selected' : ''}>${esc(LABEL[o] || o)}</option>`).join('')}</select>`;
      if (f.t === 'area') return `<textarea name="${f.k}">${esc(v)}</textarea>`;
      return `<input name="${f.k}" type="${f.t || 'text'}" value="${f.t === 'password' ? '' : esc(v)}" ${f.ph ? `placeholder="${esc(f.ph)}"` : ''} ${f.t === 'number' ? 'min="0" max="100"' : ''} autocomplete="${esc(f.ac || 'off')}">`;
    };
    bg.innerHTML = `<form class="modal"><h3 style="font-size:16px;margin:0 0 6px">${esc(title)}</h3>
      ${fields.map((f) => `<label>${esc(f.l)}</label>${inp(f)}`).join('')}${extra || ''}
      <div class="row" style="margin-top:16px;justify-content:flex-end"><button type="button" id="cx">Cancelar</button><button class="primary">Guardar</button></div></form>`;
    document.body.appendChild(bg);
    const form = bg.querySelector('form');
    form.querySelector('input,textarea,select').focus();
    bg.querySelector('#cx').onclick = () => bg.remove();
    bg.onmousedown = (e) => { if (e.target === bg) bg.remove(); };
    form.onsubmit = async (e) => {
      e.preventDefault();
      const out = {}; fields.forEach((f) => (out[f.k] = form.elements[f.k].value));
      if (form.elements.clearPassword) out.clearPassword = form.elements.clearPassword.checked;
      try { await onSave(out); bg.remove(); } catch (err) { fail(err); }
    };
  }

  const PROJECT_FIELDS = () => [
    { k: 'name', l: 'Nombre' }, { k: 'description', l: 'Descripción', t: 'area' },
    { k: 'status', l: 'Estado', t: 'select', o: state.meta.statuses },
    { k: 'progress', l: 'Avance manual (%) — se ignora si hay tareas', t: 'number' },
    { k: 'prodUrl', l: 'URL producción', ph: 'https://' }, { k: 'stagingUrl', l: 'URL staging', ph: 'https://' },
    { k: 'repoUrl', l: 'Repositorio GitHub', ph: 'https://github.com/usuario/repo' }, { k: 'notes', l: 'Notas', t: 'area' },
  ];

  async function refresh(keepSel) {
    state.projects = await api('GET', 'projects');
    if (!keepSel || !current()) state.sel = null;
    render();
  }
  const saveProject = async (p, patch) => { await api('PUT', 'projects/' + p.id, patch); await refresh(true); };

  // ---------- Eventos ----------
  function bind(p) {
    const $ = (s) => $app.querySelector(s), $$ = (s) => $app.querySelectorAll(s);
    $('#logout').onclick = async () => { await api('POST', 'logout'); state.user = null; state.revealed = {}; renderLogin(); };
    $('#chpw').onclick = () => modal('Cambiar contraseña', [
      { k: 'currentPassword', l: 'Contraseña actual', t: 'password', ac: 'current-password' },
      { k: 'newPassword', l: 'Nueva contraseña (mínimo 10 caracteres)', t: 'password', ac: 'new-password' },
      { k: 'repeat', l: 'Repetir nueva contraseña', t: 'password', ac: 'new-password' }], {}, async (v) => {
      if (v.newPassword.length < 10) throw new Error('La nueva contraseña debe tener al menos 10 caracteres');
      if (v.newPassword !== v.repeat) throw new Error('Las contraseñas nuevas no coinciden');
      await api('POST', 'password', { currentPassword: v.currentPassword, newPassword: v.newPassword });
      toast('Contraseña actualizada');
    });
    $('#newp').onclick = () => modal('Nuevo proyecto', PROJECT_FIELDS(), { status: 'idea', progress: 0 }, async (v) => {
      const np = await api('POST', 'projects', v); await refresh(true); state.sel = np.id; render();
    });
    const go = (id) => { state.sel = id; state.revealed = {}; render(); window.scrollTo(0, 0); };
    $$('[data-home]').forEach((el) => (el.onclick = (e) => { e.preventDefault(); go(null); }));
    $$('[data-id]').forEach((el) => (el.onclick = () => go(el.dataset.id)));
    const np2 = $('#np2'); if (np2) np2.onclick = () => $('#newp').click();
    if (!p) return;

    $('#editp').onclick = () => modal('Editar proyecto', PROJECT_FIELDS(), p, (v) => saveProject(p, v));
    $('#delp').onclick = async () => {
      if (!confirm(`¿Eliminar "${p.name}" con todos sus accesos? No se puede deshacer.`)) return;
      try { await api('DELETE', 'projects/' + p.id); await refresh(); } catch (e) { fail(e); }
    };

    // Tareas
    const op = async (method, url, body) => { await api(method, `projects/${p.id}/${url}`, body); await refresh(true); };
    $('#addtask').onclick = () => modal('Nueva tarea', [{ k: 'text', l: 'Tarea' }], {}, (v) => op('POST', 'tasks', { text: v.text, status: 'todo' }));
    $$('[data-t]').forEach((el) => (el.onchange = async () => {
      $$('[data-t]').forEach((x) => (x.disabled = true)); // evita clics a mitad de guardado
      try { await op('PUT', 'tasks/' + el.dataset.t, { status: el.value }); } catch (e) { fail(e); await refresh(true); }
    }));
    $$('[data-et]').forEach((el) => (el.onclick = () => { const t = p.tasks.find((x) => x.id === el.dataset.et);
      modal('Editar tarea', [{ k: 'text', l: 'Tarea' }, { k: 'status', l: 'Estado', t: 'select', o: ['todo', 'doing', 'done'] }], { text: t.text, status: tstate(t) },
        (v) => op('PUT', 'tasks/' + t.id, v)); }));
    $$('[data-dt]').forEach((el) => (el.onclick = () => op('DELETE', 'tasks/' + el.dataset.dt).catch(fail)));

    // Ramas
    const BR = [{ k: 'name', l: 'Rama' }, { k: 'status', l: 'Estado', t: 'select', o: ['activa', 'en revisión', 'mergeada', 'abandonada', 'eliminada'] }, { k: 'note', l: 'Nota' }];
    $('#addbr').onclick = () => modal('Nueva rama', BR, { status: 'activa' }, (v) => op('POST', 'branches', v));
    $$('[data-eb]').forEach((el) => (el.onclick = () => { const b = p.branches.find((x) => x.id === el.dataset.eb);
      modal('Editar rama', BR, b, (v) => op('PUT', 'branches/' + b.id, v)); }));
    $$('[data-db]').forEach((el) => (el.onclick = () => op('DELETE', 'branches/' + el.dataset.db).catch(fail)));
    $('#sync').onclick = async (e) => {
      const btn = e.currentTarget; btn.disabled = true; btn.textContent = 'Consultando…';
      try { await api('POST', `projects/${p.id}/sync-branches`); await refresh(true); toast('Ramas sincronizadas'); } catch (err) { fail(err); render(); }
    };

    // Credenciales
    const CR = (editing) => [{ k: 'type', l: 'Tipo', t: 'select', o: state.meta.credTypes }, { k: 'label', l: 'Etiqueta (ej. Servidor producción)' },
      { k: 'host', l: 'Host / URL' }, { k: 'port', l: 'Puerto' }, { k: 'username', l: 'Usuario' },
      { k: 'password', l: editing ? 'Contraseña (vacío = no cambiar)' : 'Contraseña', t: 'password' }, { k: 'notes', l: 'Notas', t: 'area' }];
    $('#addc').onclick = () => modal('Nuevo acceso', CR(false), { type: 'ssh' }, async (v) => { await api('POST', `projects/${p.id}/credentials`, v); await refresh(true); });
    $$('[data-ec]').forEach((el) => (el.onclick = () => { const c = p.credentials.find((x) => x.id === el.dataset.ec);
      const extra = c.hasPassword ? '<label style="display:flex;gap:8px;align-items:center"><input type="checkbox" name="clearPassword" style="width:auto"> Borrar contraseña guardada</label>' : '';
      modal('Editar acceso', CR(true), c, async (v) => { await api('PUT', `projects/${p.id}/credentials/${c.id}`, v); delete state.revealed[c.id]; await refresh(true); }, extra); }));
    $$('[data-dc]').forEach((el) => (el.onclick = async () => { if (!confirm('¿Eliminar este acceso?')) return;
      try { await api('DELETE', `projects/${p.id}/credentials/${el.dataset.dc}`); await refresh(true); } catch (e) { fail(e); } }));
    $$('[data-rv]').forEach((el) => (el.onclick = async () => { const id = el.dataset.rv;
      if (state.revealed[id] !== undefined) delete state.revealed[id];
      else try { state.revealed[id] = (await api('GET', `projects/${p.id}/credentials/${id}/secret`)).password; } catch (e) { return fail(e); }
      render(); }));
    $$('[data-cp]').forEach((el) => (el.onclick = async () => { try {
      const { password } = await api('GET', `projects/${p.id}/credentials/${el.dataset.cp}/secret`);
      await navigator.clipboard.writeText(password); toast('Copiada al portapapeles'); } catch (e) { fail(e); } }));
  }

  async function boot() {
    try {
      state.user = (await api('GET', 'me')).username;
      state.meta = await api('GET', 'meta');
      await refresh();
    } catch (e) { if (!state.user) renderLogin(); }
  }
  boot();
})();
