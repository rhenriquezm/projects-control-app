// Almacenamiento en MySQL 8 / MariaDB. Misma interfaz async que store-json.
// Todas las consultas son parametrizadas; los nombres de tabla/columna salen de la lista fija KINDS.
const db = require('./db');

const iso = (d) => (d instanceof Date ? d : new Date(d)).toISOString();

const KINDS = {
  tasks: {
    table: 'tasks', cols: ['text', 'status', 'parent_id', 'due_date', 'priority'],
    row: (i) => [i.text, i.status, i.parentId || null, i.dueDate || null, i.priority || 0],
    from: (r) => ({ id: r.id, text: r.text, status: r.status, done: r.status === 'done', parentId: r.parent_id || null, dueDate: r.due_date || '', priority: Number(r.priority) || 0 }),
  },
  branches: {
    table: 'branches', cols: ['name', 'status', 'note'],
    row: (i) => [i.name, i.status, i.note],
    from: (r) => ({ id: r.id, name: r.name, status: r.status, note: r.note }),
  },
  reminders: {
    table: 'reminders', cols: ['kind', 'label', 'due_date', 'notify_days', 'notes'],
    row: (i) => [i.kind, i.label, i.dueDate, i.notifyDays, i.notes],
    from: (r) => ({ id: r.id, kind: r.kind, label: r.label, dueDate: r.due_date, notifyDays: Number(r.notify_days), notes: r.notes }),
  },
  credentials: {
    table: 'credentials', cols: ['type', 'label', 'host', 'port', 'username', 'secret', 'notes', 'rotated_at', 'reveal_count', 'last_revealed_at'],
    row: (i) => [i.type, i.label, i.host, i.port, i.username, i.secret, i.notes, i.rotatedAt ? new Date(i.rotatedAt) : null, i.revealCount || 0, i.lastRevealedAt ? new Date(i.lastRevealedAt) : null],
    from: (r) => ({ id: r.id, type: r.type, label: r.label, host: r.host, port: r.port, username: r.username, secret: r.secret, notes: r.notes,
      rotatedAt: r.rotated_at ? iso(r.rotated_at) : null, revealCount: Number(r.reveal_count) || 0, lastRevealedAt: r.last_revealed_at ? iso(r.last_revealed_at) : null }),
  },
};
const fileFrom = (r) => ({ id: r.id, name: r.name, stored: r.disk_key, size: Number(r.size), createdAt: iso(r.created_at) });
const parseList = (v) => { try { const a = JSON.parse(v); return Array.isArray(a) ? a.map(String) : []; } catch { return []; } };
const userFrom = (r) => (r ? { id: r.id, username: r.username, hash: r.password_hash, firstName: r.first_name || '', lastName: r.last_name || '', email: r.email || '', totpSecret: r.totp_secret || '', totpEnabled: !!r.totp_enabled, totpLastStep: Number(r.totp_last_step) || 0,
  totpFailCount: Number(r.totp_fail_count) || 0, totpLockedUntil: r.totp_locked_until ? new Date(r.totp_locked_until).getTime() : null, recoveryHashes: parseList(r.recovery_hashes) } : null);
const kindOf = (k) => { if (!KINDS[k]) throw new Error('kind inválido'); return KINDS[k]; };

const parseTags = (v) => { try { const a = JSON.parse(v); return Array.isArray(a) ? a.map(String) : []; } catch { return []; } };
const projectFromRow = (r) => ({
  id: r.id, name: r.name, description: r.description, status: r.status, progress: r.progress,
  repoUrl: r.repo_url, prodUrl: r.prod_url, stagingUrl: r.staging_url, notes: r.notes, client: r.client || '', tags: parseTags(r.tags),
  tasks: [], branches: [], credentials: [], reminders: [], files: [], urlChecks: {}, createdAt: iso(r.created_at), updatedAt: iso(r.updated_at),
});

