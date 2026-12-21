import { BR, CR, NEW_FIELDS, PROJECT_FIELDS, fieldErr, modal } from './forms.js';
import { ico } from './icons.js';
import { boot, clearReveals, navigate, refresh } from './nav.js';
import { MAX_UPLOAD, api, upload } from './net.js';
import { current, state, tstate } from './state.js';
import { confirmDialog, fail, toast, withBusy } from './ui.js';
import { REVEAL_MS, esc } from './util.js';
import { render, renderLogin } from './views.js';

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
export const actions = {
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
