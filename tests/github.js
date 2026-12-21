// lib/github.js sin salir a internet: transporte simulado.
const assert = require('assert');
const gh = require('../lib/github');

// parseRepo: solo caracteres válidos
assert.deepStrictEqual(gh.parseRepo('https://github.com/ejemplo/repo'), { owner: 'ejemplo', repo: 'repo' });
assert.deepStrictEqual(gh.parseRepo('git@github.com:ejemplo/repo.git'), { owner: 'ejemplo', repo: 'repo' });
assert.deepStrictEqual(gh.parseRepo('https://github.com/ejemplo/repo/'), { owner: 'ejemplo', repo: 'repo' });
assert.strictEqual(gh.parseRepo('https://github.com/ejemplo/re po'), null);
assert.strictEqual(gh.parseRepo('https://github.com/a/b%2f..%2fc'), null, 'sin caracteres de escape en la ruta');
assert.strictEqual(gh.parseRepo('https://github.com/a/b?x=1').repo, 'b');
assert.strictEqual(gh.parseRepo('https://gitlab.com/a/b'), null);

// ciState
assert.strictEqual(gh.ciState({ check_runs: [{ status: 'completed', conclusion: 'success' }, { status: 'completed', conclusion: 'skipped' }] }, null), 'success');
assert.strictEqual(gh.ciState({ check_runs: [{ status: 'completed', conclusion: 'failure' }] }, null), 'failure');
assert.strictEqual(gh.ciState({ check_runs: [{ status: 'in_progress', conclusion: null }] }, null), 'pending');
assert.strictEqual(gh.ciState({ check_runs: [] }, { total_count: 2, state: 'failure' }), 'failure');
assert.strictEqual(gh.ciState({ check_runs: [] }, { total_count: 0, state: 'pending' }), 'none');

(async () => {
  let calls = [];
  gh.useTransport(async (p) => {
    calls.push(p);
    if (/\/pulls\?/.test(p)) return [{ number: 7, title: 'Arreglo <b>x</b>', user: { login: 'dev' }, draft: true, head: { ref: 'fix/x' }, html_url: 'https://github.com/o/r/pull/7', updated_at: '2026-01-01T00:00:00Z' }];
    if (/\/commits\/main$/.test(p)) return { sha: 'a'.repeat(40), html_url: 'https://github.com/o/r/commit/aaaa', commit: { message: 'primera línea\nsegunda', author: { name: 'Ana', date: '2026-01-02T00:00:00Z' } } };
    if (/check-runs/.test(p)) return { check_runs: [{ status: 'completed', conclusion: 'success' }] };
    if (/\/status$/.test(p)) return { total_count: 0, state: 'pending' };
    if (/\/repos\/o\/r$/.test(p)) return { html_url: 'https://github.com/o/r', default_branch: 'main', private: false };
    throw new Error('ruta inesperada: ' + p);
  });
  const info = await gh.fetchRepoInfo('https://github.com/o/r');
  assert.strictEqual(info.defaultBranch, 'main'); assert.strictEqual(info.ci, 'success');
  assert.deepStrictEqual([info.commit.sha, info.commit.message, info.commit.author], ['aaaaaaa', 'primera línea', 'Ana']);
  assert.strictEqual(info.pulls.length, 1); assert.strictEqual(info.pulls[0].draft, true); assert.strictEqual(info.pulls[0].branch, 'fix/x');
  const n = calls.length;
  await gh.fetchRepoInfo('https://github.com/o/r');
  assert.strictEqual(calls.length, n, 'la segunda consulta sale del caché de 60 s');
  await assert.rejects(() => gh.fetchRepoInfo('https://gitlab.com/o/r'), /no es de GitHub/);
  gh.useTransport(async () => { throw new Error('GitHub respondió 404 (repo privado? define GITHUB_TOKEN)'); });
  await assert.rejects(() => gh.fetchRepoInfo('https://github.com/o/otro'), /404/);
  console.log('OK: github');
})().catch((e) => { console.error(e); process.exit(1); });
