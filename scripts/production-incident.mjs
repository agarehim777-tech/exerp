import { pathToFileURL } from 'node:url';

const sources = ['Deploy GitHub Pages', 'Supabase Backup', 'Operational Health', 'Supabase Restore Drill'];

export async function incident(env, request = fetch) {
  const watch = env.CHECK_FAILED === 'failure';
  const source = watch ? 'Production Watch' : env.SOURCE_NAME;
  const id = watch ? env.GITHUB_RUN_ID : env.SOURCE_RUN;
  if ((!watch && !sources.includes(source)) || !/^\d+$/.test(id)) throw new Error('Invalid incident source');
  const repo = env.GITHUB_REPOSITORY;
  const title = '[ExERP] ' + source + ': yoxlama uğursuz oldu';
  const url = 'https://api.github.com/repos/' + repo + '/issues';
  const headers = { authorization: 'Bearer ' + env.GITHUB_TOKEN, 'content-type': 'application/json' };
  /** @returns {RequestInit} */
  const options = () => ({ headers, redirect: 'error', signal: AbortSignal.timeout(15000) });
  for (let page = 1; ; page++) {
    const response = await request(url + '?state=open&creator=github-actions%5Bbot%5D&per_page=100&page=' + page, options());
    if (!response.ok) throw new Error('Cannot check incidents: ' + response.status);
    const issues = await response.json();
    if (issues.some(issue => !issue.pull_request && issue.title === title && issue.user.login === 'github-actions[bot]')) return 'open';
    if (issues.length < 100) break;
  }
  const body = 'İcra nəticəsini yoxlayın: https://github.com/' + repo + '/actions/runs/' + id +
    '\n\nProblemi aradan qaldırıb uğurlu yoxlamadan sonra qeydi bağlayın. Məxfi məlumat paylaşmayın.';
  const response = await request(url, { ...options(), method: 'POST', body: JSON.stringify({title, body}) });
  if (!response.ok) throw new Error('Cannot open incident: ' + response.status);
  return 'created';
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  console.log(await incident(process.env));
