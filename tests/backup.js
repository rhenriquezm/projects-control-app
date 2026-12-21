// Respaldo cifrado: ida y vuelta, errores y restauración real sobre un almacenamiento JSON vacío.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const backup = require('../lib/backup');
const { computeAlerts } = require('../lib/alerts');

const projects = [{ id: 'p1', name: 'Proyecto secretísimo', description: 'd', status: 'idea', progress: 0, repoUrl: '', prodUrl: '', stagingUrl: '', notes: '', createdAt: '2025-01-01T00:00:00.000Z', updatedAt: '2025-01-01T00:00:00.000Z',
  reminders: [{ id: 'r1', kind: 'ssl', label: 'cert', dueDate: '2027-01-01', notifyDays: 15, notes: '' }],
  tasks: [{ id: 't1', text: 'tarea uno', status: 'todo', done: false }], branches: [{ id: 'b1', name: 'main', status: 'activa', note: '' }],
  credentials: [{ id: 'c1', type: 'ssh', label: 'VPS', host: 'host.interno.test', port: '22', username: 'root', secret: 'v1:aXY=:dGFn:ZGF0YQ==', notes: '', rotatedAt: '2025-01-02T00:00:00.000Z', revealCount: 3, lastRevealedAt: null }],
  files: [{ id: 'f1', name: 'x.pdf', stored: 'a'.repeat(32), size: 1, createdAt: '2025-01-01T00:00:00.000Z' }] }];

const text = backup.seal(backup.snapshot(projects), 'una-clave-larga-1');
for (const s of ['secretísimo', 'host.interno.test', 'tarea uno', 'root']) assert.ok(!text.includes(s), 'el archivo no debe contener texto legible: ' + s);
const back = backup.open(text, 'una-clave-larga-1');
assert.strictEqual(back.projects[0].credentials[0].revealCount, 3);
assert.strictEqual(back.projects[0].files, undefined, 'los adjuntos no van en el respaldo');
assert.throws(() => backup.open(text, 'otra-clave-larga-2'), /incorrecta/);
const f = JSON.parse(text); f.data = Buffer.from('x' + Buffer.from(f.data, 'base64').toString('latin1').slice(1), 'latin1').toString('base64');
assert.throws(() => backup.open(JSON.stringify(f), 'una-clave-larga-1'), /incorrecta|alterado/);
assert.throws(() => backup.open('no es json', 'x'), /inválido/);
assert.throws(() => backup.seal({}, 'corta'), /corta/);

// Avisos: sin respaldo, respaldo viejo, respaldo reciente y credenciales sin rotar
const now = new Date('2026-06-01T00:00:00Z').getTime();
const al = (last, ps = projects) => computeAlerts({ projects: ps, today: '2026-06-01', lastBackupAt: last, now });
assert.ok(al(null).some((a) => a.kind === 'backup'));
assert.ok(al('2026-03-01T00:00:00Z').some((a) => a.kind === 'backup'));
assert.ok(!al('2026-05-25T00:00:00Z').some((a) => a.kind === 'backup'));
assert.ok(al('2026-05-25T00:00:00Z').some((a) => a.kind === 'rotate' && a.pid === 'p1'), 'credencial sin rotar hace más de 90 días');
assert.ok(al('2026-05-25T00:00:00Z', [{ ...projects[0], reminders: [{ id: 'r', kind: 'ssl', label: 'cert', dueDate: '2026-06-05', notifyDays: 15 }] }]).some((a) => a.kind === 'reminder' && /vence en 4 días/.test(a.text)));
assert.ok(!al('2026-05-25T00:00:00Z', [{ ...projects[0], credentials: [{ ...projects[0].credentials[0], rotatedAt: '2026-05-20T00:00:00Z' }] }]).some((a) => a.kind === 'rotate'));

// Restauración: exporta -> restaura en un JSON vacío -> compara
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pca-restore-'));
const file = path.join(dir, 'r.pcbackup'); fs.writeFileSync(file, text);
const env = { ...process.env, DATA_DIR: dir, STORAGE: 'json', BACKUP_PASSPHRASE: 'una-clave-larga-1', ENCRYPTION_KEY: 'clave-de-prueba-123456', SESSION_SECRET: 'secreto-de-prueba-123456' };
const run = (script) => spawnSync('node', [path.join(__dirname, '..', 'scripts', script), file], { env, encoding: 'utf8' });
const v = run('verify-backup.js'); assert.strictEqual(v.status, 0, v.stderr); assert.ok(/1 proyectos, 1 tareas, 1 ramas, 1 accesos/.test(v.stdout));
const r1 = run('restore-backup.js'); assert.strictEqual(r1.status, 0, r1.stderr + r1.stdout);
const db = JSON.parse(fs.readFileSync(path.join(dir, 'db.json'), 'utf8'));
assert.strictEqual(db.projects.length, 1);
assert.deepStrictEqual(db.projects[0].credentials[0], projects[0].credentials[0], 'el acceso se restaura idéntico');
assert.strictEqual(db.projects[0].tasks[0].text, 'tarea uno');
assert.deepStrictEqual(db.projects[0].reminders, projects[0].reminders, 'los vencimientos se restauran');
assert.notStrictEqual(run('restore-backup.js').status, 0, 'no se restaura sobre un almacenamiento con datos');
fs.rmSync(dir, { recursive: true, force: true });
console.log('OK: backup');
