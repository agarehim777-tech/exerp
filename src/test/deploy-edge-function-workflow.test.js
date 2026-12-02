import { readdirSync, readFileSync } from 'node:fs';
import { expect, it } from 'vitest';

// Edge functions are deployed to production only by hand: the workflow starts from workflow_dispatch, stops
// unless DEPLOY was typed, offers only functions that exist in supabase/functions, and uses the same pinned
// Supabase CLI as the production migrations.
const read = (path) => readFileSync(path, 'utf8').replace(/\r\n/g, '\n');
const wf = read('.github/workflows/deploy-edge-function.yml');

it('runs only by hand, behind the DEPLOY confirmation, in the production environment', () => {
  expect(wf).toMatch(/^on:\n  workflow_dispatch:/m);
  expect(wf).not.toMatch(/\n  (push|pull_request|schedule|workflow_run):/);
  expect(wf).toContain('environment: production');
  const gate = wf.indexOf('run: test "$DEPLOY_CONFIRMATION" = "DEPLOY"');
  const deploy = wf.indexOf('functions deploy');
  expect(gate).toBeGreaterThan(0);
  expect(gate).toBeLessThan(deploy);
});

it('offers exactly the functions in the repo and deploys to the configured project', () => {
  const offered = wf.match(/options: \[([^\]]+)\]/)[1].split(',').map((name) => name.trim()).sort();
  const present = readdirSync('supabase/functions', { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && !entry.name.startsWith('_')).map((entry) => entry.name).sort();
  expect(offered).toEqual(present);
  const projectId = read('supabase/config.toml').match(/^project_id = "([^"]+)"/m)[1];
  expect(wf).toContain(`--remote=${projectId}`);
});

it('uses the same Supabase CLI version as the production migrations', () => {
  const versions = (text) => new Set([...text.matchAll(/supabase@([\d.]+)/g)].map((match) => match[1]));
  expect(versions(wf)).toEqual(versions(read('.github/workflows/migrate-production.yml')));
});
