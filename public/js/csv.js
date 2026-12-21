// Lector de CSV de accesos (Bitwarden, Chrome, KeePass, 1Password o formato genérico). Todo ocurre en el navegador:
// el archivo nunca se sube entero; solo se envían las filas que el usuario confirma.
export const MAX_ROWS = 200;

// CSV según RFC 4180: comillas, comillas escapadas (""), saltos de línea dentro de campos, BOM y delimitador , ; o tabulación
export function parseCsv(text) {
  let s = String(text == null ? '' : text).replace(/^\uFEFF/, '');
  const first = s.split(/\r?\n/, 1)[0] || '';
  const delim = [',', ';', '\t'].map((d) => [d, first.split(d).length]).sort((a, b) => b[1] - a[1])[0][0];
  const rows = []; let row = [], cur = '', q = false;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (q) {
      if (c === '"') { if (s[i + 1] === '"') { cur += '"'; i++; } else q = false; } else cur += c;
    } else if (c === '"') q = true;
    else if (c === delim) { row.push(cur); cur = ''; }
    else if (c === '\n' || c === '\r') { if (c === '\r' && s[i + 1] === '\n') i++; row.push(cur); rows.push(row); row = []; cur = ''; }
    else cur += c;
  }
  if (cur !== '' || row.length) { row.push(cur); rows.push(row); }
  return rows.filter((r) => r.some((x) => x.trim() !== ''));
}

// Nombres de columna reconocidos (en minúsculas) para cada campo
const COLS = {
  label: ['name', 'title', 'label', 'account', 'nombre', 'etiqueta'],
  host: ['login_uri', 'url', 'uri', 'web site', 'website', 'host', 'sitio', 'servidor'],
  username: ['login_username', 'username', 'user', 'login name', 'login', 'usuario'],
  password: ['login_password', 'password', 'pass', 'contraseña', 'clave'],
  notes: ['notes', 'note', 'comments', 'comment', 'notas'],
  port: ['port', 'puerto'],
  type: ['type', 'tipo'],
};

// Devuelve { items, skipped, error }. credTypes: tipos válidos de la app (el resto cae en «otro»)
export function parseAccessCsv(text, credTypes = []) {
  const rows = parseCsv(text);
  if (rows.length < 2) return { items: [], skipped: 0, error: 'El archivo no tiene filas de datos.' };
  const head = rows[0].map((h) => h.trim().toLowerCase());
  const idx = {};
  for (const [k, names] of Object.entries(COLS)) { const i = head.findIndex((h) => names.includes(h)); if (i >= 0) idx[k] = i; }
  if (idx.password === undefined || (idx.label === undefined && idx.host === undefined && idx.username === undefined)) {
    return { items: [], skipped: 0, error: 'No se reconocen las columnas. Se esperan, por ejemplo: name, url, username, password, notes.' };
  }
  const items = []; let skipped = 0;
  for (const r of rows.slice(1)) {
    const get = (k) => (idx[k] === undefined ? '' : String(r[idx[k]] == null ? '' : r[idx[k]]).trim());
    const o = { label: get('label'), host: get('host'), username: get('username'), password: idx.password === undefined ? '' : String(r[idx.password] || ''), notes: get('notes') };
    if (!o.label) o.label = o.host || o.username;
    if (!o.label) { skipped++; continue; }
    if (get('port')) o.port = get('port');
    const t = get('type').toLowerCase(); if (credTypes.includes(t)) o.type = t;
    items.push(o);
  }
  return { items, skipped, error: null };
}
