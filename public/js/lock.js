import { clearReveals } from './nav.js';
import { api } from './net.js';
import { state } from './state.js';
import { closeAllLayers, toast } from './ui.js';
import { renderLogin } from './views.js';

// Bloqueo por inactividad: cierra la sesión de verdad (no solo oculta la pantalla, porque la cookie seguiría válida).
// Minutos configurables con localStorage['pca-idle-min'] (1 a 240; por defecto 15).
const minutes = () => { const v = parseInt(localStorage.getItem('pca-idle-min'), 10); return v >= 1 && v <= 240 ? v : 15; };
let last = Date.now();
const bump = () => { last = Date.now(); };
for (const ev of ['mousemove', 'keydown', 'click', 'touchstart', 'scroll', 'wheel']) document.addEventListener(ev, bump, { passive: true, capture: true });

// Con el reloj de pared, una laptop que durmió también se bloquea al despertar
setInterval(async () => {
  if (!state.user || state.uploading || Date.now() - last < minutes() * 60000) return;
  try { await api('POST', 'logout'); } catch { /* si no hay red, igual se limpia la pantalla */ }
  state.user = null; state.projects = []; state.act = null; state.gh = null; state.alerts = []; state.loaded = false;
  clearReveals(); closeAllLayers(); history.replaceState(null, '', location.pathname + location.search); renderLogin();
  toast('Sesión cerrada por inactividad');
}, 15000);
