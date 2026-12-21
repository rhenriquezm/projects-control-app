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
  servidor: 'Servidor', ssh: 'SSH', ftp: 'FTP', panel: 'Panel', base_datos: 'Base de datos', usuario: 'Usuario', api: 'API', otro: 'Otro' };
export const BR_CLS = { 'activa': 'br-activa', 'en revisión': 'br-revision', 'mergeada': 'br-mergeada', 'abandonada': 'br-abandonada', 'eliminada': 'br-eliminada' };
export const REVEAL_MS = 60000;
export const narrow = () => window.matchMedia('(max-width:860px)').matches;
