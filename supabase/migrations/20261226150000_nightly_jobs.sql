-- The nightly jobs never ran. Their migrations (20260916060846, 20261203120000, 20261204110000) scheduled them
-- through pg_cron, but no migration ever installed it, and each one turned the missing extension into a NOTICE.
-- On 2026-12-26 Mühasibat → Uçot tutuşdurması still showed no run, 22 days after it was added.
-- Install pg_cron and register the jobs again. A database without pg_cron now fails this migration.
--
-- prune-operational-logs is deliberately not scheduled: public.prune_operational_logs() deletes audit history,
-- and public.audit_events is append-only, so the job would fail once an event is older than a year.
--
-- Times are UTC (Baku is UTC+4). Every job runs before the Operational Health workflow (02:43 UTC), which
-- checks them with scripts/check-nightly-jobs.sql: keep the names there in step with this list.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_catalog.pg_available_extensions WHERE name = 'pg_cron') THEN
    CREATE EXTENSION IF NOT EXISTS pg_cron WITH SCHEMA pg_catalog;
  END IF;
  IF to_regclass('cron.job') IS NULL THEN
    RAISE EXCEPTION 'pg_cron is not installed: the nightly jobs cannot be scheduled';
  END IF;

  PERFORM cron.unschedule(jobid) FROM cron.job
    WHERE jobname IN ('daily-credit-overdue', 'daily-ledger-reconciliation', 'daily-erp-reconciliation',
                      'prune-operational-logs');
  -- 00:05 Baku: overdue instalments, penalties and credit risk.
  PERFORM cron.schedule('daily-credit-overdue', '5 20 * * *', 'SELECT private.refresh_all_credit_overdue()');
  -- 00:15 Baku: registers against the general ledger.
  PERFORM cron.schedule('daily-ledger-reconciliation', '15 20 * * *', 'SELECT private.run_all_ledger_reconciliations()');
  -- 06:15 Baku: leftovers of cancelled sales. Detection only.
  PERFORM cron.schedule('daily-erp-reconciliation', '15 2 * * *', 'SELECT private.capture_daily_erp_reconciliation()');

  IF (SELECT count(*) FROM cron.job WHERE active
        AND jobname IN ('daily-credit-overdue', 'daily-ledger-reconciliation', 'daily-erp-reconciliation')) <> 3 THEN
    RAISE EXCEPTION 'the nightly jobs were not registered';
  END IF;
END;
$$;
