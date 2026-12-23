export const $app = document.getElementById('app');
export const state = { user: null, projects: [], sel: null, meta: { statuses: [], credTypes: [] }, revealed: {}, timers: {}, q: '', tq: '', menu: false, doneCollapsed: false, loaded: false, today: false, fs: '', fc: '', ft: '', filtersOpen: false, acctOpen: false, totp: false };
// ---------- Estado derivado ----------
export const current = () => state.projects.find((p) => p.id === state.sel);
export const tstate = (t) => t.status || (t.done ? 'done' : 'todo');
// Las subtareas no cuentan en el avance: solo las tareas principales
export const tops = (p) => (p.tasks || []).filter((t) => !t.parentId);
export const progressOf = (p) => { const ts = tops(p); return ts.length ? Math.round(100 * ts.filter((t) => tstate(t) === 'done').length / ts.length) : p.progress || 0; };
export const norm = (s) => String(s).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