async function loadProjects(where, params) {
  const p = db.pool;
  const [rows] = await p.query('SELECT * FROM projects' + where + ' ORDER BY created_at, id', params);
  const byId = new Map(rows.map((r) => [r.id, projectFromRow(r)]));
  if (!byId.size) return [];
  const ids = [...byId.keys()];
  for (const kind of Object.keys(KINDS)) {
    const k = KINDS[kind];
    const [items] = await p.query('SELECT * FROM ' + k.table + ' WHERE project_id IN (?) ORDER BY project_id, position, id', [ids]);
    for (const r of items) byId.get(r.project_id)[kind].push(k.from(r));
  }
  const [checks] = await p.query('SELECT * FROM url_checks WHERE project_id IN (?)', [ids]);
  for (const r of checks) byId.get(r.project_id).urlChecks[r.target] = { code: r.http_code, ms: r.ms, errorKind: r.error_kind, sslExpires: r.ssl_expires, checkedAt: iso(r.checked_at) };
  // Archivos adjuntos (solo metadatos: la clave en disco `stored` se quita antes de responder al cliente)
  for (const proj of byId.values()) proj.files = [];
  const [files] = await p.query('SELECT * FROM project_files WHERE project_id IN (?) ORDER BY created_at, id', [ids]);
  for (const r of files) byId.get(r.project_id).files.push(fileFrom(r));
  return [...byId.values()];
}

async function tx(fn) {
  const conn = await db.pool.getConnection();
  try {
    await conn.beginTransaction();
    const r = await fn(conn);
    await conn.commit();
    return r;
  } catch (e) {
    await conn.rollback().catch(() => {});
    throw e;
  } finally { conn.release(); }
}

// Bloquea la fila del proyecto: serializa los cambios concurrentes entre procesos
async function lock(conn, pid) {
  const [r] = await conn.query('SELECT id FROM projects WHERE id = ? FOR UPDATE', [pid]);
  return r.length > 0;
}
const touch = (conn, pid) => conn.query('UPDATE projects SET updated_at = ? WHERE id = ?', [new Date(), pid]);
const nextPos = async (conn, table, pid) => {
  const [[r]] = await conn.query('SELECT COALESCE(MAX(position), 0) + 1 AS n FROM ' + table + ' WHERE project_id = ?', [pid]);
  return r.n;
};
const insertChild = async (conn, kind, pid, item) => {
  const k = kindOf(kind);
  const pos = await nextPos(conn, k.table, pid);
  await conn.query('INSERT INTO ' + k.table + ' (id, project_id, position, ' + k.cols.join(', ') + ') VALUES (?)', [[item.id, pid, pos, ...k.row(item)]]);
};

async function afterChange(pid, extra) {
  const [project] = await loadProjects(' WHERE id = ?', [pid]);
  return { code: 'ok', project, ...extra };
}

