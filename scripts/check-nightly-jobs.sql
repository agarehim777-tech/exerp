-- Run in a read-only transaction. Prints one "job|problem" line per nightly job that is not working:
--   missing (not scheduled or switched off), never_ran, failed (last finished run), stale (no run for 26 hours).
-- The return messages of the runs stay in the database: this repository's Actions logs are public.
-- The jobs are registered in supabase/migrations/20261226150000_nightly_jobs.sql.
WITH expected(jobname) AS (
  VALUES ('daily-credit-overdue'), ('daily-ledger-reconciliation'), ('daily-erp-reconciliation')
), checked AS (
  SELECT e.jobname,
    CASE WHEN j.jobid IS NULL THEN 'missing'
         WHEN r.status IS NULL THEN 'never_ran'
         WHEN r.status <> 'succeeded' THEN 'failed'
         WHEN r.start_time < now() - interval '26 hours' THEN 'stale'
    END AS problem
  FROM expected e
  LEFT JOIN cron.job j ON j.jobname = e.jobname AND j.active
  LEFT JOIN LATERAL (
    SELECT d.status, d.start_time FROM cron.job_run_details d
    WHERE d.jobid = j.jobid AND d.status IN ('succeeded', 'failed')
    ORDER BY d.runid DESC LIMIT 1
  ) r ON true
)
SELECT jobname, problem FROM checked WHERE problem IS NOT NULL ORDER BY jobname;
