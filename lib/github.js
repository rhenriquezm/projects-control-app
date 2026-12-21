const https = require('https');

// Solo caracteres válidos de GitHub: nada raro llega a la ruta de api.github.com (el host es fijo)
function parseRepo(url) {
  const m = /github\.com[/:]([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+?)(?:\.git)?\/?(?:[#?].*)?$/i.exec((url || '').trim());
  return m && !/^\.+$/.test(m[1]) && !/^\.+$/.test(m[2]) ? { owner: m[1], repo: m[2] } : null;
}

const MAX_BYTES = 1024 * 1024;
function realGet(pathname) {
  return new Promise((resolve, reject) => {
    const headers = { 'User-Agent': 'projects-control-app', Accept: 'application/vnd.github+json' };
    if (process.env.GITHUB_TOKEN) headers.Authorization = 'Bearer ' + process.env.GITHUB_TOKEN;
    const req = https.get({ host: 'api.github.com', path: pathname, headers, timeout: 10000 }, (res) => {
      let body = '', size = 0;
      res.on('data', (d) => { size += d.length; if (size > MAX_BYTES) return req.destroy(new Error('Respuesta de GitHub demasiado grande')); body += d; });
      res.on('end', () => {
        const code = res.statusCode;
        if (code >= 200 && code < 300) { try { return resolve(JSON.parse(body)); } catch { return reject(new Error('Respuesta inválida de GitHub')); } }
        if ((code === 403 || code === 429) && res.headers['x-ratelimit-remaining'] === '0') {
          const t = new Date(Number(res.headers['x-ratelimit-reset']) * 1000);
          return reject(new Error('Se agotó el límite de consultas a GitHub' + (isNaN(t) ? '' : ' (se renueva a las ' + t.toTimeString().slice(0, 5) + ')') + '. Define GITHUB_TOKEN para subirlo.'));
        }
        reject(new Error('GitHub respondió ' + code + (code === 404 ? ' (repo privado? define GITHUB_TOKEN)' : '')));
      });
    });
    req.on('timeout', () => req.destroy(new Error('Timeout consultando GitHub')));
    req.on('error', reject);
  });
}
let get = realGet;
const useTransport = (fn) => { get = fn || realGet; cache.clear(); }; // solo para pruebas (sin salir a internet)

async function fetchBranches(repoUrl) {
  const r = parseRepo(repoUrl);
  if (!r) throw new Error('La URL del repositorio no es de GitHub');
  const list = await get(`/repos/${r.owner}/${r.repo}/branches?per_page=100`);
  return list.map((b) => b.name);
}

// Resumen del estado de CI de un commit a partir de sus check-runs y su estado combinado
function ciState(checks, status) {
  const runs = (checks && checks.check_runs) || [];
  if (runs.length) {
    if (runs.some((c) => ['failure', 'timed_out', 'cancelled', 'action_required', 'startup_failure'].includes(c.conclusion))) return 'failure';
    if (runs.some((c) => c.status !== 'completed')) return 'pending';
    return 'success';
  }
  const s = status && status.total_count > 0 ? status.state : null;
  return s === 'success' ? 'success' : s === 'failure' || s === 'error' ? 'failure' : s === 'pending' ? 'pending' : 'none';
}

const cache = new Map(); // owner/repo -> { at, data }: optimiza el cupo de 60 consultas/hora sin token (no es una dependencia)
const t = (v, n) => (v == null ? '' : String(v)).slice(0, n);
async function fetchRepoInfo(repoUrl) {
  const r = parseRepo(repoUrl);
  if (!r) throw new Error('La URL del repositorio no es de GitHub');
  const key = (r.owner + '/' + r.repo).toLowerCase(), hit = cache.get(key);
  if (hit && Date.now() - hit.at < 60000) return hit.data;
  const base = `/repos/${r.owner}/${r.repo}`;
  const repo = await get(base);
  const branch = t(repo.default_branch, 200) || 'main';
  const [pulls, commit] = await Promise.all([get(`${base}/pulls?state=open&per_page=20`), get(`${base}/commits/${encodeURIComponent(branch)}`)]);
  const sha = /^[0-9a-f]{7,40}$/i.test(commit.sha || '') ? commit.sha : '';
  const [checks, status] = sha ? await Promise.all([get(`${base}/commits/${sha}/check-runs?per_page=50`).catch(() => null), get(`${base}/commits/${sha}/status`).catch(() => null)]) : [null, null];
  const data = {
    url: t(repo.html_url, 300), defaultBranch: branch, private: !!repo.private,
    commit: { sha: sha.slice(0, 7), message: t((commit.commit && commit.commit.message || '').split('\n')[0], 200), author: t(commit.commit && commit.commit.author && commit.commit.author.name, 100), date: t(commit.commit && commit.commit.author && commit.commit.author.date, 40), url: t(commit.html_url, 300) },
    ci: ciState(checks, status),
    pulls: (Array.isArray(pulls) ? pulls : []).slice(0, 20).map((p) => ({ number: Number(p.number) || 0, title: t(p.title, 200), author: t(p.user && p.user.login, 100), draft: !!p.draft, branch: t(p.head && p.head.ref, 200), url: t(p.html_url, 300), updatedAt: t(p.updated_at, 40) })),
  };
  cache.set(key, { at: Date.now(), data });
  return data;
}

module.exports = { fetchBranches, fetchRepoInfo, parseRepo, ciState, useTransport };