module.exports = {
  mode: 'mysql',
  init: db.init,
  close: db.close,

  async countUsers() { const [[r]] = await db.pool.query('SELECT COUNT(*) AS n FROM users'); return Number(r.n); },
  async findUserByName(username) {
    const [r] = await db.pool.query('SELECT * FROM users WHERE username = ?', [username]);
    return userFrom(r[0]);
  },
  async findUserById(uid) {
    const [r] = await db.pool.query('SELECT * FROM users WHERE id = ?', [uid]);
    return userFrom(r[0]);
  },

  // Segundo factor (TOTP). totpLockedUntil se expone en milisegundos (o null).
  async totpSetup(uid, encSecret) {
    const [r] = await db.pool.query('UPDATE users SET totp_secret = ?, totp_enabled = 0 WHERE id = ?', [encSecret, uid]);
    return r.affectedRows > 0;
  },
  async totpEnable(uid, recoveryHashes, step) {
    const [r] = await db.pool.query('UPDATE users SET totp_enabled = 1, recovery_hashes = ?, totp_last_step = ?, totp_fail_count = 0, totp_locked_until = NULL WHERE id = ? AND totp_secret IS NOT NULL', [JSON.stringify(recoveryHashes), step, uid]);
    return r.affectedRows > 0;
  },
  async totpDisable(uid) {
    const [r] = await db.pool.query('UPDATE users SET totp_secret = NULL, totp_enabled = 0, totp_last_step = 0, totp_fail_count = 0, totp_locked_until = NULL, recovery_hashes = NULL WHERE id = ?', [uid]);
    return r.affectedRows > 0;
  },
  // Acepta el paso solo si es mayor al último usado: la comparación y la escritura son una sola sentencia atómica
  async totpAccept(uid, step) {
    const [r] = await db.pool.query('UPDATE users SET totp_last_step = ?, totp_fail_count = 0, totp_locked_until = NULL WHERE id = ? AND totp_last_step < ?', [step, uid, step]);
    return r.affectedRows > 0;
  },
  // Cuenta un fallo y, al llegar al máximo, bloquea (en un UPDATE el orden de las asignaciones importa: primero el bloqueo, con el contador anterior)
  async totpFail(uid, maxFails, lockMs) {
    await db.pool.query('UPDATE users SET totp_locked_until = IF(totp_fail_count + 1 >= ?, ?, totp_locked_until), totp_fail_count = totp_fail_count + 1 WHERE id = ?', [maxFails, new Date(Date.now() + lockMs), uid]);
  },
  async totpReset(uid) { await db.pool.query('UPDATE users SET totp_fail_count = 0, totp_locked_until = NULL WHERE id = ?', [uid]); },
  // Consume un código de recuperación (un solo uso) de forma atómica
  async useRecovery(uid, hash) {
    return tx(async (conn) => {
      const [r] = await conn.query('SELECT recovery_hashes FROM users WHERE id = ? FOR UPDATE', [uid]);
      if (!r.length) return false;
      const list = parseList(r[0].recovery_hashes), i = list.indexOf(hash);
      if (i < 0) return false;
      list.splice(i, 1);
      await conn.query('UPDATE users SET recovery_hashes = ? WHERE id = ?', [JSON.stringify(list), uid]);
      return true;
    });
  },
  async createUser(u) {
    await db.pool.query('INSERT INTO users (id, username, password_hash, created_at) VALUES (?)', [[u.id, u.username, u.hash, new Date()]]);
  },
  async updateUserProfile(uid, p) {
    const [r] = await db.pool.query('UPDATE users SET first_name = ?, last_name = ?, email = ? WHERE id = ?', [p.firstName, p.lastName, p.email, uid]);
    return r.affectedRows > 0;
  },
  async updateUserHash(uid, hash) {
    const [r] = await db.pool.query('UPDATE users SET password_hash = ? WHERE id = ?', [hash, uid]);
    return r.affectedRows > 0;
  },
  async upsertUser(u) {
    const [r] = await db.pool.query('UPDATE users SET password_hash = ? WHERE username = ?', [u.hash, u.username]);
    if (r.affectedRows > 0) return 'updated';
    await this.createUser(u);
    return 'created';
  },

  async listProjects() { return loadProjects('', []); },
  async getProject(pid) { return (await loadProjects(' WHERE id = ?', [pid]))[0] || null; },
  // Crea el proyecto y, en la misma transacción, los hijos que traiga (p. ej. los de una plantilla)
  async createProject(p) {
    await tx(async (conn) => {
      await conn.query(
        'INSERT INTO projects (id, name, description, status, progress, repo_url, prod_url, staging_url, notes, client, tags, created_at, updated_at) VALUES (?)',
        [[p.id, p.name, p.description, p.status, p.progress, p.repoUrl, p.prodUrl, p.stagingUrl, p.notes, p.client || '', JSON.stringify(p.tags || []), new Date(p.createdAt), new Date(p.updatedAt)]]);
      for (const kind of Object.keys(KINDS)) for (const item of p[kind] || []) await insertChild(conn, kind, p.id, item);
    });
    return p;
  },

  async updateProject(pid, fn) {
    const code = await tx(async (conn) => {
      const [rows] = await conn.query('SELECT * FROM projects WHERE id = ? FOR UPDATE', [pid]);
      if (!rows.length) return 'noproject';
      const c = projectFromRow(rows[0]);
      if (fn(c) === false) return 'aborted';
      await conn.query(
        'UPDATE projects SET name = ?, description = ?, status = ?, progress = ?, repo_url = ?, prod_url = ?, staging_url = ?, notes = ?, client = ?, tags = ?, updated_at = ? WHERE id = ?',
        [c.name, c.description, c.status, c.progress, c.repoUrl, c.prodUrl, c.stagingUrl, c.notes, c.client || '', JSON.stringify(c.tags || []), new Date(), pid]);
      return 'ok';
    });
    return code === 'ok' ? afterChange(pid) : { code };
  },
  async deleteProject(pid) {
    const [r] = await db.pool.query('DELETE FROM projects WHERE id = ?', [pid]);
    return { code: r.affectedRows ? 'ok' : 'noproject' };
  },

  async addChild(pid, kind, item, limit) {
    const k = kindOf(kind);
    const code = await tx(async (conn) => {
      if (!(await lock(conn, pid))) return 'noproject';
      if (limit) {
        const [[c]] = await conn.query('SELECT COUNT(*) AS n FROM ' + k.table + ' WHERE project_id = ?', [pid]);
        if (Number(c.n) >= limit) return 'limit';
      }
      await insertChild(conn, kind, pid, item);
      await touch(conn, pid);
      return 'ok';
    });
    return code === 'ok' ? afterChange(pid, { item }) : { code };
  },
  // Agrega varios elementos en una sola transacción: o entran todos o ninguno
  async addChildren(pid, kind, items, limit) {
    const code = await tx(async (conn) => {
      if (!(await lock(conn, pid))) return 'noproject';
      if (limit) { const [[n]] = await conn.query('SELECT COUNT(*) AS n FROM ' + kindOf(kind).table + ' WHERE project_id = ?', [pid]); if (Number(n.n) + items.length > limit) return 'limit'; }
      for (const item of items) await insertChild(conn, kind, pid, item);
      await touch(conn, pid);
      return 'ok';
    });
    return code === 'ok' ? afterChange(pid) : { code };
  },
  async updateChild(pid, kind, iid, fn) {
    const k = kindOf(kind);
    let item;
    const code = await tx(async (conn) => {
      if (!(await lock(conn, pid))) return 'noproject';
      const [rows] = await conn.query('SELECT * FROM ' + k.table + ' WHERE id = ? AND project_id = ? FOR UPDATE', [iid, pid]);
      if (!rows.length) return 'noitem';
      item = k.from(rows[0]);
      if (fn(item) === false) return 'aborted';
      await conn.query('UPDATE ' + k.table + ' SET ' + k.cols.map((c) => c + ' = ?').join(', ') + ' WHERE id = ? AND project_id = ?', [...k.row(item), iid, pid]);
      await touch(conn, pid);
      return 'ok';
    });
    return code === 'ok' ? afterChange(pid, { item }) : { code };
  },
  async deleteChild(pid, kind, iid, touchProject = true) {
    const k = kindOf(kind);
    const code = await tx(async (conn) => {
      if (!(await lock(conn, pid))) return 'noproject';
      await conn.query('DELETE FROM ' + k.table + ' WHERE id = ? AND project_id = ?', [iid, pid]);
      if (touchProject) await touch(conn, pid);
      return 'ok';
    });
    return code === 'ok' ? afterChange(pid) : { code };
  },

  // Mueve un elemento justo antes de `beforeId` (o al final si es null): renumera `position` dentro de la transacción
  async moveChild(pid, kind, iid, beforeId) {
    const k = kindOf(kind);
    const code = await tx(async (conn) => {
      if (!(await lock(conn, pid))) return 'noproject';
      const [rows] = await conn.query('SELECT id, position FROM ' + k.table + ' WHERE project_id = ? ORDER BY position, id FOR UPDATE', [pid]);
      const ids = rows.map((r) => r.id), i = ids.indexOf(iid);
      if (i < 0) return 'noitem';
      if (beforeId === iid) return 'ok';
      if (beforeId && !ids.includes(beforeId)) return 'noitem';
      ids.splice(i, 1);
      ids.splice(beforeId ? ids.indexOf(beforeId) : ids.length, 0, iid);
      const old = new Map(rows.map((r) => [r.id, r.position]));
      for (let n = 0; n < ids.length; n++) {
        if (old.get(ids[n]) !== n + 1) await conn.query('UPDATE ' + k.table + ' SET position = ? WHERE id = ? AND project_id = ?', [n + 1, ids[n], pid]);
      }
      await touch(conn, pid);
      return 'ok';
    });
    return code === 'ok' ? afterChange(pid) : { code };
  },

  // Último resultado de la comprobación de una URL (target: 'prod' | 'staging'); no cambia la fecha de actualización del proyecto
  async saveUrlCheck(pid, target, r) {
    const [x] = await db.pool.query(
      'INSERT INTO url_checks (project_id, target, http_code, ms, error_kind, ssl_expires, checked_at) SELECT id, ?, ?, ?, ?, ?, ? FROM projects WHERE id = ? ON DUPLICATE KEY UPDATE http_code = VALUES(http_code), ms = VALUES(ms), error_kind = VALUES(error_kind), ssl_expires = VALUES(ssl_expires), checked_at = VALUES(checked_at)',
      [target, r.code, r.ms, r.errorKind, r.sslExpires, new Date(), pid]);
    return x.affectedRows > 0;
  },

  // Bitácora: pid null = evento global. Se conservan los últimos 500 eventos por proyecto y 200 globales.
  async addActivity(pid, kind, message) {
    const max = pid ? 500 : 200, where = (pid ? 'project_id = ?' : 'project_id IS NULL') + " AND kind <> 'export'", args = pid ? [pid] : [];
    await db.pool.query('INSERT INTO activity_log (project_id, kind, message, created_at) VALUES (?)', [[pid || null, kind, message, new Date()]]);
    await db.pool.query('DELETE FROM activity_log WHERE ' + where + ' AND id <= COALESCE((SELECT id FROM (SELECT id FROM activity_log WHERE ' + where + ' ORDER BY id DESC LIMIT 1 OFFSET ' + max + ') x), 0)', [...args, ...args]);
  },
  async lastEvent(pid, kind) {
    const [r] = await db.pool.query('SELECT id, kind, message, created_at FROM activity_log WHERE ' + (pid ? 'project_id = ?' : 'project_id IS NULL') + ' AND kind = ? ORDER BY id DESC LIMIT 1', pid ? [pid, kind] : [kind]);
    return r[0] ? { id: Number(r[0].id), kind: r[0].kind, message: r[0].message, at: iso(r[0].created_at) } : null;
  },
  async listActivity(pid, limit) {
    const [rows] = await db.pool.query('SELECT id, kind, message, created_at FROM activity_log WHERE ' + (pid ? 'project_id = ?' : 'project_id IS NULL') + ' ORDER BY id DESC LIMIT ?', pid ? [pid, limit] : [limit]);
    return rows.map((r) => ({ id: Number(r.id), kind: r.kind, message: r.message, at: iso(r.created_at) }));
  },
  // Suma un revelado a la credencial de forma atómica (sin leer-modificar-escribir)
  async touchReveal(pid, cid) {
    const [r] = await db.pool.query('UPDATE credentials SET reveal_count = reveal_count + 1, last_revealed_at = ? WHERE id = ? AND project_id = ?', [new Date(), cid, pid]);
    return r.affectedRows > 0;
  },

  // Archivos adjuntos del proyecto. limits: { perProject, totalBytes }
  async addFile(pid, file, limits) {
    const code = await tx(async (conn) => {
      if (!(await lock(conn, pid))) return 'noproject';
      const [[c]] = await conn.query('SELECT COUNT(*) AS n FROM project_files WHERE project_id = ?', [pid]);
      if (Number(c.n) >= limits.perProject) return 'limit';
      const [[s]] = await conn.query('SELECT COALESCE(SUM(size), 0) AS n FROM project_files');
      if (Number(s.n) + file.size > limits.totalBytes) return 'quota';
      await conn.query('INSERT INTO project_files (id, project_id, name, disk_key, size, created_at) VALUES (?)', [[file.id, pid, file.name, file.stored, file.size, new Date(file.createdAt)]]);
      await touch(conn, pid);
      return 'ok';
    });
    return code === 'ok' ? afterChange(pid, { item: file }) : { code };
  },
  async getFile(pid, fid) {
    const [r] = await db.pool.query('SELECT * FROM project_files WHERE id = ? AND project_id = ?', [fid, pid]);
    return r[0] ? fileFrom(r[0]) : null;
  },
  async deleteFile(pid, fid) {
    let stored;
    const code = await tx(async (conn) => {
      if (!(await lock(conn, pid))) return 'noproject';
      const [r] = await conn.query('SELECT disk_key FROM project_files WHERE id = ? AND project_id = ? FOR UPDATE', [fid, pid]);
      if (!r.length) return 'noitem';
      stored = r[0].disk_key;
      await conn.query('DELETE FROM project_files WHERE id = ? AND project_id = ?', [fid, pid]);
      await touch(conn, pid);
      return 'ok';
    });
    return code === 'ok' ? afterChange(pid, { stored }) : { code };
  },

  async syncBranches(pid, names, newId) {
    const list = [...new Set(names.map((n) => String(n).slice(0, 200)))];
    const code = await tx(async (conn) => {
      if (!(await lock(conn, pid))) return 'noproject';
      let pos = await nextPos(conn, 'branches', pid);
      for (const n of list) {
        await conn.query(
          'INSERT INTO branches (id, project_id, position, name, status, note) VALUES (?) ON DUPLICATE KEY UPDATE name = name',
          [[newId(), pid, pos++, n, 'activa', '']]);
      }
      if (list.length) await conn.query("UPDATE branches SET status = 'eliminada' WHERE project_id = ? AND status = 'activa' AND name NOT IN (?)", [pid, list]);
      else await conn.query("UPDATE branches SET status = 'eliminada' WHERE project_id = ? AND status = 'activa'", [pid]);
      await touch(conn, pid);
      return 'ok';
    });
    return code === 'ok' ? afterChange(pid) : { code };
  },
};
