export const $app = document.getElementById('app');
export const state = { user: null, projects: [], sel: null, meta: { statuses: [], credTypes: [] }, revealed: {}, timers: {}, q: '', tq: '', menu: false, doneCollapsed: false, loaded: false };
// ---------- Estado derivado ----------
export const current = () => state.projects.find((p) => p.id === state.sel);
export const tstate = (t) => t.status || (t.done ? 'done' : 'todo');
export const progressOf = (p) => (p.tasks && p.tasks.length ? Math.round(100 * p.tasks.filter((t) => tstate(t) === 'done').length / p.tasks.length) : p.progress || 0);
export const norm = (s) => String(s).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
