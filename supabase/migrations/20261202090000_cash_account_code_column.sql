-- The cash account code column is missing on installations created from the legacy cash_accounts shape.
--
-- The core schema (20260729130000_core_operations.sql) creates cash_accounts with `code TEXT NOT NULL` and
-- UNIQUE (tenant_id, code); the legacy shape (20260730125048) has only `account_no`. Both files use
-- CREATE TABLE IF NOT EXISTS, so an installation that got the legacy table never received `code` — and the
-- app writes and shows it: services/cashAccounts.js and shared/hooks/useCashbook.js insert a code, and the
-- accounting page lists account.code. Those inserts failed with "column code does not exist".
--
-- The column is added nullable and backfilled from account_no (or the account id where that is empty), so no
-- existing row is rejected. No unique index is created: rows written before this change can repeat a value.
-- Ported from drizzle/migrations/0023_migration.sql (applied to the live database on 2026-12-02).

ALTER TABLE public.cash_accounts
  ADD COLUMN IF NOT EXISTS code TEXT;

UPDATE public.cash_accounts
   SET code = coalesce(nullif(trim(account_no), ''), 'ACC-' || left(id::text, 8))
 WHERE code IS NULL;

NOTIFY pgrst, 'reload schema';
