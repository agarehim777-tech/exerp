import { pathToFileURL } from 'node:url';

const site = 'https://agarehim777-tech.github.io/exerp/';
/** @returns {RequestInit} */
const options = () => ({ redirect: 'error', signal: AbortSignal.timeout(15000) });

export async function checkSite(request = fetch) {
  const page = await request(site, options());
  if (!page.ok) throw new Error('SITE_HTTP');
  const html = await page.text();
  const entry = html.match(/<script\b[^>]*\bsrc="(\/exerp\/assets\/index-[\w-]+\.js)"/)?.[1];
  if (!entry || !html.includes('id="root"')) throw new Error('SITE_HTML');
  const js = await request(new URL(entry, site), options());
  if (!js.ok || !/javascript/i.test(js.headers.get('content-type') || '') || !(await js.text()).trim())
    throw new Error('SITE_BUNDLE');
}

export function checkHistory(runs, now = Date.now()) {
  const latest = runs.find(run => run.status === 'completed' && run.event === 'schedule' && run.head_branch === 'main');
  if (!latest || !(Date.parse(latest.created_at) >= now - 30 * 3600000)) throw new Error('SCHEDULE_STALE');
  if (latest.conclusion !== 'success') throw new Error('SCHEDULE_FAILED');
}

export async function checkWorkflow(file, env = process.env, request = fetch) {
  const response = await request('https://api.github.com/repos/' + env.GITHUB_REPOSITORY +
    '/actions/workflows/' + file + '/runs?branch=main&event=schedule&per_page=10', {
    ...options(), headers: { Authorization: 'Bearer ' + env.GITHUB_TOKEN }
  });
  if (!response.ok) throw new Error('HISTORY_HTTP');
  checkHistory((await response.json()).workflow_runs);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const checks = {
    Pages: checkSite,
    Backup: () => checkWorkflow('backup-supabase.yml'),
    Health: () => checkWorkflow('operational-health.yml')
  };
  for (const [name, check] of Object.entries(checks)) {
    try {
      await check();
      console.log(name + ': OK');
    } catch (error) {
      const code = /^(SITE|HISTORY|SCHEDULE)_[A-Z]+$/.test(error.message) ? error.message : 'REQUEST_FAILED';
      console.error('::error::' + name + ': ' + code);
      process.exitCode = 1;
    }
  }
}
