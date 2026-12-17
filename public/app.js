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
  function render() {
    const p = current();
    $app.innerHTML = `<div class="layout"><aside class="side">
      <div class="top"><h2>Proyectos</h2><button class="primary sm" id="newp">+ Nuevo</button></div>
      ${state.projects.map((x) => `<div class="item ${x.id === state.sel ? 'active' : ''}" data-id="${x.id}">
        <div class="n"><span>${esc(x.name)}</span><span class="badge ${x.status}">${LABEL[x.status]}</span></div>
        <div class="bar"><i style="width:${progressOf(x)}%"></i></div></div>`).join('') || '<div class="empty">Aún no hay proyectos</div>'}
      <div style="margin-top:20px" class="row"><span class="mute">${esc(state.user)}</span><button class="sm" id="logout">Salir</button></div>
    </aside><main class="main">${p ? detail(p) : '<div class="empty">Selecciona o crea un proyecto.</div>'}</main></div>`;
    bind(p);
  }

  function detail(p) {
    const link = (u) => (safeUrl(u) ? `<a href="${esc(u)}" target="_blank" rel="noopener noreferrer">${esc(u)}</a>` : '<span class="mute">—</span>');
    const pr = progressOf(p);
    return `
    <div class="row" style="justify-content:space-between;margin-bottom:14px">
      <div><h1 style="margin:0">${esc(p.name)}</h1><span class="badge ${p.status}">${LABEL[p.status]}</span></div>
      <div class="row"><button id="editp">Editar</button><button class="danger" id="delp">Eliminar</button></div></div>
    <div class="card"><div>${esc(p.description) || '<span class="mute">Sin descripción</span>'}</div>
      <div class="grid2" style="margin-top:12px">
        <div><label>Producción</label>${link(p.prodUrl)}</div><div><label>Staging / pruebas</label>${link(p.stagingUrl)}</div>
        <div><label>Repositorio</label>${link(p.repoUrl)}</div></div></div>

    <div class="card"><h3>Avance — ${pr}%<button class="sm" id="addtask">+ Tarea</button></h3>
      <div class="bar" style="height:10px;margin-bottom:12px"><i style="width:${pr}%"></i></div>
      ${(p.tasks || []).map((t) => `<div class="task ${t.done ? 'done' : ''}"><input type="checkbox" data-t="${t.id}" ${t.done ? 'checked' : ''}>
        <span style="flex:1">${esc(t.text)}</span><button class="sm danger" data-dt="${t.id}">✕</button></div>`).join('')
        || '<div class="empty">Sin tareas: el avance usa el % manual (edítalo en el proyecto). Agrega tareas para calcularlo automático.</div>'}</div>

    <div class="card"><h3>Ramas de GitHub<span class="row"><button class="sm" id="sync">Sincronizar</button><button class="sm" id="addbr">+ Rama</button></span></h3>
      ${(p.branches || []).map((b) => `<div class="cred" style="grid-template-columns:1fr 110px auto">
        <div><b class="mono">${esc(b.name)}</b><div class="mute">${esc(b.note)}</div></div>
        <span class="badge ${b.status === 'eliminada' ? 'eliminada' : ''}">${esc(b.status)}</span>
        <span class="row"><button class="sm" data-eb="${b.id}">Editar</button><button class="sm danger" data-db="${b.id}">✕</button></span></div>`).join('')
        || '<div class="empty">Sin ramas. Usa “Sincronizar” (requiere URL de GitHub) o agrégalas a mano.</div>'}</div>

    <div class="card"><h3>Accesos y credenciales<button class="sm" id="addc">+ Acceso</button></h3>
      ${(p.credentials || []).map((c) => {
        const shown = state.revealed[c.id];
        return `<div class="cred"><span class="badge">${LABEL[c.type] || c.type}</span>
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
    if (!keepSel || !current()) state.sel = state.projects.length ? state.projects[0].id : null;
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
    $$('.item').forEach((el) => (el.onclick = () => { state.sel = el.dataset.id; state.revealed = {}; render(); }));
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
