-- Daily check that the general ledger agrees with the registers it summarises.
--
-- On 2026-12-04 the balance sheet showed 2050 Mal ehtiyatları at 0 ₼ while the Anbar page valued the stock
-- at 25.391,80 ₼, and it was found only by reading both pages by hand. These checks compare each register
-- with its ledger accounts every day, keep the result, and show it on Mühasibat → Uçot tutuşdurması:
--
--   cash       Kassa balances (opening + receipts − payments, every account)  vs  the cash accounts' GL
--              accounts (cash_accounts.gl_account_id, else 1000 Kassa / 1010 Bank) plus 1090 transit
--   inventory  stock on hand × average cost                                     vs  2050 Mal ehtiyatları
--   balance    total debits                                                     vs  total credits
--   entries    posted journal entries whose own debits and credits differ (count; 0 expected)
--
-- Differences up to 0,01 ₼ count as matched (rounding). The check only reads: it never creates accounts.
-- Results: public.ledger_reconciliation_runs (finance viewers read them), one run per tenant per day from
-- pg_cron at 00:15 Baku, plus public.run_ledger_reconciliation for "İndi yoxla". Runs older than 180 days
-- are pruned by the daily job.

CREATE TABLE IF NOT EXISTS public.ledger_reconciliation_runs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  checked_at timestamptz NOT NULL DEFAULT now(),
  source text NOT NULL DEFAULT 'daily' CHECK (source IN ('daily', 'manual')),
  mismatch_count integer NOT NULL DEFAULT 0,
  results jsonb NOT NULL DEFAULT '[]'::jsonb,
  created_by uuid
);
CREATE INDEX IF NOT EXISTS ledger_reconciliation_runs_tenant_checked_idx
  ON public.ledger_reconciliation_runs (tenant_id, checked_at DESC);

ALTER TABLE public.ledger_reconciliation_runs ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS ledger_reconciliation_runs_finance_read ON public.ledger_reconciliation_runs;
CREATE POLICY ledger_reconciliation_runs_finance_read ON public.ledger_reconciliation_runs
  FOR SELECT TO authenticated
  USING (coalesce(private.has_module_access(tenant_id, 'finance', 'view'), false));
REVOKE ALL ON public.ledger_reconciliation_runs FROM anon;
REVOKE INSERT, UPDATE, DELETE ON public.ledger_reconciliation_runs FROM authenticated;
GRANT SELECT ON public.ledger_reconciliation_runs TO authenticated;

-- Balance (debit − credit) of posted lines on the given accounts.
CREATE OR REPLACE FUNCTION private.ledger_balance(_tenant uuid, _account_ids uuid[])
RETURNS numeric
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT round(coalesce(sum(l.debit - l.credit), 0), 2)
    FROM public.journal_lines l JOIN public.journal_entries e ON e.id = l.entry_id
   WHERE e.tenant_id = _tenant AND e.posted AND l.account_id = ANY(_account_ids)
$$;

