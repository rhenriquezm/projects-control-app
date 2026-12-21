(function () {
  'use strict';
  const $app = document.getElementById('app');
  const state = { user: null, projects: [], sel: null, meta: { statuses: [], credTypes: [] }, revealed: {}, timers: {}, q: '', menu: false, doneCollapsed: false, loaded: false };

  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const safeUrl = (u) => (/^https?:\/\//i.test(u || '') ? u : '');
  const LABEL = { todo: 'Por hacer', doing: 'En curso', done: 'Hecho', idea: 'Idea', desarrollo: 'En desarrollo', pausado: 'Pausado', produccion: 'En producción', terminado: 'Terminado',
    servidor: 'Servidor', ssh: 'SSH', ftp: 'FTP', panel: 'Panel', base_datos: 'Base de datos', usuario: 'Usuario', api: 'API', otro: 'Otro' };
  const BR_CLS = { 'activa': 'br-activa', 'en revisión': 'br-revision', 'mergeada': 'br-mergeada', 'abandonada': 'br-abandonada', 'eliminada': 'br-eliminada' };
  const REVEAL_MS = 60000;
  const narrow = () => window.matchMedia('(max-width:860px)').matches;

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
    chev: '<path d="m6 9 6 6 6-6"/>',
    clip: '<path d="m21.44 11.05-9.19 9.19a6 6 0 0 1-8.49-8.49l8.57-8.57A4 4 0 1 1 18 8.84l-8.59 8.57a2 2 0 0 1-2.83-2.83l8.49-8.48"/>',
    download: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" x2="12" y1="15" y2="3"/>',
  };
  const ico = (n, cls = '') => `<svg class="i ${cls}" viewBox="0 0 24 24" aria-hidden="true">${IC[n] || ''}</svg>`;
  const CRED_ICON = { servidor: 'server', ssh: 'terminal', ftp: 'ftp', panel: 'globe', base_datos: 'database', usuario: 'user', api: 'plug', otro: 'key' };
  const logo = '<svg class="logo" viewBox="0 0 64 64" aria-hidden="true"><defs><linearGradient id="lg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#7c5cff"/><stop offset="1" stop-color="#22d3ee"/></linearGradient></defs><rect width="64" height="64" rx="14" fill="url(#lg)"/><g fill="none" stroke="#fff" stroke-width="6" stroke-linecap="round" stroke-linejoin="round"><path d="M20 21 9 32l11 11M44 21l11 11-11 11M37 17 27 47"/></g></svg>';
  const brand = `<div class="brand">${logo}<span>sal<b>dev</b>/proyectos</span></div>`;


  // ---------- Red ----------
  async function api(method, url, body) {
    let res;
    try {
      res = await fetch('api/' + url, {
        method, credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'projects-app' },
        body: body ? JSON.stringify(body) : undefined,
      });
    } catch (e) {
      const err = new Error('No se pudo conectar con el servidor. Revisa tu conexión e inténtalo de nuevo.'); err.network = true; throw err;
    }
    const data = await res.json().catch(() => ({}));
    if (res.status === 401 && url !== 'login' && url !== 'password') {
      state.user = null; closeAllLayers(); renderLogin();
      const err = new Error('Sesión expirada'); err.status = 401; throw err;
    }
    if (!res.ok) { const err = new Error(data.error || 'Error ' + res.status); err.status = res.status; throw err; }
    return data;
  }

  // Sube un archivo como cuerpo crudo (el nombre va en la URL); devuelve el proyecto actualizado
  async function upload(url, file) {
    let res;
    try {
      res = await fetch('api/' + url + '?name=' + encodeURIComponent(file.name), {
        method: 'POST', credentials: 'same-origin',
        headers: { 'Content-Type': 'application/octet-stream', 'X-Requested-With': 'projects-app' }, body: file,
      });
    } catch (e) { const err = new Error('No se pudo conectar con el servidor. Revisa tu conexión e inténtalo de nuevo.'); err.network = true; throw err; }
    const data = await res.json().catch(() => ({}));
    if (res.status === 401) { state.user = null; closeAllLayers(); renderLogin(); const err = new Error('Sesión expirada'); err.status = 401; throw err; }
    if (!res.ok) { const err = new Error(data.error || 'Error ' + res.status); err.status = res.status; throw err; }
    return data;
  }
  const fmtSize = (n) => (n < 1024 ? n + ' B' : n < 1048576 ? Math.round(n / 1024) + ' KB' : (n / 1048576).toFixed(1).replace('.0', '') + ' MB');
  const MAX_UPLOAD = 10 * 1024 * 1024;

  // ---------- Avisos (toasts) ----------
  const toastBox = (() => {
    const box = document.createElement('div'); box.id = 'toasts'; box.setAttribute('aria-live', 'polite'); document.body.appendChild(box); return box;
  })();
  function toast(msg, o = {}) {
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
  const fail = (e) => toast(e.message, { type: 'error' });

  // ---------- Botones ocupados (evita dobles envíos) ----------
  async function withBusy(btn, label, fn) {
    if (!btn || btn.disabled) return;
    const html = btn.innerHTML; btn.disabled = true; btn.setAttribute('aria-busy', 'true');
    if (label) btn.textContent = label;
    try { return await fn(); }
    finally { if (btn.isConnected) { btn.disabled = false; btn.removeAttribute('aria-busy'); btn.innerHTML = html; } }
  }

  // ---------- Capas (modales y confirmaciones): foco, Escape y trampa de Tab ----------
  const layers = [];
  function focusKey(el) {
    if (!el || el === document.body || !$app.contains(el)) return null;
    if (el.id) return '#' + el.id;
    const a = el.getAttribute('data-a');
    if (a) { const i = el.getAttribute('data-i'); return `[data-a="${a}"]` + (i ? `[data-i="${i}"]` : ''); }
    if (el.matches('a[href]')) return `a[href="${el.getAttribute('href')}"]`;
    return null;
  }
  const refocus = (key) => { const t = key && $app.querySelector(key); if (t) t.focus({ preventScroll: true }); };
  function openLayer(bg, onEsc) {
    const l = { bg, onEsc, opener: document.activeElement, key: focusKey(document.activeElement) };
    if (layers.length) layers[layers.length - 1].bg.inert = true;
    layers.push(l); document.body.appendChild(bg); $app.inert = true; return l;
  }
  function closeLayer(l) {
    const i = layers.indexOf(l); if (i < 0) return;
    layers.splice(i, 1); l.bg.remove();
    if (layers.length) layers[layers.length - 1].bg.inert = false; else $app.inert = false;
    if (l.opener && l.opener.isConnected && !$app.inert) l.opener.focus({ preventScroll: true });
    else if (!layers.length) refocus(l.key);
    else if (l.opener && l.opener.isConnected) l.opener.focus({ preventScroll: true });
  }
  function closeAllLayers() { while (layers.length) closeLayer(layers[layers.length - 1]); }
  // Cierra solo si el clic empezó y terminó en el fondo (no al arrastrar para seleccionar texto)
  function backdrop(bg, fn) {
    let down = false;
    bg.addEventListener('mousedown', (e) => { down = e.target === bg; });
    bg.addEventListener('click', (e) => { if (e.target === bg && down) fn(); down = false; });
  }
  const FOCUSABLE = 'button:not([disabled]),[href],input:not([disabled]),select:not([disabled]),textarea:not([disabled])';
  function trapTab(e, bg) {
    const els = [...bg.querySelectorAll(FOCUSABLE)].filter((x) => x.offsetParent !== null);
    if (!els.length) return;
    const first = els[0], last = els[els.length - 1];
    if (!bg.contains(document.activeElement)) { e.preventDefault(); first.focus(); }
    else if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
  }

  let uid = 0;
  function confirmDialog({ title, message, confirmText = 'Confirmar', danger = true }) {
    return new Promise((resolve) => {
      const n = ++uid;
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

  // ---------- Estado derivado ----------
  const current = () => state.projects.find((p) => p.id === state.sel);
  const tstate = (t) => t.status || (t.done ? 'done' : 'todo');
  const progressOf = (p) => (p.tasks && p.tasks.length ? Math.round(100 * p.tasks.filter((t) => tstate(t) === 'done').length / p.tasks.length) : p.progress || 0);
  const norm = (s) => String(s).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');

  // ---------- Navegación por hash (#p/ID) ----------
  const hashId = () => { const m = /^#p\/(.+)$/.exec(location.hash); return m ? m[1] : null; };
  const idFromHref = (h) => { const m = /#p\/(.+)$/.exec(h || ''); return m ? m[1] : null; };
  function applyHash() {
    const id = hashId();
    const ok = id && state.projects.some((p) => p.id === id);
    state.sel = ok ? id : null;
    if (id && !ok) history.replaceState(null, '', location.pathname + location.search); // hash inválido: cae al Resumen
  }
  function clearReveals() { Object.values(state.timers).forEach(clearTimeout); state.timers = {}; state.revealed = {}; }
  function toMain() {
    const m = $app.querySelector('.main');
    if (narrow() && state.sel && m) m.scrollIntoView(); else window.scrollTo(0, 0);
  }
  function navigate(id) {
    if ((hashId() || null) === (id || null)) { state.menu = false; render(); toMain(); } // mismo destino: no hay hashchange
    else location.hash = id ? '#p/' + id : '';
  }
  window.addEventListener('hashchange', () => {
    if (!state.user || !state.loaded) return;
    clearReveals(); state.menu = false; applyHash(); render(); toMain();
  });

  // ---------- Login ----------
  const pwField = (id, name, ac, label) => `<label for="${id}">${label}</label><div class="pw"><input id="${id}" name="${name}" type="password" autocomplete="${ac}" required>
    <button type="button" class="sm icon" data-a="pwt" aria-label="Mostrar contraseña" aria-pressed="false" title="Mostrar contraseña">${ico('eye')}</button></div>`;
  function renderLogin() {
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
  const ORDER = ['desarrollo', 'pausado', 'idea', 'produccion', 'terminado'];
  const ago = (iso) => {
    const d = Math.floor((Date.now() - new Date(iso)) / 86400000);
    return d <= 0 ? 'hoy' : d === 1 ? 'ayer' : d < 30 ? `hace ${d} días` : d < 365 ? `hace ${Math.floor(d / 30)} mes${d >= 60 ? 'es' : ''}` : 'hace más de un año';
  };
  const badge = (st) => `<span class="badge s-${st}">${LABEL[st]}</span>`;
  const dot = (st) => `<span class="dot s-${st}"><span class="sr-only">Estado: ${esc(LABEL[st])}</span></span>`;
  const sortedProjects = () => [...state.projects].sort((a, b) => ORDER.indexOf(a.status) - ORDER.indexOf(b.status) || a.name.localeCompare(b.name));

  function plistItems() {
    const all = sortedProjects();
    if (!all.length) return '<div class="empty pad">Aún no hay proyectos</div>';
    const q = norm(state.q.trim());
    const list = q ? all.filter((x) => norm(x.name).includes(q)) : all;
    if (!list.length) return '<div class="empty pad" role="status">Sin resultados</div>';
    return list.map((x) => `<a class="item ${x.id === state.sel ? 'active' : ''}" href="#p/${esc(x.id)}" data-nav ${x.id === state.sel ? 'aria-current="page"' : ''}>
        <div class="l1">${dot(x.status)}<span class="nm">${esc(x.name)}</span><span class="pc">${progressOf(x)}%</span></div>
        <div class="bar" aria-hidden="true"><i style="width:${progressOf(x)}%"></i></div></a>`).join('');
  }

  function render() {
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
  function taskRow(t) {
    const st = tstate(t), tx = esc(t.text), i = esc(t.id), nf = (t.files || []).length;
    return `<div class="task ${st}"><select class="tstate" data-a="ts" data-i="${i}" aria-label="Estado de la tarea: ${tx}">${['todo', 'doing', 'done'].map((o) => `<option value="${o}" ${o === st ? 'selected' : ''}>${LABEL[o]}</option>`).join('')}</select>
      <span>${tx}</span><button type="button" class="sm files${nf ? ' has' : ''}" data-a="tf" data-i="${i}" aria-label="Archivos de la tarea: ${tx} (${nf})" title="Archivos adjuntos">${ico('clip')}${nf ? `<b>${nf}</b>` : ''}</button><button type="button" class="sm" data-a="et" data-i="${i}" aria-label="Editar tarea: ${tx}" title="Editar tarea">${ico('edit')}</button><button type="button" class="sm danger" data-a="dt" data-i="${i}" aria-label="Quitar tarea: ${tx}" title="Quitar tarea">${ico('x')}</button></div>`;
  }
  function tasksHtml(p) {
    const ts = p.tasks || [];
    if (!ts.length) return `<div class="empty">Sin tareas: el avance usa el % manual.<div class="emptyact"><button type="button" class="sm" data-a="addtask">${ico('plus')}Agregar la primera tarea</button></div></div>`;
    const grp = (st) => ts.filter((t) => tstate(t) === st);
    return ['doing', 'todo', 'done'].map((st) => {
      const g = grp(st); if (!g.length) return '';
      if (st !== 'done') return `<div class="tgroup">${LABEL[st]}<span class="n">${g.length}</span></div><div class="tlist">${g.map(taskRow).join('')}</div>`;
      const open = !state.doneCollapsed;
      return `<button type="button" class="tgroup tgbtn" data-a="toggleDone" aria-expanded="${open}">${ico('chev', open ? '' : 'rot')}${LABEL.done}<span class="n">${g.length}</span></button>${open ? `<div class="tlist">${g.map(taskRow).join('')}</div>` : ''}`;
    }).join('');
  }

  function detail(p) {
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
      ${tasksHtml(p)}</div>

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
        <div class="cr-main"><b>${lb}</b><div class="mono">${esc(c.host)}${c.port ? ':' + esc(c.port) : ''}</div>
          <div class="mono mute">${c.username ? 'usuario: ' + esc(c.username) : ''}</div>
          ${c.hasPassword ? `<div class="mono">clave: ${shown !== undefined ? esc(shown) : '••••••••'}</div>` : ''}
          ${c.notes ? `<div class="mute">${esc(c.notes)}</div>` : ''}</div>
        <span class="row acts">${c.hasPassword ? `<button type="button" class="sm" data-a="rv" data-i="${i}" aria-label="${shown !== undefined ? 'Ocultar' : 'Ver'} contraseña de ${lb}" title="${shown !== undefined ? 'Ocultar' : 'Ver'} contraseña">${shown !== undefined ? ico('eyeOff') : ico('eye')}<span class="lbl">${shown !== undefined ? 'Ocultar' : 'Ver'}</span></button><button type="button" class="sm" data-a="cp" data-i="${i}" aria-label="Copiar contraseña de ${lb}" title="Copiar contraseña">${ico('copy')}<span class="lbl">Copiar</span></button>` : ''}
          <button type="button" class="sm" data-a="ec" data-i="${i}" aria-label="Editar acceso ${lb}" title="Editar acceso">${ico('edit')}<span class="lbl">Editar</span></button><button type="button" class="sm danger" data-a="dc" data-i="${i}" aria-label="Quitar acceso ${lb}" title="Quitar acceso">${ico('x')}</button></span></div>`;
      }).join('') || '<div class="empty">Sin accesos guardados.</div>'}</div>

    <div class="card"><h3>${ico('note')}Notas</h3><div class="notes">${esc(p.notes) || '<span class="mute">—</span>'}</div></div>`;
  }

  // ---------- Modal de formulario ----------
  // Campos: k (clave), l (etiqueta), t (select|area|password|number), o (opciones), req, h (ayuda), ac (autocomplete), ph (placeholder)
  function modal(title, fields, values, onSave, opts = {}) {
    const n = ++uid, fid = (k) => `m${n}-${k}`;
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
    form.querySelector('input,textarea,select').focus();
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
  const fieldErr = (msg, field) => { const e = new Error(msg); e.field = field; return e; };

  const PROJECT_FIELDS = () => [
    { k: 'name', l: 'Nombre', req: true }, { k: 'description', l: 'Descripción', t: 'area' },
    { k: 'status', l: 'Estado', t: 'select', o: state.meta.statuses },
    { k: 'progress', l: 'Avance manual (%) — se ignora si hay tareas', t: 'number' },
    { k: 'prodUrl', l: 'URL producción', ph: 'https://' }, { k: 'stagingUrl', l: 'URL staging', ph: 'https://' },
    { k: 'repoUrl', l: 'Repositorio GitHub', ph: 'https://github.com/usuario/repo' }, { k: 'notes', l: 'Notas', t: 'area' },
  ];
  const NEW_FIELDS = () => [{ k: 'name', l: 'Nombre', req: true }, { k: 'status', l: 'Estado', t: 'select', o: state.meta.statuses },
    { k: 'repoUrl', l: 'Repositorio GitHub', ph: 'https://github.com/usuario/repo' }];
  const BR = [{ k: 'name', l: 'Rama', req: true }, { k: 'status', l: 'Estado', t: 'select', o: ['activa', 'en revisión', 'mergeada', 'abandonada', 'eliminada'] }, { k: 'note', l: 'Nota' }];
  const CR = (editing) => [{ k: 'type', l: 'Tipo', t: 'select', o: state.meta.credTypes }, { k: 'label', l: 'Etiqueta (ej. Servidor producción)', req: true },
    { k: 'host', l: 'Host / URL' }, { k: 'port', l: 'Puerto' }, { k: 'username', l: 'Usuario' },
    { k: 'password', l: editing ? 'Contraseña (vacío = no cambiar)' : 'Contraseña', t: 'password', ac: 'new-password' }, { k: 'notes', l: 'Notas', t: 'area' }];

  async function refresh() {
    state.projects = await api('GET', 'projects');
    state.loaded = true; applyHash(); render();
  }

  // ---------- Acciones (delegación de eventos) ----------
  const proj = () => current();
  // Archivos adjuntos de una tarea: lista, descarga, subida y borrado
  function filesDialog(tid) {
    const n = ++uid, pid = proj().id;
    const task = () => { const t = proj().tasks.find((x) => x.id === tid); return t || { text: '', files: [] }; };
    const bg = document.createElement('div'); bg.className = 'modal-bg';
    bg.innerHTML = `<div class="modal" role="dialog" aria-modal="true" aria-labelledby="fd${n}-t">
      <h3 id="fd${n}-t" class="mtitle"></h3><div class="help">Documentación de la tarea. Máximo 10 MB por archivo y 20 por tarea (PDF, texto, Office, imágenes, ZIP).</div>
      <div class="flist" id="fd${n}-l"></div>
      <div class="err" role="alert" hidden></div>
      <input type="file" hidden id="fd${n}-f">
      <div class="row actions"><button type="button" data-c="0">Cerrar</button><button type="button" class="primary" data-c="up">${ico('plus')}Subir archivo</button></div></div>`;
    const list = bg.querySelector('.flist'), err = bg.querySelector('.err'), input = bg.querySelector('input[type=file]'), upBtn = bg.querySelector('[data-c="up"]');
    const paint = () => {
      const t = task();
      bg.querySelector('.mtitle').textContent = 'Archivos — ' + t.text;
      list.innerHTML = (t.files || []).length ? t.files.map((f) => `<div class="fitem"><span class="fn">${ico('note')}<a href="api/projects/${esc(pid)}/tasks/${esc(tid)}/files/${esc(f.id)}" download>${esc(f.name)}</a></span>
        <span class="mute fs">${fmtSize(f.size)}</span><button type="button" class="sm danger" data-d="${esc(f.id)}" aria-label="Quitar archivo: ${esc(f.name)}" title="Quitar archivo">${ico('trash')}</button></div>`).join('')
        : '<div class="empty">Sin archivos adjuntos.</div>';
    };
    const showErr = (m) => { err.textContent = m || ''; err.hidden = !m; };
    const l = openLayer(bg, () => closeLayer(l));
    bg.querySelector('[data-c="0"]').onclick = () => closeLayer(l);
    backdrop(bg, () => closeLayer(l));
    upBtn.onclick = () => input.click();
    input.onchange = async () => {
      const f = input.files[0]; input.value = '';
      if (!f) return;
      showErr('');
      if (f.size > MAX_UPLOAD) return showErr('El archivo supera el máximo de 10 MB.');
      await withBusy(upBtn, 'Subiendo…', async () => {
        try { await upload(`projects/${pid}/tasks/${tid}/files`, f); await refresh(); paint(); } catch (e) { if (e.status !== 401) showErr(e.message); }
      });
    };
    list.addEventListener('click', async (e) => {
      const b = e.target.closest('[data-d]'); if (!b) return;
      const f = task().files.find((x) => x.id === b.dataset.d); if (!f) return;
      if (!(await confirmDialog({ title: `¿Quitar «${f.name}»?`, message: 'El archivo se borrará del servidor. No se puede deshacer.', confirmText: 'Quitar archivo' }))) return;
      showErr('');
      await withBusy(b, null, async () => {
        try { await api('DELETE', `projects/${pid}/tasks/${tid}/files/${f.id}`); await refresh(); paint(); } catch (er) { if (er.status !== 401) showErr(er.message); }
      });
    });
    paint(); upBtn.focus();
  }
  const tOp = async (method, url, body) => { await api(method, `projects/${proj().id}/${url}`, body); await refresh(); };
  const undoToast = (msg, fn) => toast(msg, { ms: 6000, action: { label: 'Deshacer', fn } });
  const actions = {
    newp() {
      modal('Nuevo proyecto', NEW_FIELDS(), { status: 'idea' }, async (v) => { const np = await api('POST', 'projects', v); await refresh(); navigate(np.id); },
        { extra: '<div class="help">El resto de los datos (descripción, URLs, notas) se completan con «Editar».</div>' });
    },
    menu() { state.menu = !state.menu; render(); },
    chpw() {
      modal('Cambiar contraseña', [
        { k: 'currentPassword', l: 'Contraseña actual', t: 'password', ac: 'current-password', req: true },
        { k: 'newPassword', l: 'Nueva contraseña', t: 'password', ac: 'new-password', req: true, h: 'Mínimo 10 caracteres.' },
        { k: 'repeat', l: 'Repetir nueva contraseña', t: 'password', ac: 'new-password', req: true }], {}, async (v) => {
        if (v.newPassword.length < 10) throw fieldErr('La nueva contraseña debe tener al menos 10 caracteres.', 'newPassword');
        if (v.newPassword !== v.repeat) throw fieldErr('Las contraseñas nuevas no coinciden.', 'repeat');
        try { await api('POST', 'password', { currentPassword: v.currentPassword, newPassword: v.newPassword }); }
        catch (e) { if (e.status === 401) e.field = 'currentPassword'; throw e; }
        toast('Contraseña actualizada');
      });
    },
    async logout(el) {
      await withBusy(el, 'Saliendo…', async () => {
        try { await api('POST', 'logout'); } catch (e) { return fail(e); }
        state.user = null; clearReveals(); history.replaceState(null, '', location.pathname + location.search); renderLogin();
      });
    },
    editp() { const p = proj(); modal('Editar proyecto', PROJECT_FIELDS(), p, async (v) => { await api('PUT', 'projects/' + p.id, v); await refresh(); }); },
    async delp(el) {
      const p = proj();
      if (!(await confirmDialog({ title: `¿Eliminar «${p.name}»?`, message: 'Se eliminarán también sus tareas, ramas y accesos guardados. No se puede deshacer.', confirmText: 'Eliminar proyecto' }))) return;
      await withBusy(el, 'Eliminando…', async () => {
        try { await api('DELETE', 'projects/' + p.id); history.replaceState(null, '', location.pathname + location.search); await refresh(); toast('Proyecto eliminado'); } catch (e) { fail(e); }
      });
    },
    // Tareas
    addtask() { modal('Nueva tarea', [{ k: 'text', l: 'Tarea', req: true }], {}, (v) => tOp('POST', 'tasks', { text: v.text, status: 'todo' })); },
    et(el) {
      const t = proj().tasks.find((x) => x.id === el.dataset.i);
      modal('Editar tarea', [{ k: 'text', l: 'Tarea', req: true }, { k: 'status', l: 'Estado', t: 'select', o: ['todo', 'doing', 'done'] }], { text: t.text, status: tstate(t) }, (v) => tOp('PUT', 'tasks/' + t.id, v));
    },
    async dt(el) {
      const p = proj(), t = p.tasks.find((x) => x.id === el.dataset.i); if (!t) return;
      await withBusy(el, null, async () => {
        try { await tOp('DELETE', 'tasks/' + t.id); } catch (e) { return fail(e); }
        undoToast('Tarea quitada', async () => { await api('POST', `projects/${p.id}/tasks`, { text: t.text, status: tstate(t) }); await refresh(); toast('Tarea restaurada (al final de su grupo)'); });
      });
    },
    tf(el) { filesDialog(el.dataset.i); },
    toggleDone() { state.doneCollapsed = !state.doneCollapsed; render(); },
    // Ramas
    addbr() { modal('Nueva rama', BR, { status: 'activa' }, (v) => tOp('POST', 'branches', v)); },
    eb(el) { const b = proj().branches.find((x) => x.id === el.dataset.i); modal('Editar rama', BR, b, (v) => tOp('PUT', 'branches/' + b.id, v)); },
    async db(el) {
      const p = proj(), b = p.branches.find((x) => x.id === el.dataset.i); if (!b) return;
      await withBusy(el, null, async () => {
        try { await tOp('DELETE', 'branches/' + b.id); } catch (e) { return fail(e); }
        undoToast('Rama quitada', async () => { await api('POST', `projects/${p.id}/branches`, { name: b.name, status: b.status, note: b.note }); await refresh(); toast('Rama restaurada'); });
      });
    },
    async sync(el) {
      await withBusy(el, 'Consultando…', async () => {
        try { await api('POST', `projects/${proj().id}/sync-branches`); await refresh(); toast('Ramas sincronizadas'); } catch (e) { fail(e); }
      });
    },
    // Credenciales
    addc() { const p = proj(); modal('Nuevo acceso', CR(false), { type: 'ssh' }, async (v) => { await api('POST', `projects/${p.id}/credentials`, v); await refresh(); }); },
    ec(el) {
      const p = proj(), c = p.credentials.find((x) => x.id === el.dataset.i);
      const extra = c.hasPassword ? '<label class="chk"><input type="checkbox" name="clearPassword"> Borrar contraseña guardada</label>' : '';
      modal('Editar acceso', CR(true), c, async (v) => { await api('PUT', `projects/${p.id}/credentials/${c.id}`, v); hideSecret(c.id); await refresh(); }, { extra });
    },
    async dc(el) {
      const p = proj(), c = p.credentials.find((x) => x.id === el.dataset.i); if (!c) return;
      if (!(await confirmDialog({ title: '¿Quitar este acceso?', message: `Se borrará «${c.label}»${c.hasPassword ? ' junto con su contraseña cifrada' : ''}. No se puede deshacer.`, confirmText: 'Quitar acceso' }))) return;
      try { await api('DELETE', `projects/${p.id}/credentials/${c.id}`); hideSecret(c.id); await refresh(); toast('Acceso quitado'); } catch (e) { fail(e); }
    },
    async rv(el) {
      const id = el.dataset.i;
      if (state.revealed[id] !== undefined) { hideSecret(id); return render(); }
      await withBusy(el, null, async () => {
        try {
          state.revealed[id] = (await api('GET', `projects/${proj().id}/credentials/${id}/secret`)).password;
          state.timers[id] = setTimeout(() => { hideSecret(id); render(); }, REVEAL_MS);
        } catch (e) { return fail(e); }
      });
      render();
    },
    async cp(el) {
      await withBusy(el, null, async () => {
        try {
          const { password } = await api('GET', `projects/${proj().id}/credentials/${el.dataset.i}/secret`);
          await navigator.clipboard.writeText(password); toast('Contraseña copiada al portapapeles');
        } catch (e) { fail(e.network || e.status ? e : new Error('No se pudo copiar. Usa «Ver» y cópiala a mano.')); }
      });
    },
    pwt(el) {
      const input = el.previousElementSibling, show = input.type === 'password';
      input.type = show ? 'text' : 'password';
      el.setAttribute('aria-pressed', String(show)); el.setAttribute('aria-label', show ? 'Ocultar contraseña' : 'Mostrar contraseña'); el.title = el.getAttribute('aria-label');
      el.innerHTML = ico(show ? 'eyeOff' : 'eye');
    },
    retry() { boot(); },
  };
  function hideSecret(id) { clearTimeout(state.timers[id]); delete state.timers[id]; delete state.revealed[id]; }

  document.addEventListener('click', (e) => {
    const nav = e.target.closest('a[data-nav]');
    if (nav && e.button === 0 && !(e.metaKey || e.ctrlKey || e.shiftKey || e.altKey)) { e.preventDefault(); navigate(idFromHref(nav.getAttribute('href'))); return; }
    const el = e.target.closest('[data-a]');
    if (el && actions[el.dataset.a] && el.tagName !== 'SELECT') { state.fk = focusKey(el); actions[el.dataset.a](el); }
  });
  document.addEventListener('change', (e) => {
    const el = e.target;
    if (!el.matches || !el.matches('[data-a="ts"]')) return;
    state.fk = focusKey(el);
    document.querySelectorAll('[data-a="ts"]').forEach((x) => (x.disabled = true)); // evita clics a mitad de guardado
    tOp('PUT', 'tasks/' + el.dataset.i, { status: el.value }).catch(async (err) => { fail(err); if (state.user) await refresh().catch(() => {}); });
  });
  document.addEventListener('input', (e) => {
    if (e.target.id !== 'q') return;
    state.q = e.target.value; document.getElementById('plist-items').innerHTML = plistItems();
  });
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

  async function boot() {
    $app.innerHTML = '<div class="boot" role="status">Cargando…</div>';
    try {
      state.user = (await api('GET', 'me')).username;
      state.meta = await api('GET', 'meta');
      await refresh();
    } catch (e) {
      if (e.status === 401) return; // api() ya mostró el login
      $app.innerHTML = `<div class="boot" role="alert"><p>${esc(e.network ? e.message : 'No se pudo cargar la aplicación. ' + e.message)}</p><button type="button" class="primary" data-a="retry">Reintentar</button></div>`;
    }
  }
  boot();
})();
