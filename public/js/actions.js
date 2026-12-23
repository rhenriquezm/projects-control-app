import { MAX_ROWS, parseAccessCsv } from './csv.js';
import { BR, CR, NEW_FIELDS, PROJECT_FIELDS, REM, TASK_FIELDS, fieldErr, modal } from './forms.js';
import { ico } from './icons.js';
import { boot, clearReveals, navigate, refresh } from './nav.js';
import { MAX_UPLOAD, api, postFile, upload } from './net.js';
import { current, state, tstate } from './state.js';
import { confirmDialog, fail, toast, withBusy } from './ui.js';
import { REVEAL_MS, esc, today } from './util.js';
import { plistItems, render, renderLogin, syncFilters } from './views.js';

// ---------- Acciones (delegación de eventos) ----------
export const proj = () => current();
// Sube varios archivos de uno en uno con barra de progreso; los que fallan se informan sin cortar los demás
export async function uploadFiles(files) {
  if (!files.length || state.uploading) return;
  state.uploading = true;
  const btn = document.querySelector('[data-a="pfup"]'), box = () => document.getElementById('pf-prog');
  const pid = proj().id;
  await withBusy(btn, 'Subiendo…', async () => {
    let ok = 0; const bad = [];
    for (const [i, f] of files.entries()) {
      const label = files.length > 1 ? `(${i + 1}/${files.length}) ${f.name}` : f.name;
      const paint = (pct) => { const b = box(); if (b) b.innerHTML = `<div class="up"><span class="mute">${esc(label)}</span><div class="bar" role="progressbar" aria-label="Subiendo ${esc(f.name)}" aria-valuenow="${pct}" aria-valuemin="0" aria-valuemax="100"><i style="width:${pct}%"></i></div></div>`; };
      if (f.size > MAX_UPLOAD) { bad.push(`${f.name}: supera 10 MB`); continue; }
      paint(0);
      try { await upload(`projects/${pid}/files`, f, paint); ok++; }
      catch (er) { if (er.status === 401) { state.uploading = false; return; } bad.push(`${f.name}: ${er.message}`); }
    }
    state.uploading = false;
    if (ok) await refresh().catch(() => {});
    else { const b = box(); if (b) b.innerHTML = ''; }
    if (ok) toast(ok === 1 ? 'Archivo subido' : ok + ' archivos subidos');
    if (bad.length) toast(bad.length === 1 ? bad[0] : bad.length + ' archivos no se subieron: ' + bad.join(' · '), { type: 'error', ms: 9000 });
  });
  state.uploading = false;
}
export const tOp = async (method, url, body) => { await api(method, `projects/${proj().id}/${url}`, body); await refresh(); };
export const undoToast = (msg, fn) => toast(msg, { ms: 6000, action: { label: 'Deshacer', fn } });
// Abre/cierra el menú de cuenta sin re-render (solo DOM + estado)
export function setAcct(open) {
  state.acctOpen = open;
  const b = document.getElementById('acct-btn'), m = document.getElementById('acct-menu');
  if (b) b.setAttribute('aria-expanded', open); if (m) m.hidden = !open;
}
export const actions = {
  newp() {
    modal('Nuevo proyecto', NEW_FIELDS(), { status: 'idea' }, async (v) => { const np = await api('POST', 'projects', v); await refresh(); navigate(np.id); },
      { extra: '<div class="help">El resto de los datos (descripción, URLs, notas) se completan con «Editar».</div>' });
  },
  menu() { state.menu = !state.menu; render(); },
  // Panel de filtros y menú de cuenta: se alternan sin re-render para no perder el foco
  filt(el) { state.filtersOpen = !state.filtersOpen; el.setAttribute('aria-expanded', state.filtersOpen); document.getElementById('filters-panel').hidden = !state.filtersOpen; },
  fclear() {
    state.fs = state.fc = state.ft = ''; ['f-status', 'f-client', 'f-tag'].forEach((id) => { const s = document.getElementById(id); if (s) s.value = ''; });
    document.getElementById('plist-items').innerHTML = plistItems(); syncFilters(); document.getElementById('f-status').focus();
  },
  acct(el) { setAcct(!state.acctOpen); if (state.acctOpen) document.querySelector('#acct-menu [role="menuitem"]').focus(); },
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
  profile() {
    const pr = state.profile || {};
    modal('Editar perfil', [
      { k: 'firstName', l: 'Nombre', ac: 'given-name' },
      { k: 'lastName', l: 'Apellido', ac: 'family-name' },
      { k: 'email', l: 'Correo', t: 'email', ac: 'email' }], pr, async (v) => {
      let me;
      try { me = await api('PUT', 'me', { firstName: v.firstName, lastName: v.lastName, email: v.email }); }
      catch (e) { if (e.status === 400) e.field = 'email'; throw e; }
      state.profile = { firstName: me.firstName, lastName: me.lastName, email: me.email }; render(); toast('Perfil actualizado');
    });
  },
  // Verificación en dos pasos (TOTP)
  sec() {
    if (state.totp) {
      return modal('Desactivar la verificación en dos pasos', [
        { k: 'password', l: 'Contraseña de tu cuenta', t: 'password', ac: 'current-password', req: true },
        { k: 'code', l: 'Código de la app o de recuperación', req: true, ac: 'one-time-code' }], {}, async (v) => {
        try { await api('POST', 'totp/disable', v); } catch (e) { e.field = e.status === 401 && /contraseña/i.test(e.message) ? 'password' : 'code'; throw e; }
        state.totp = false; render(); toast('Verificación en dos pasos desactivada');
      }, { extra: '<div class="help">Está activada: al ingresar se pide un código además de la contraseña. Para desactivarla, confirma con tu contraseña y un código.</div>' });
    }
    modal('Activar la verificación en dos pasos', [{ k: 'password', l: 'Contraseña de tu cuenta', t: 'password', ac: 'current-password', req: true }], {}, async (v) => {
      let r;
      try { r = await api('POST', 'totp/setup', v); } catch (e) { if (e.status === 401) e.field = 'password'; throw e; }
      setTimeout(() => actions.sec2(r), 0);
    }, { extra: '<div class="help">Necesitas una app de autenticación (Google Authenticator, Authy, 1Password…). Al activarla se cerrarán las demás sesiones abiertas.</div>' });
  },
  sec2(r) {
    modal('Agrega la clave en tu app', [{ k: 'code', l: 'Código de 6 dígitos de la app', req: true, ac: 'one-time-code' }], {}, async (v) => {
      let res;
      try { res = await api('POST', 'totp/enable', v); } catch (e) { e.field = 'code'; throw e; }
      state.totp = true; render();
      setTimeout(() => actions.sec3(res.recoveryCodes), 0);
    }, { extra: `<p class="mute">En tu app elige «ingresar una clave de configuración» y escribe esta clave (tipo basado en tiempo, 6 dígitos, SHA-1, 30 s):</p><p class="mono secret" aria-label="Clave de configuración">${esc(r.secret)}</p><p class="mute">Luego escribe abajo el código que muestre la app para confirmar.</p>` });
  },
  sec3(codes) {
    modal('Guarda tus códigos de recuperación', [], {}, async () => {}, { extra: `<p class="mute">Cada código sirve una sola vez si pierdes tu teléfono. Guárdalos en un lugar seguro: <b>no se volverán a mostrar</b>.</p><pre class="mono codes">${codes.map((c) => esc(c.replace(/(.{4})(.{4})(.{4})/, '$1-$2-$3'))).join('\n')}</pre>` });
  },
  async logout(el) {
    await withBusy(el, 'Saliendo…', async () => {
      try { await api('POST', 'logout'); } catch (e) { return fail(e); }
      state.user = null; clearReveals(); history.replaceState(null, '', location.pathname + location.search); renderLogin();
    });
  },
  editp() { const p = proj(); modal('Editar proyecto', PROJECT_FIELDS(), { ...p, tags: (p.tags || []).join(', ') }, async (v) => { await api('PUT', 'projects/' + p.id, v); await refresh(); }); },
  async delp(el) {
    const p = proj();
    if (!(await confirmDialog({ title: `¿Eliminar «${p.name}»?`, message: 'Se eliminarán también sus tareas, ramas y accesos guardados. No se puede deshacer.', confirmText: 'Eliminar proyecto' }))) return;
    await withBusy(el, 'Eliminando…', async () => {
      try { await api('DELETE', 'projects/' + p.id); history.replaceState(null, '', location.pathname + location.search); await refresh(); toast('Proyecto eliminado'); } catch (e) { fail(e); }
    });
  },
  // Tareas
  addtask() { modal('Nueva tarea', TASK_FIELDS(false), { priority: '0' }, (v) => tOp('POST', 'tasks', { ...v, status: 'todo' })); },
  addsub(el) { const t = proj().tasks.find((x) => x.id === el.dataset.i); modal('Nueva subtarea de «' + t.text + '»', TASK_FIELDS(false), { priority: '0' }, (v) => tOp('POST', 'tasks', { ...v, status: 'todo', parentId: t.id })); },
  et(el) {
    const t = proj().tasks.find((x) => x.id === el.dataset.i);
    modal('Editar tarea', TASK_FIELDS(true), { text: t.text, status: tstate(t), priority: String(t.priority || 0), dueDate: t.dueDate || '' }, (v) => tOp('PUT', 'tasks/' + t.id, v));
  },
  async dt(el) {
    const p = proj(), t = p.tasks.find((x) => x.id === el.dataset.i); if (!t) return;
    await withBusy(el, null, async () => {
      try { await tOp('DELETE', 'tasks/' + t.id); } catch (e) { return fail(e); }
      const kids = p.tasks.filter((x) => x.parentId === t.id), data = (x, extra = {}) => ({ text: x.text, status: tstate(x), priority: x.priority || 0, dueDate: x.dueDate || '', ...extra });
      undoToast(kids.length ? `Tarea quitada con ${kids.length} subtarea${kids.length === 1 ? '' : 's'}` : 'Tarea quitada', async () => {
        const np = await api('POST', `projects/${p.id}/tasks`, data(t, t.parentId ? { parentId: t.parentId } : {}));
        const nid = np.tasks[np.tasks.length - 1].id;
        for (const k of kids) await api('POST', `projects/${p.id}/tasks`, data(k, { parentId: nid }));
        await refresh(); toast('Tarea restaurada (al final de su grupo)');
      });
    });
  },
  // Documentos del proyecto
  pfup(el) { const inp = document.getElementById('pf-input'); if (inp) inp.click(); },
  async pfdel(el) {
    const p = proj(), f = (p.files || []).find((x) => x.id === el.dataset.i); if (!f) return;
    if (!(await confirmDialog({ title: `¿Quitar «${f.name}»?`, message: 'El archivo se borrará del servidor. No se puede deshacer.', confirmText: 'Quitar archivo' }))) return;
    await withBusy(el, null, async () => { try { await tOp('DELETE', 'files/' + f.id); toast('Archivo quitado'); } catch (e) { fail(e); } });
  },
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
  // Importar accesos desde un CSV (se lee en el navegador; el servidor solo recibe las filas confirmadas)
  impcsv() {
    const p = proj(); let rows = [];
    modal('Importar accesos desde CSV', [], {}, async () => {
      if (!rows.length) throw new Error('Elige un archivo CSV con al menos un acceso.');
      await api('POST', `projects/${p.id}/credentials/import`, { items: rows });
      await refresh(); toast(`${rows.length} acceso${rows.length === 1 ? '' : 's'} importado${rows.length === 1 ? '' : 's'}`);
    }, { extra: `<label for="csv-file">Archivo CSV</label><input type="file" id="csv-file" accept=".csv,text/csv,text/plain">
      <div id="csv-prev" class="help" aria-live="polite">Acepta exportaciones de Bitwarden, Chrome, KeePass y 1Password, o columnas name, url, username, password, notes.</div>
      <div class="help"><b>Ojo:</b> el CSV contiene contraseñas en claro. Bórralo de tu equipo cuando termines. La app las guarda cifradas.</div>` });
    document.getElementById('csv-file').addEventListener('change', async (e) => {
      const f = e.target.files[0], prev = document.getElementById('csv-prev'); rows = [];
      if (!f) return;
      if (f.size > 1000000) { prev.textContent = 'El archivo supera 1 MB.'; return; }
      const r = parseAccessCsv(await f.text(), state.meta.credTypes);
      if (r.error) { prev.textContent = r.error; return; }
      if (r.items.length > MAX_ROWS) { prev.textContent = `El archivo tiene ${r.items.length} accesos; el máximo por importación es ${MAX_ROWS}. Divídelo en partes.`; return; }
      rows = r.items;
      prev.innerHTML = `<b>${rows.length} acceso${rows.length === 1 ? '' : 's'}</b> listos para importar${r.skipped ? ` (${r.skipped} fila${r.skipped === 1 ? '' : 's'} sin datos omitida${r.skipped === 1 ? '' : 's'})` : ''}, ${rows.filter((x) => x.password).length} con contraseña (no se muestran):<ul class="csvprev">${rows.slice(0, 5).map((x) => `<li>${esc(x.label)}${x.host ? ' — ' + esc(x.host) : ''}${x.username ? ' · ' + esc(x.username) : ''}</li>`).join('')}${rows.length > 5 ? `<li>…y ${rows.length - 5} más</li>` : ''}</ul>`;
    });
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
  backup() {
    modal('Exportar respaldo', [
      { k: 'password', l: 'Contraseña de tu cuenta', t: 'password', ac: 'current-password', req: true },
      { k: 'passphrase', l: 'Clave del respaldo', t: 'password', ac: 'new-password', req: true, h: 'Mínimo 10 caracteres. Cifra todo el archivo; guárdala aparte: sin ella no se puede abrir.' },
      { k: 'repeat', l: 'Repetir clave del respaldo', t: 'password', ac: 'new-password', req: true }], {}, async (v) => {
      if (v.passphrase.length < 10) throw fieldErr('La clave del respaldo debe tener al menos 10 caracteres.', 'passphrase');
      if (v.passphrase !== v.repeat) throw fieldErr('Las claves no coinciden.', 'repeat');
      let r;
      try { r = await postFile('backup', { password: v.password, passphrase: v.passphrase }); }
      catch (e) { if (e.status === 401) e.field = 'password'; throw e; }
      const a = document.createElement('a'); a.href = URL.createObjectURL(r.blob); a.download = r.filename; document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 10000);
      toast('Respaldo descargado');
      try { state.alerts = await api('GET', 'alerts?today=' + today()); render(); } catch { /* opcional */ }
    }, { extra: '<div class="help">Incluye proyectos, tareas, ramas y accesos (las contraseñas siguen cifradas con la clave del servidor). No incluye los documentos adjuntos: cópialos aparte.</div>' });
  },
  // Vencimientos
  addrem() { modal('Nuevo vencimiento', REM, { kind: 'dominio', notifyDays: 30 }, (v) => tOp('POST', 'reminders', v)); },
  erem(el) { const r = proj().reminders.find((x) => x.id === el.dataset.i); modal('Editar vencimiento', REM, r, (v) => tOp('PUT', 'reminders/' + r.id, v)); },
  async drem(el) {
    const r = proj().reminders.find((x) => x.id === el.dataset.i); if (!r) return;
    if (!(await confirmDialog({ title: '¿Quitar este vencimiento?', message: `Se quitará «${r.label}».`, confirmText: 'Quitar' }))) return;
    try { await tOp('DELETE', 'reminders/' + r.id); toast('Vencimiento quitado'); } catch (e) { fail(e); }
  },
  async renrem(el) {
    const r = proj().reminders.find((x) => x.id === el.dataset.i); if (!r) return;
    const d = new Date(r.dueDate + 'T00:00:00Z'); d.setUTCFullYear(d.getUTCFullYear() + 1);
    await withBusy(el, null, async () => { try { await tOp('PUT', 'reminders/' + r.id, { dueDate: d.toISOString().slice(0, 10) }); toast('Vencimiento movido un año'); } catch (e) { fail(e); } });
  },
  async chk(el) {
    const p = proj();
    await withBusy(el, 'Comprobando…', async () => {
      try { await api('POST', `projects/${p.id}/check`, { target: el.dataset.t }); await refresh(); } catch (e) { fail(e); }
    });
  },
  async ghinfo(el) {
    const p = proj();
    await withBusy(el, 'Consultando…', async () => {
      try { state.gh = { pid: p.id, info: await api('GET', `projects/${p.id}/github`) }; render(); } catch (e) { fail(e); }
    });
  },
  async act(el) {
    await withBusy(el, 'Cargando…', async () => {
      try { state.act = { pid: proj().id, items: await api('GET', `projects/${proj().id}/activity?limit=50`) }; render(); } catch (e) { fail(e); }
    });
  },
  async rot(el) {
    const p = proj(), c = p.credentials.find((x) => x.id === el.dataset.i); if (!c) return;
    await withBusy(el, null, async () => {
      try { await api('POST', `projects/${p.id}/credentials/${c.id}/rotated`); await refresh(); toast('Marcada como rotada hoy'); } catch (e) { fail(e); }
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
export function hideSecret(id) { clearTimeout(state.timers[id]); delete state.timers[id]; delete state.revealed[id]; }
