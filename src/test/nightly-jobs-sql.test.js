// @vitest-environment node
import { afterAll, beforeAll, beforeEach, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { replayMigrations } from './support/migrationReplay.js';

// No migration installed pg_cron, so for months none of the nightly jobs ran and nothing reported it.
const read = (path) => readFileSync(path, 'utf8').replace(/\r\n/g, '\n');
const migration = read('supabase/migrations/20261226150000_nightly_jobs.sql');
const check = read('scripts/check-nightly-jobs.sql');
const JOBS = ['daily-credit-overdue', 'daily-erp-reconciliation', 'daily-ledger-reconciliation'];

let db;
let skipped;
const problems = async () => Object.fromEntries((await db.query(check)).rows.map((row) => [row.jobname, row.problem]));
const ran = (job, status, hoursAgo) => db.query(`INSERT INTO cron.job_run_details (jobid, status, start_time)
  SELECT jobid, $2, now() - make_interval(hours => $3) FROM cron.job WHERE jobname = $1`, [job, status, hoursAgo]);

beforeAll(async () => { ({ db, skipped } = await replayMigrations()); }, 600000);
beforeEach(async () => { await db.exec(`DELETE FROM cron.job_run_details; ${migration}`); });
afterAll(async () => { await db?.close(); });

it('schedules exactly the three jobs, once each, and every command runs', async () => {
  expect(skipped).toEqual([]);
  const jobs = (await db.query('SELECT jobname, command FROM cron.job ORDER BY jobname')).rows;
  expect(jobs.map((job) => job.jobname)).toEqual(JOBS);
  for (const job of jobs) await db.exec(job.command);
});

it('refuses a database without pg_cron instead of skipping the jobs', async () => {
  await db.exec('BEGIN; DROP SCHEMA cron CASCADE');
  await expect(db.exec(migration)).rejects.toThrow('pg_cron is not installed');
  await db.exec('ROLLBACK');
});

it('reports a job that is missing, never ran, failed or stopped running', async () => {
  expect(await problems()).toEqual(Object.fromEntries(JOBS.map((job) => [job, 'never_ran'])));
  for (const job of JOBS) await ran(job, 'succeeded', 3);
  expect(await problems()).toEqual({});
  await ran(JOBS[0], 'failed', 1);
  await db.query('UPDATE cron.job SET active = false WHERE jobname = $1', [JOBS[1]]);
  await db.query(`UPDATE cron.job_run_details SET start_time = now() - interval '30 hours'
    WHERE jobid = (SELECT jobid FROM cron.job WHERE jobname = $1)`, [JOBS[2]]);
  expect(await problems()).toEqual({ [JOBS[0]]: 'failed', [JOBS[1]]: 'missing', [JOBS[2]]: 'stale' });
});

it('checks the jobs every night, read-only, and keeps pg_cron out of the backup data', () => {
  const workflow = read('.github/workflows/operational-health.yml');
  const job = workflow.slice(workflow.indexOf('  nightly-jobs:'));
  expect(job).toContain('BEGIN READ ONLY');
  expect(job).toContain('scripts/check-nightly-jobs.sql');
  expect(read('scripts/export-snapshot.psql')).toMatch(/--data-only --exclude-schema=cron /);
});
