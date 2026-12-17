const https = require('https');

function parseRepo(url) {
  const m = /github\.com[/:]([^/\s]+)\/([^/\s#?]+?)(?:\.git)?\/?$/i.exec((url || '').trim());
  return m ? { owner: m[1], repo: m[2] } : null;
}

function get(pathname) {
  return new Promise((resolve, reject) => {
    const headers = { 'User-Agent': 'projects-control-app', Accept: 'application/vnd.github+json' };
    if (process.env.GITHUB_TOKEN) headers.Authorization = 'Bearer ' + process.env.GITHUB_TOKEN;
    const req = https.get({ host: 'api.github.com', path: pathname, headers, timeout: 10000 }, (res) => {
      let body = '';
      res.on('data', (d) => (body += d));
      res.on('end', () => {
        if (res.statusCode >= 200 && res.statusCode < 300) return resolve(JSON.parse(body));
        reject(new Error('GitHub respondió ' + res.statusCode + (res.statusCode === 404 ? ' (repo privado? define GITHUB_TOKEN)' : '')));
      });
    });
    req.on('timeout', () => req.destroy(new Error('Timeout consultando GitHub')));
    req.on('error', reject);
  });
}

async function fetchBranches(repoUrl) {
  const r = parseRepo(repoUrl);
  if (!r) throw new Error('La URL del repositorio no es de GitHub');
  const list = await get(`/repos/${r.owner}/${r.repo}/branches?per_page=100`);
  return list.map((b) => b.name);
}

module.exports = { fetchBranches, parseRepo };
