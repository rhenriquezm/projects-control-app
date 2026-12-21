import { api } from './net.js';

export const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const safeUrl = (u) => (/^https?:\/\//i.test(u || '') ? u : '');
// Escapa el texto y convierte las URL http(s) en enlaces (el resto nunca se interpreta como HTML)
export function linkify(text) {
  return String(text == null ? '' : text).split(/(https?:\/\/[^\s<>"']+)/gi).map((part, i) => {
    if (i % 2 === 0) return esc(part);
    const m = part.match(/^(.*?)([.,;:!?)\]]*)$/), url = m[1];
    return `<a href="${esc(url)}" target="_blank" rel="noopener noreferrer">${esc(url)}</a>${esc(m[2])}`;
  }).join('');
}
export const LABEL = { todo: 'Por hacer', doing: 'En curso', done: 'Hecho', idea: 'Idea', desarrollo: 'En desarrollo', pausado: 'Pausado', produccion: 'En producción', terminado: 'Terminado',
  '0': 'Sin prioridad', '1': 'Baja', '2': 'Media', '3': 'Alta', '': 'Proyecto en blanco', 'sitio-web': 'Sitio web', 'api-backend': 'API / backend', mantenimiento: 'Mantenimiento', dominio: 'Dominio', ssl: 'SSL', hosting: 'Hosting', licencia: 'Licencia',
  servidor: 'Servidor', ssh: 'SSH', ftp: 'FTP', panel: 'Panel', base_datos: 'Base de datos', usuario: 'Usuario', api: 'API', otro: 'Otro' };
export const BR_CLS = { 'activa': 'br-activa', 'en revisión': 'br-revision', 'mergeada': 'br-mergeada', 'abandonada': 'br-abandonada', 'eliminada': 'br-eliminada' };
export const REVEAL_MS = 60000;
// Fecha local YYYY-MM-DD (los vencimientos y avisos se calculan con el día del usuario, no el del servidor)
export const today = () => { const d = new Date(), z = (n) => String(n).padStart(2, '0'); return `${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())}`; };
export const narrow = () => window.matchMedia('(max-width:860px)').matches;
