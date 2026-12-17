(function () {
  'use strict';
  const $app = document.getElementById('app');
  const state = { user: null, projects: [], sel: null, meta: { statuses: [], credTypes: [] }, revealed: {} };

  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const safeUrl = (u) => (/^https?:\/\//i.test(u || '') ? u : '');
  const LABEL = { idea: 'Idea', desarrollo: 'En desarrollo', pausado: 'Pausado', produccion: 'En producción', terminado: 'Terminado',
    servidor: 'Servidor', ssh: 'SSH', ftp: 'FTP', panel: 'Panel', base_datos: 'Base de datos', usuario: 'Usuario', api: 'API', otro: 'Otro' };

  async function api(method, url, body) {
    const res = await fetch('api/' + url, {
      method, credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'projects-app' },
      body: body ? JSON.stringify(body) : undefined,
    });
    const data = await res.json().catch(() => ({}));
    if (res.status === 401 && url !== 'login') { state.user = null; renderLogin(); throw new Error('Sesión expirada'); }
    if (!res.ok) throw new Error(data.error || 'Error ' + res.status);
    return data;
  }
  function toast(msg) {
    const t = document.createElement('div'); t.className = 'toast'; t.textContent = msg; document.body.appendChild(t);
    setTimeout(() => t.remove(), 1800);
  }
  const fail = (e) => alert(e.message);
  const current = () => state.projects.find((p) => p.id === state.sel);
  const progressOf = (p) => (p.tasks && p.tasks.length ? Math.round(100 * p.tasks.filter((t) => t.done).length / p.tasks.length) : p.progress || 0);

  // ---------- Login ----------
  function renderLogin() {
    $app.innerHTML = `<form class="login" id="lf"><h1>Control de proyectos</h1><div class="mute">Acceso privado</div>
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
      <div class="brand"><i></i>Control de proyectos</div>
      <div class="item ${!p ? 'active' : ''}" data-home><div class="l1"><span class="nm">▦ Resumen</span></div></div>
      <div class="navlabel"><span>Proyectos (${list.length})</span><button class="primary sm" id="newp">+ Nuevo</button></div>
      ${list.map((x) => `<div class="item ${x.id === state.sel ? 'active' : ''}" data-id="${x.id}">
        <div class="l1"><span class="dot s-${x.status}" title="${LABEL[x.status]}"></span><span class="nm">${esc(x.name)}</span><span class="pc">${progressOf(x)}%</span></div>
        <div class="bar"><i style="width:${progressOf(x)}%"></i></div></div>`).join('') || '<div class="empty" style="padding:6px 10px">Aún no hay proyectos</div>'}
      <div class="sidefoot"><span class="mute">${esc(state.user)}</span><button class="sm" id="logout">Salir</button></div>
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
    if (!ps.length) return `<div class="card hero"><h2>Bienvenido 👋</h2><p class="mute">Aún no tienes proyectos. Crea el primero para guardar sus accesos, ramas y avance.</p><button class="primary" id="np2">+ Nuevo proyecto</button></div>`;
    const n = (st) => ps.filter((p) => p.status === st).length;
    const avg = Math.round(ps.reduce((a, p) => a + progressOf(p), 0) / ps.length);
    const pending = ps.reduce((a, p) => a + p.tasks.filter((t) => !t.done).length, 0);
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
      ${tile('Avance promedio', `${avg}<small>%</small>`, `<div class="bar"><i style="width:${avg}%"></i></div>`)}
      ${tile('En desarrollo', n('desarrollo'))}${tile('En producción', n('produccion'))}
      ${tile('Tareas pendientes', pending)}${tile('Ramas activas', branches)}
    </div>
    <div class="cols">
      <div class="card"><h3>Avance por proyecto <span class="mute" style="font-weight:400">menor avance primero</span></h3>
        ${sorted.map((p) => `<div class="meter" data-id="${p.id}" title="${esc(p.name)}: ${progressOf(p)}%"><span class="nm"><span class="dot s-${p.status}"></span><span>${esc(p.name)}</span></span>
          <div class="bar"><i style="width:${progressOf(p)}%"></i></div><span class="pc">${progressOf(p)}%</span></div>`).join('')}</div>
      <div class="card"><h3>Por estado</h3>
        ${byStatus.map(([st, c]) => `<div class="meter" style="cursor:default;grid-template-columns:minmax(0,1.4fr) minmax(0,2fr) 28px" title="${LABEL[st]}: ${c}">
          <span class="nm">${badge(st)}</span><div class="bar"><i style="width:${Math.round(100 * c / max)}%"></i></div><span class="pc">${c}</span></div>`).join('')}</div>
    </div>
    <div class="cols">
      <div class="card"><h3>Requiere atención ${alerts.length ? `<span class="badge plain">${alerts.length} proyecto${alerts.length === 1 ? '' : 's'}</span>` : ''}</h3>
        ${alerts.length ? alerts.slice(0, 6).map(([p, ts]) => `<div class="alert" data-id="${p.id}"><span class="ic" aria-hidden="true">▲</span><div><b>${esc(p.name)}</b><div class="mute">${ts.map(esc).join(' · ')}</div></div></div>`).join('')
          + (alerts.length > 6 ? `<div class="mute" style="padding-top:8px">y ${alerts.length - 6} proyecto(s) más…</div>` : '') : '<div class="ok">✓ Todo en orden</div>'}</div>
      <div class="card"><h3>Actividad reciente</h3>
        ${recent.map((p) => `<div class="act" data-id="${p.id}"><span style="min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(p.name)}</span><span class="mute" style="white-space:nowrap">${ago(p.updatedAt || p.createdAt)}</span></div>`).join('')}</div>
    </div>`;
  }

  function detail(p) {
    const link = (u) => (safeUrl(u) ? `<a href="${esc(u)}" target="_blank" rel="noopener noreferrer">${esc(u)}</a>` : '<span class="mute">—</span>');
    const pr = progressOf(p);
    return `
    <div class="pagehead"><div><a href="#" data-home class="mute">← Resumen</a><h1 style="margin-top:6px">${esc(p.name)}</h1>
      <div class="sub">${badge(p.status)}<span class="mute">Actualizado ${ago(p.updatedAt || p.createdAt)}</span></div></div>
      <div class="row"><button id="editp">Editar</button><button class="danger" id="delp">Eliminar</button></div></div>
    <div class="card"><div>${esc(p.description) || '<span class="mute">Sin descripción</span>'}</div>
      <div class="grid2 links" style="margin-top:12px">
        <div><label>Producción</label>${link(p.prodUrl)}</div><div><label>Staging / pruebas</label>${link(p.stagingUrl)}</div>
        <div><label>Repositorio</label>${link(p.repoUrl)}</div></div></div>

    <div class="card"><h3>Avance — ${pr}%<button class="sm" id="addtask">+ Tarea</button></h3>
      <div class="bar big"><i style="width:${pr}%"></i></div>
      ${(p.tasks || []).map((t) => `<div class="task ${t.done ? 'done' : ''}"><input type="checkbox" data-t="${t.id}" ${t.done ? 'checked' : ''}>
        <span style="flex:1">${esc(t.text)}</span><button class="sm danger" data-dt="${t.id}">✕</button></div>`).join('')
        || '<div class="empty">Sin tareas: el avance usa el % manual (edítalo en el proyecto). Agrega tareas para calcularlo automático.</div>'}</div>

    <div class="card"><h3>Ramas de GitHub<span class="row"><button class="sm" id="sync">Sincronizar</button><button class="sm" id="addbr">+ Rama</button></span></h3>
      ${(p.branches || []).map((b) => `<div class="rowitem">
        <div><b class="mono">${esc(b.name)}</b><div class="mute">${esc(b.note)}</div></div>
        <span class="badge plain ${b.status === 'eliminada' ? 'eliminada' : ''}">${esc(b.status)}</span>
        <span class="row"><button class="sm" data-eb="${b.id}">Editar</button><button class="sm danger" data-db="${b.id}">✕</button></span></div>`).join('')
        || '<div class="empty">Sin ramas. Usa “Sincronizar” (requiere URL de GitHub) o agrégalas a mano.</div>'}</div>

    <div class="card"><h3>Accesos y credenciales<button class="sm" id="addc">+ Acceso</button></h3>
      ${(p.credentials || []).map((c) => {
        const shown = state.revealed[c.id];
        return `<div class="cred"><span class="badge plain" style="justify-self:start">${LABEL[c.type] || c.type}</span>
        <div><b>${esc(c.label)}</b><div class="mono">${esc(c.host)}${c.port ? ':' + esc(c.port) : ''}</div>
          <div class="mono mute">${c.username ? 'usuario: ' + esc(c.username) : ''}</div>
          ${c.hasPassword ? `<div class="mono">clave: ${shown !== undefined ? esc(shown) : '••••••••'}</div>` : ''}
          ${c.notes ? `<div class="mute">${esc(c.notes)}</div>` : ''}</div>
        <span class="row">${c.hasPassword ? `<button class="sm" data-rv="${c.id}">${shown !== undefined ? 'Ocultar' : 'Ver'}</button><button class="sm" data-cp="${c.id}">Copiar</button>` : ''}
          <button class="sm" data-ec="${c.id}">Editar</button><button class="sm danger" data-dc="${c.id}">✕</button></span></div>`;
      }).join('') || '<div class="empty">Sin accesos guardados.</div>'}</div>

    <div class="card"><h3>Notas</h3><div style="white-space:pre-wrap">${esc(p.notes) || '<span class="mute">—</span>'}</div></div>`;
  }

  // ---------- Modal ----------
  function modal(title, fields, values, onSave, extra) {
    const bg = document.createElement('div'); bg.className = 'modal-bg';
    const inp = (f) => {
      const v = values[f.k] == null ? '' : values[f.k];
      if (f.t === 'select') return `<select name="${f.k}">${f.o.map((o) => `<option value="${o}" ${o === v ? 'selected' : ''}>${esc(LABEL[o] || o)}</option>`).join('')}</select>`;
      if (f.t === 'area') return `<textarea name="${f.k}">${esc(v)}</textarea>`;
      return `<input name="${f.k}" type="${f.t || 'text'}" value="${f.t === 'password' ? '' : esc(v)}" ${f.ph ? `placeholder="${esc(f.ph)}"` : ''} ${f.t === 'number' ? 'min="0" max="100"' : ''} autocomplete="off">`;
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
    $('#addtask').onclick = () => modal('Nueva tarea', [{ k: 'text', l: 'Tarea' }], {}, (v) => saveProject(p, { tasks: [...p.tasks, { text: v.text, done: false }] }));
    $$('[data-t]').forEach((el) => (el.onchange = () => saveProject(p, { tasks: p.tasks.map((t) => (t.id === el.dataset.t ? { ...t, done: el.checked } : t)) }).catch(fail)));
    $$('[data-dt]').forEach((el) => (el.onclick = () => saveProject(p, { tasks: p.tasks.filter((t) => t.id !== el.dataset.dt) }).catch(fail)));

    // Ramas
    const BR = [{ k: 'name', l: 'Rama' }, { k: 'status', l: 'Estado', t: 'select', o: ['activa', 'en revisión', 'mergeada', 'abandonada', 'eliminada'] }, { k: 'note', l: 'Nota' }];
    $('#addbr').onclick = () => modal('Nueva rama', BR, { status: 'activa' }, (v) => saveProject(p, { branches: [...p.branches, v] }));
    $$('[data-eb]').forEach((el) => (el.onclick = () => { const b = p.branches.find((x) => x.id === el.dataset.eb);
      modal('Editar rama', BR, b, (v) => saveProject(p, { branches: p.branches.map((x) => (x.id === b.id ? { ...x, ...v } : x)) })); }));
    $$('[data-db]').forEach((el) => (el.onclick = () => saveProject(p, { branches: p.branches.filter((x) => x.id !== el.dataset.db) }).catch(fail)));
    $('#sync').onclick = async (e) => {
      e.target.disabled = true; e.target.textContent = 'Consultando…';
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
