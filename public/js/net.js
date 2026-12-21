import { state } from './state.js';
import { closeAllLayers } from './ui.js';
import { renderLogin } from './views.js';

// ---------- Red ----------
export async function api(method, url, body) {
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
  if (res.status === 401 && data.error === 'No autenticado') { // sesión vencida (otros 401, como una contraseña incorrecta, se informan en su formulario)
    state.user = null; closeAllLayers(); renderLogin();
    const err = new Error('Sesión expirada'); err.status = 401; throw err;
  }
  if (!res.ok) { const err = new Error(data.error || 'Error ' + res.status); err.status = res.status; if (data.expired) err.expired = true; throw err; }
  return data;
}

// Petición POST cuya respuesta es un archivo (respaldo): devuelve { blob, filename }
export async function postFile(url, body) {
  let res;
  try {
    res = await fetch('api/' + url, { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'projects-app' }, body: JSON.stringify(body) });
  } catch (e) { const err = new Error('No se pudo conectar con el servidor. Revisa tu conexión e inténtalo de nuevo.'); err.network = true; throw err; }
  if (!res.ok) {
    const data = await res.json().catch(() => ({}));
    if (res.status === 401 && data.error === 'No autenticado') { state.user = null; closeAllLayers(); renderLogin(); }
    const err = new Error(data.error || 'Error ' + res.status); err.status = res.status; throw err;
  }
  const m = /filename="([^"]+)"/.exec(res.headers.get('Content-Disposition') || '');
  return { blob: await res.blob(), filename: m ? m[1] : 'respaldo.pcbackup' };
}

// Sube un archivo como cuerpo crudo (el nombre va en la URL). XHR en vez de fetch para informar el progreso.
export function upload(url, file, onProgress) {
  return new Promise((resolve, reject) => {
    const x = new XMLHttpRequest();
    x.open('POST', 'api/' + url + '?name=' + encodeURIComponent(file.name));
    x.setRequestHeader('Content-Type', 'application/octet-stream');
    x.setRequestHeader('X-Requested-With', 'projects-app');
    if (onProgress) x.upload.onprogress = (e) => { if (e.lengthComputable) onProgress(Math.round(100 * e.loaded / e.total)); };
    x.onerror = x.ontimeout = () => { const err = new Error('No se pudo conectar con el servidor. Revisa tu conexión e inténtalo de nuevo.'); err.network = true; reject(err); };
    x.onload = () => {
      let data = {}; try { data = JSON.parse(x.responseText); } catch (e) { /* respuesta sin JSON */ }
      if (x.status === 401) { state.user = null; closeAllLayers(); renderLogin(); const err = new Error('Sesión expirada'); err.status = 401; return reject(err); }
      if (x.status < 200 || x.status >= 300) { const err = new Error(data.error || 'Error ' + x.status); err.status = x.status; return reject(err); }
      resolve(data);
    };
    x.send(file);
  });
}
export const fmtSize = (n) => (n < 1024 ? n + ' B' : n < 1048576 ? Math.round(n / 1024) + ' KB' : (n / 1048576).toFixed(1).replace('.0', '') + ' MB');
export const MAX_UPLOAD = 10 * 1024 * 1024;