CREATE OR REPLACE FUNCTION private.ledger_reconciliation(_tenant uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  cash_register numeric;
  cash_accounts uuid[];
  stock_value numeric;
  stock_accounts uuid[];
  total_debit numeric;
  total_credit numeric;
  unbalanced integer;
  checks jsonb := '[]'::jsonb;
BEGIN
  SELECT round(coalesce(sum(coalesce(a.opening_balance, 0)), 0)
           + coalesce((SELECT sum(CASE WHEN t.direction::text = 'in' THEN t.amount ELSE -t.amount END)
                         FROM public.cash_transactions t WHERE t.tenant_id = _tenant), 0), 2)
    INTO cash_register
    FROM public.cash_accounts a WHERE a.tenant_id = _tenant;
  SELECT coalesce(array_agg(DISTINCT c.id), '{}') INTO cash_accounts
    FROM public.chart_of_accounts c
   WHERE c.tenant_id = _tenant
     AND (c.code IN ('1000', '1010', '1090')
          OR c.id IN (SELECT a.gl_account_id FROM public.cash_accounts a WHERE a.tenant_id = _tenant AND a.gl_account_id IS NOT NULL));

  SELECT round(coalesce(sum(coalesce(on_hand, 0) * coalesce(avg_cost, 0)), 0), 2) INTO stock_value
    FROM public.stock_balances WHERE tenant_id = _tenant;
  SELECT coalesce(array_agg(c.id), '{}') INTO stock_accounts
    FROM public.chart_of_accounts c WHERE c.tenant_id = _tenant AND c.code = '2050';

  SELECT round(coalesce(sum(l.debit), 0), 2), round(coalesce(sum(l.credit), 0), 2) INTO total_debit, total_credit
    FROM public.journal_lines l JOIN public.journal_entries e ON e.id = l.entry_id
   WHERE e.tenant_id = _tenant AND e.posted;
  SELECT count(*) INTO unbalanced FROM (
    SELECT e.id FROM public.journal_entries e JOIN public.journal_lines l ON l.entry_id = e.id
     WHERE e.tenant_id = _tenant AND e.posted
     GROUP BY e.id HAVING abs(sum(l.debit) - sum(l.credit)) > 0.005) x;

  checks := checks || private.reconciliation_check('cash', 'Kassa ↔ pul vəsaitləri hesabları (1000/1010/1090)',
    cash_register, private.ledger_balance(_tenant, cash_accounts));
  checks := checks || private.reconciliation_check('inventory', 'Anbar dəyəri ↔ 2050 Mal ehtiyatları',
    stock_value, private.ledger_balance(_tenant, stock_accounts));
  checks := checks || private.reconciliation_check('balance', 'Jurnal: debet cəmi ↔ kredit cəmi',
    total_debit, total_credit);
  checks := checks || private.reconciliation_check('entries', 'Balanssız jurnal yazılışları (say)',
    0, unbalanced);
  RETURN checks;
END;
$$;

CREATE OR REPLACE FUNCTION private.reconciliation_check(_key text, _label text, _register numeric, _ledger numeric)
RETURNS jsonb
LANGUAGE sql
IMMUTABLE
SET search_path = ''
AS $$
  SELECT jsonb_build_array(jsonb_build_object(
    'key', _key, 'label', _label,
    'register', round(coalesce(_register, 0), 2), 'ledger', round(coalesce(_ledger, 0), 2),
    'difference', round(coalesce(_register, 0) - coalesce(_ledger, 0), 2),
    'ok', abs(coalesce(_register, 0) - coalesce(_ledger, 0)) <= 0.01))
$$;

CREATE OR REPLACE FUNCTION private.record_ledger_reconciliation(_tenant uuid, _source text)
RETURNS public.ledger_reconciliation_runs
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  checks jsonb := private.ledger_reconciliation(_tenant);
  run public.ledger_reconciliation_runs;
BEGIN
  INSERT INTO public.ledger_reconciliation_runs (tenant_id, source, mismatch_count, results, created_by)
    VALUES (_tenant, _source, (SELECT count(*) FROM jsonb_array_elements(checks) c WHERE NOT (c->>'ok')::boolean),
            checks, auth.uid())
    RETURNING * INTO run;
  RETURN run;
END;
$$;

-- "İndi yoxla" on Mühasibat → Uçot tutuşdurması.
CREATE OR REPLACE FUNCTION public.run_ledger_reconciliation(_tenant_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE run public.ledger_reconciliation_runs;
BEGIN
  IF _tenant_id IS NULL OR auth.uid() IS NULL
     OR NOT coalesce(private.has_module_access(_tenant_id, 'finance', 'view'), false) THEN
    RAISE EXCEPTION 'permission_denied' USING ERRCODE = '42501';
  END IF;
  run := private.record_ledger_reconciliation(_tenant_id, 'manual');
  RETURN to_jsonb(run);
END;
$$;

CREATE OR REPLACE FUNCTION private.run_all_ledger_reconciliations()
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  t record;
  mismatched integer := 0;
BEGIN
  FOR t IN SELECT id FROM public.tenants ORDER BY id LOOP
    IF (private.record_ledger_reconciliation(t.id, 'daily')).mismatch_count > 0 THEN
      mismatched := mismatched + 1;
    END IF;
  END LOOP;
  DELETE FROM public.ledger_reconciliation_runs WHERE checked_at < now() - interval '180 days';
  RETURN mismatched;
END;
$$;

REVOKE ALL ON FUNCTION private.ledger_balance(uuid, uuid[]) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION private.ledger_reconciliation(uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION private.reconciliation_check(text, text, numeric, numeric) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION private.record_ledger_reconciliation(uuid, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION private.run_all_ledger_reconciliations() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.run_ledger_reconciliation(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.run_ledger_reconciliation(uuid) TO authenticated, service_role;

DO $$
BEGIN
  PERFORM cron.unschedule(jobid) FROM cron.job WHERE jobname = 'daily-ledger-reconciliation';
  PERFORM cron.schedule('daily-ledger-reconciliation', '15 20 * * *', 'SELECT private.run_all_ledger_reconciliations()');
EXCEPTION WHEN undefined_table OR invalid_schema_name OR undefined_function OR insufficient_privilege THEN
  RAISE NOTICE 'pg_cron is unavailable; daily ledger reconciliation was not scheduled';
END;
$$;

NOTIFY pgrst, 'reload schema';
