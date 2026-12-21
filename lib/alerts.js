// Avisos calculados al consultar (sin tareas en segundo plano). Función pura: recibe los datos y la fecha.
const DAY = 86400000;
const BACKUP_DAYS = 30, ROTATE_DAYS = 90;
const KIND = { dominio: 'Dominio', ssl: 'SSL', hosting: 'Hosting', licencia: 'Licencia', otro: 'Otro' };
const dayNum = (s) => Math.floor(Date.parse(s + 'T00:00:00Z') / DAY);

// today: 'YYYY-MM-DD' (fecha local del cliente); lastBackupAt: ISO o null
function computeAlerts({ projects, today, lastBackupAt, now = Date.now() }) {
  const out = [];
  const days = (iso) => Math.floor((now - new Date(iso).getTime()) / DAY);
  if (!lastBackupAt) out.push({ kind: 'backup', severity: 'warn', pid: null, text: 'Aún no has exportado un respaldo de tus datos' });
  else if (days(lastBackupAt) >= BACKUP_DAYS) out.push({ kind: 'backup', severity: 'warn', pid: null, text: `El último respaldo tiene ${days(lastBackupAt)} días` });
  for (const p of projects) {
    for (const c of p.credentials || []) {
      if (c.secret && c.rotatedAt && days(c.rotatedAt) >= ROTATE_DAYS) {
        out.push({ kind: 'rotate', severity: 'warn', pid: p.id, text: `${p.name}: «${c.label}» lleva ${days(c.rotatedAt)} días sin rotarse` });
      }
    }
  }
  // Certificados que vencen pronto, según la última comprobación manual de cada URL
  for (const p of projects) {
    for (const [target, label] of [['prod', 'producción'], ['staging', 'staging']]) {
      const c = (p.urlChecks || {})[target];
      if (!c || !c.sslExpires) continue;
      const left = dayNum(c.sslExpires) - dayNum(today);
      if (left <= 14) out.push({ kind: 'ssl', severity: left < 0 ? 'bad' : 'warn', pid: p.id, text: `${p.name}: el certificado SSL de ${label} ${left < 0 ? 'venció hace ' + -left + ' día' + (left === -1 ? '' : 's') : left === 0 ? 'vence hoy' : 'vence en ' + left + ' día' + (left === 1 ? '' : 's')}` });
    }
  }
  // Vencimientos: vencidos o dentro de su ventana de aviso; los más urgentes primero
  const due = [];
  for (const p of projects) {
    for (const r of p.reminders || []) {
      const left = dayNum(r.dueDate) - dayNum(today);
      if (Number.isNaN(left) || left > (r.notifyDays == null ? 30 : r.notifyDays)) continue;
      const when = left < 0 ? `venció hace ${-left} día${left === -1 ? '' : 's'}` : left === 0 ? 'vence hoy' : `vence en ${left} día${left === 1 ? '' : 's'}`;
      due.push({ left, a: { kind: 'reminder', severity: left < 0 ? 'bad' : 'warn', pid: p.id, text: `${p.name}: ${KIND[r.kind] || 'Otro'} «${r.label}» ${when}` } });
    }
  }
  due.sort((x, y) => x.left - y.left);
  return [...due.map((d) => d.a), ...out];
}

module.exports = { computeAlerts, BACKUP_DAYS, ROTATE_DAYS };
