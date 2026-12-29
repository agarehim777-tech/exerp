// @vitest-environment node
import { it, expect, vi } from 'vitest';
import { mkdtemp, rm, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { createHash } from 'node:crypto';
import { destination, verifyCopy } from '../../scripts/backup-offsite.mjs';
import { checkHistory, checkSite, checkWorkflow } from '../../scripts/production-watch.mjs';
import { incident } from '../../scripts/production-incident.mjs';

it('distinguishes an unconfigured destination from broken or required S3', () => {
  expect(destination({})).toBeNull();
  expect(() => destination({ REQUIRE_OFFSITE: 'true' })).toThrow();
  expect(() => destination({ BACKUP_S3_URI: 's3://example' })).toThrow();
  const config = { BACKUP_S3_URI: 's3://example/erp/', AWS_ACCESS_KEY_ID: 'a', AWS_SECRET_ACCESS_KEY: 'b',
    AWS_DEFAULT_REGION: 'test', GITHUB_RUN_ID: '25', GITHUB_RUN_ATTEMPT: '2' };
  expect(destination(config)).toBe('s3://example/erp/25/2');
  expect(() => destination({ ...config, BACKUP_S3_URI: 'https://example' })).toThrow();
});

it('only copies encrypted files and rejects changes on download or before upload', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'backup-test-'));
  try {
    const bytes = Buffer.from('fixture');
    const hash = createHash('sha256').update(bytes).digest('hex');
    await writeFile(join(dir, 'backup.tgz.cms'), bytes);
    await writeFile(join(dir, 'SHA256SUMS'), hash + '  backup.tgz.cms\n');
    await writeFile(join(dir, 'private.sql'), 'must stay local');
    const remote = new Map();
    let corrupt = false;
    const copy = async (from, to, upload) => {
      if (upload) remote.set(to, await readFile(from));
      else await writeFile(to, corrupt ? 'bad' : remote.get(from));
    };
    await verifyCopy(dir, 'remote', copy);
    expect([...remote.keys()]).toEqual(['remote/backup.tgz.cms', 'remote/SHA256SUMS']);
    corrupt = true;
    await expect(verifyCopy(dir, 'remote', copy)).rejects.toThrow('READBACK_CHECKSUM');
    await writeFile(join(dir, 'backup.tgz.cms'), 'bad');
    await expect(verifyCopy(dir, 'remote', copy)).rejects.toThrow('SOURCE_CHECKSUM');
  } finally { await rm(dir, { recursive: true, force: true }); }
});

it('does not allow manual runs or stale jobs to mask failed schedules', () => {
  const ok = { status: 'completed', event: 'schedule', head_branch: 'main', conclusion: 'success', created_at: new Date().toISOString() };
  checkHistory([ok]);
  expect(() => checkHistory([ok], Date.now() + 31 * 3600000)).toThrow('STALE');
  expect(() => checkHistory([{ ...ok, event: 'workflow_dispatch' }, { ...ok, conclusion: 'failure' }, ok])).toThrow('FAILED');
  expect(() => checkHistory([])).toThrow('STALE');
});

it('checks only the exact scheduled backup artifact without downloading it', async () => {
  const env = { GITHUB_REPOSITORY: 'org/app', GITHUB_TOKEN: 'test' };
  const run = { id: 42, status: 'completed', event: 'schedule', head_branch: 'main',
    conclusion: 'success', created_at: new Date().toISOString() };
  const archive = { name: 'supabase-backup-42', expired: false, expires_at: new Date(Date.now() + 86400000).toISOString(),
    size_in_bytes: 1024, digest: 'sha256:' + 'a'.repeat(64) };
  const request = vi.fn(async url => url.includes('/workflows/') ? Response.json({ workflow_runs: [run] }) :
    Response.json({ artifacts: [archive] }));
  await checkWorkflow('operational-health.yml', env, request);
  expect(request).toHaveBeenCalledTimes(1);
  const check = () => checkWorkflow('backup-supabase.yml', env, request);
  await check();
  expect(request).toHaveBeenLastCalledWith('https://api.github.com/repos/org/app/actions/runs/42/artifacts?name=supabase-backup-42',
    expect.objectContaining({ redirect: 'error' }));
  for (const { change, reason } of [
    { change: { name: 'supabase-backup-41' }, reason: 'MISSING' },
    { change: { expired: true }, reason: 'EXPIRED' },
    { change: { expires_at: new Date(0).toISOString() }, reason: 'EXPIRED' },
    { change: { size_in_bytes: 0 }, reason: 'METADATA' },
    { change: { digest: null }, reason: 'METADATA' }
  ]) {
    request.mockResolvedValueOnce(Response.json({ workflow_runs: [run] }))
      .mockResolvedValueOnce(Response.json({ artifacts: [{ ...archive, ...change }] }));
    await expect(check()).rejects.toThrow('ARTIFACT_' + reason);
  }
});

it('rejects SPA fallback HTML instead of a real JS bundle', async () => {
  const html = '<div id="root"></div><script src="/exerp/assets/index-a.js"></script>';
  await expect(checkSite(async () => new Response(html))).rejects.toThrow('SITE_BUNDLE');
  await checkSite(async url => typeof url === 'string' ? new Response(html) :
    new Response('export {}', { headers: { 'content-type': 'application/javascript' } }));
});

it('posts a redacted incident only once while open', async () => {
  const env = { GITHUB_REPOSITORY: 'org/app', GITHUB_TOKEN: 'private-value', CHECK_FAILED: 'failure', GITHUB_RUN_ID: '12' };
  const issues = [];
  const request = vi.fn(async (_, options) => {
    if (options.method === 'POST') issues.push({ ...JSON.parse(options.body), user: { login: 'github-actions[bot]' } });
    return Response.json(issues);
  });
  expect(await incident(env, request)).toBe('created');
  expect(await incident(env, request)).toBe('open');
  expect(issues).toHaveLength(1);
  expect(issues[0].body).toContain('/actions/runs/12');
  expect(JSON.stringify(issues)).not.toContain(env.GITHUB_TOKEN);
  await expect(incident({ ...env, CHECK_FAILED: 'skipped', SOURCE_NAME: 'unknown' }, request)).rejects.toThrow();
});
