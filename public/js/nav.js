import { api } from './net.js';
import { $app, state } from './state.js';
import { esc, narrow, today } from './util.js';
import { render } from './views.js';

// ---------- Navegación por hash (#p/ID) ----------
export const hashId = () => { const m = /^#p\/(.+)$/.exec(location.hash); return m ? m[1] : null; };
export const idFromHref = (h) => { if (/#hoy$/.test(h || '')) return 'hoy'; if (/#perfil$/.test(h || '')) return 'perfil'; const m = /#p\/(.+)$/.exec(h || ''); return m ? m[1] : null; };
export function applyHash() {
  state.today = location.hash === '#hoy';
  state.account = location.hash === '#perfil';
  const id = hashId();
  const ok = id && state.projects.some((p) => p.id === id);
  if (state.sel !== (ok ? id : null)) state.tq = ''; // el filtro de tareas es por proyecto
  state.sel = ok ? id : null;
  if (id && !ok) history.replaceState(null, '', location.pathname + location.search); // hash inválido: cae al Resumen
}
export function clearReveals() { Object.values(state.timers).forEach(clearTimeout); state.timers = {}; state.revealed = {}; }
export function toMain() {
  const m = $app.querySelector('.main');
  if (narrow() && state.sel && m) m.scrollIntoView(); else window.scrollTo(0, 0);
}
export function navigate(id) {
  const sp = id === 'hoy' ? '#hoy' : id === 'perfil' ? '#perfil' : null; // vistas especiales (no son proyectos)
  if (sp ? location.hash === sp : !state.today && !state.account && (hashId() || null) === (id || null)) { state.menu = false; state.acctOpen = false; render(); toMain(); } // mismo destino: no hay hashchange
  else location.hash = sp || (id ? '#p/' + id : '');
}
window.addEventListener('hashchange', () => {
  if (!state.user || !state.loaded) return;
  clearReveals(); state.menu = false; state.acctOpen = false; applyHash(); render(); toMain();
});


export async function refresh() {
  state.projects = await api('GET', 'projects');
  state.loaded = true; applyHash();
  if (state.act && state.act.pid === state.sel) { try { state.act.items = await api('GET', `projects/${state.sel}/activity?limit=50`); } catch { /* el historial es opcional */ } }
  try { state.alerts = await api('GET', 'alerts?today=' + today()); } catch { /* los avisos son opcionales */ }
  render();
}

export async function boot() {
  $app.innerHTML = '<div class="boot" role="status">Cargando…</div>';
  try {
    const me = await api('GET', 'me'); state.user = me.username; state.totp = !!me.totp; state.profile = { firstName: me.firstName, lastName: me.lastName, email: me.email };
    state.meta = await api('GET', 'meta');
    await refresh();
  } catch (e) {
    if (e.status === 401) return; // api() ya mostró el login
    $app.innerHTML = `<div class="boot" role="alert"><p>${esc(e.network ? e.message : 'No se pudo cargar la aplicación. ' + e.message)}</p><button type="button" class="primary" data-a="retry">Reintentar</button></div>`;
  }
}
