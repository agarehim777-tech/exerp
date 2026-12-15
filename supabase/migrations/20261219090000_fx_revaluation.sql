-- Month-end revaluation of foreign-currency cash.
--
-- A cash account in another currency is posted at the rate of each line (20261218090000), so its AZN value in
-- the ledger stays at the rates the money came in with. At the end of a month the money it holds is worth
-- balance × that month's rate. run_fx_revaluation, for a finished month, compares the two for every active cash
-- account not in AZN and posts the difference:
--   gain: Dr cash (1000/1010 or the account's own) / Cr 4950 Məzənnə fərqindən gəlir
--   loss: Dr 6950 Məzənnə fərqindən zərər / Cr cash
-- dated the last day of the month. The rate is the one the Valyutalar page has on or before that day (for USD
-- without one, 1.7). The ledger value counted is the opening balance and every line dated up to that day at
-- their own rates, plus the revaluations of earlier months, so a line entered late is picked up next month.
-- A month is revalued once per account; a month earlier than one already revalued is refused. The nightly
-- cash check counts the revaluations, so the cash register keeps matching 1000/1010.
-- Not done here: receivables in another currency (1200) stay at the sale's rate.

CREATE TABLE IF NOT EXISTS public.fx_revaluations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  cash_account_id uuid NOT NULL REFERENCES public.cash_accounts(id) ON DELETE CASCADE,
  period date NOT NULL CHECK (period = date_trunc('month', period)::date),
  currency text NOT NULL,
  foreign_balance numeric(18,2) NOT NULL,
  rate numeric(18,6) NOT NULL CHECK (rate > 0),
  book_value numeric(18,2) NOT NULL,
  difference numeric(18,2) NOT NULL,
  journal_entry_id uuid REFERENCES public.journal_entries(id),
  created_by uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (cash_account_id, period)
);
CREATE INDEX IF NOT EXISTS fx_revaluations_tenant_idx ON public.fx_revaluations(tenant_id, period);

-- Read and written only through the functions below.
ALTER TABLE public.fx_revaluations ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.fx_revaluations FROM anon, authenticated;
GRANT ALL ON public.fx_revaluations TO service_role;

-- What a foreign cash account holds on _day: its own currency and its AZN value in the ledger.
CREATE OR REPLACE FUNCTION private.fx_cash_position(_account uuid, _day date)
RETURNS TABLE(foreign_balance numeric, book_value numeric)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT round(CASE WHEN (a.created_at AT TIME ZONE 'Asia/Baku')::date <= _day THEN coalesce(a.opening_balance, 0) ELSE 0 END
               + coalesce(t.foreign_sum, 0), 2),
         round(CASE WHEN (a.created_at AT TIME ZONE 'Asia/Baku')::date <= _day
                    THEN round(coalesce(a.opening_balance, 0) * coalesce(a.fx_rate, 1), 2) ELSE 0 END
               + coalesce(t.azn_sum, 0)
               + coalesce((SELECT sum(r.difference) FROM public.fx_revaluations r
                            WHERE r.cash_account_id = a.id AND r.period <= _day), 0), 2)
    FROM public.cash_accounts a
    LEFT JOIN LATERAL (
      SELECT sum(CASE WHEN x.direction::text = 'in' THEN x.amount ELSE -x.amount END) AS foreign_sum,
             sum(CASE WHEN x.direction::text = 'in' THEN 1 ELSE -1 END * round(x.amount * coalesce(x.fx_rate, 1), 2)) AS azn_sum
        FROM public.cash_transactions x
       WHERE x.account_id = a.id AND (x.occurred_at AT TIME ZONE 'Asia/Baku')::date <= _day) t ON true
   WHERE a.id = _account
$$;

-- The accounts a month's revaluation covers, with what it would post.
CREATE OR REPLACE FUNCTION private.fx_revaluation_rows(_tenant uuid, _month date)
RETURNS TABLE(cash_account_id uuid, account_name text, currency text, foreign_balance numeric, rate numeric,
  book_value numeric, revalued_value numeric, difference numeric, done boolean, later_done boolean, rate_missing boolean)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  month_end date := (_month + interval '1 month' - interval '1 day')::date;
  a record;
  pos record;
  r numeric;
  done_row public.fx_revaluations%rowtype;
BEGIN
  FOR a IN SELECT c.id, c.name, upper(c.currency) AS currency FROM public.cash_accounts c
            WHERE c.tenant_id = _tenant AND c.is_active AND upper(coalesce(c.currency, 'AZN')) <> 'AZN'
              AND (c.created_at AT TIME ZONE 'Asia/Baku')::date <= month_end
            ORDER BY c.name LOOP
    SELECT * INTO done_row FROM public.fx_revaluations v WHERE v.cash_account_id = a.id AND v.period = _month;
    IF FOUND THEN
      RETURN QUERY SELECT a.id, a.name, a.currency, done_row.foreign_balance, done_row.rate, done_row.book_value,
        round(done_row.foreign_balance * done_row.rate, 2), done_row.difference, true, false, false;
      CONTINUE;
    END IF;
    SELECT * INTO pos FROM private.fx_cash_position(a.id, month_end);
    BEGIN
      r := private.azn_rate(_tenant, a.currency, month_end);
    EXCEPTION WHEN others THEN
      r := NULL;
    END;
    RETURN QUERY SELECT a.id, a.name, a.currency, pos.foreign_balance, r, pos.book_value,
      CASE WHEN r IS NULL THEN NULL ELSE round(pos.foreign_balance * r, 2) END,
      CASE WHEN r IS NULL THEN NULL ELSE round(round(pos.foreign_balance * r, 2) - pos.book_value, 2) END,
      false,
      EXISTS (SELECT 1 FROM public.fx_revaluations v WHERE v.cash_account_id = a.id AND v.period > _month),
      r IS NULL;
  END LOOP;
END;
$$;

CREATE OR REPLACE FUNCTION private.fx_revaluation_month(_period text)
RETURNS date
LANGUAGE plpgsql
STABLE
SET search_path = ''
AS $$
BEGIN
  IF _period IS NULL OR _period !~ '^\d{4}-(0[1-9]|1[0-2])$' THEN RAISE EXCEPTION 'fx_revaluation_period_invalid'; END IF;
  RETURN to_date(_period || '-01', 'YYYY-MM-DD');
END;
$$;

-- What run_fx_revaluation would post for a month (and what it posted, once done).
CREATE OR REPLACE FUNCTION public.fx_revaluation_preview(_tenant_id uuid, _period text)
RETURNS TABLE(cash_account_id uuid, account_name text, currency text, foreign_balance numeric, rate numeric,
  book_value numeric, revalued_value numeric, difference numeric, done boolean, later_done boolean, rate_missing boolean)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF auth.uid() IS NULL OR NOT coalesce(private.has_module_access(_tenant_id, 'accounting', 'view'), false) THEN
    RAISE EXCEPTION 'permission_denied' USING ERRCODE = '42501';
  END IF;
  RETURN QUERY SELECT * FROM private.fx_revaluation_rows(_tenant_id, private.fx_revaluation_month(_period));
END;
$$;

CREATE OR REPLACE FUNCTION public.run_fx_revaluation(_tenant_id uuid, _period text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  month date;
  month_end date;
  item record;
  cash_gl uuid;
  reval_id uuid;
  entry uuid;
  gain numeric := 0;
  loss numeric := 0;
  accounts integer := 0;
BEGIN
  IF auth.uid() IS NULL OR NOT coalesce(private.has_module_access(_tenant_id, 'accounting', 'edit'), false) THEN
    RAISE EXCEPTION 'permission_denied' USING ERRCODE = '42501';
  END IF;
  month := private.fx_revaluation_month(_period);
  IF month >= date_trunc('month', (now() AT TIME ZONE 'Asia/Baku'))::date THEN
    RAISE EXCEPTION 'fx_revaluation_period_not_ended';
  END IF;
  month_end := (month + interval '1 month' - interval '1 day')::date;
  PERFORM pg_advisory_xact_lock(hashtext('fx_revaluation:' || _tenant_id::text));
  FOR item IN SELECT * FROM private.fx_revaluation_rows(_tenant_id, month) LOOP
    CONTINUE WHEN item.done;
    IF item.later_done THEN RAISE EXCEPTION 'fx_revaluation_out_of_order'; END IF;
    IF item.rate_missing THEN RAISE EXCEPTION 'exchange_rate_missing'; END IF;
    PERFORM private.assert_open_accounting_period(_tenant_id, month_end);
    reval_id := gen_random_uuid();
    entry := NULL;
    IF item.difference <> 0 THEN
      SELECT coalesce(a.gl_account_id, private.ledger_account(_tenant_id, CASE WHEN a.type = 'bank' THEN '1010' ELSE '1000' END))
        INTO cash_gl FROM public.cash_accounts a WHERE a.id = item.cash_account_id;
      entry := private.post_ledger_lines(_tenant_id, month_end, item.currency || ' · ' || to_char(month, 'YYYY-MM'),
        'Məzənnə fərqi · ' || item.account_name || ' · ' || to_char(month, 'YYYY-MM'), 'fx_revaluation', reval_id,
        CASE WHEN item.difference > 0 THEN jsonb_build_array(
          jsonb_build_object('account_id', cash_gl, 'debit', item.difference, 'credit', 0, 'memo', 'Məzənnə fərqi'),
          jsonb_build_object('account_id', private.ledger_account(_tenant_id, '4950'), 'debit', 0, 'credit', item.difference, 'memo', 'Məzənnə fərqindən gəlir'))
        ELSE jsonb_build_array(
          jsonb_build_object('account_id', private.ledger_account(_tenant_id, '6950'), 'debit', -item.difference, 'credit', 0, 'memo', 'Məzənnə fərqindən zərər'),
          jsonb_build_object('account_id', cash_gl, 'debit', 0, 'credit', -item.difference, 'memo', 'Məzənnə fərqi')) END);
    END IF;
    INSERT INTO public.fx_revaluations(id, tenant_id, cash_account_id, period, currency, foreign_balance, rate,
        book_value, difference, journal_entry_id, created_by)
      VALUES (reval_id, _tenant_id, item.cash_account_id, month, item.currency, item.foreign_balance, item.rate,
        item.book_value, item.difference, entry, auth.uid());
    accounts := accounts + 1;
    IF item.difference > 0 THEN gain := gain + item.difference; ELSE loss := loss - item.difference; END IF;
  END LOOP;
  IF accounts > 0 THEN
    INSERT INTO public.audit_events(id, tenant_id, actor_id, module, action, detail, payload)
      VALUES (gen_random_uuid()::text, _tenant_id, auth.uid(), 'accounting', 'fx_revaluation',
        'Məzənnə fərqi hesablandı · ' || _period, jsonb_build_object('period', _period, 'accounts', accounts, 'gain', gain, 'loss', loss));
  END IF;
  RETURN jsonb_build_object('period', _period, 'accounts', accounts, 'gain', round(gain, 2), 'loss', round(loss, 2));
END;
$$;

-- Copied from 20261216090000; 4950 and 6950 join the accounts created on first use.
CREATE OR REPLACE FUNCTION private.ledger_account(_tenant uuid, _code text)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE result uuid;
BEGIN
  SELECT id INTO result FROM public.chart_of_accounts WHERE tenant_id = _tenant AND code = _code LIMIT 1;
  IF result IS NOT NULL THEN RETURN result; END IF;
  INSERT INTO public.chart_of_accounts(tenant_id, code, name, type)
  SELECT _tenant, _code, d.name, d.type::public.account_type FROM (VALUES
    ('1000','Kassa','asset'), ('1010','Bank hesabı','asset'), ('1090','Yolda olan pul vəsaitləri','asset'),
    ('1200','Debitor borcları','asset'), ('2050','Mal ehtiyatları','asset'),
    ('2300','Müştəri avansları və geri ödənişlər','liability'), ('3000','Nizamnamə kapitalı','equity'),
    ('4100','Cərimə gəliri','revenue'), ('4900','Digər gəlirlər','revenue'),
    ('6000','Ümumi və inzibati xərclər','expense'), ('6100','Əmək haqqı xərcləri','expense'),
    ('6200','İcarə və kommunal xərclər','expense'), ('6300','Mal itkisi','expense'), ('6900','Digər xərclər','expense'),
    ('2410','Ödəniləcək gəlir vergisi','liability'), ('2420','Ödəniləcək DSMF ayırmaları','liability'),
    ('2430','Ödəniləcək işsizlik sığortası haqları','liability'), ('2440','Ödəniləcək icbari tibbi sığorta haqları','liability'),
    ('2490','Əməkdaşlardan digər tutulmalar','liability'), ('6110','İşəgötürənin sosial ayırmaları','expense'),
    ('1600','Əsas vəsaitlər','asset'), ('1690','Əsas vəsaitlərin yığılmış amortizasiyası','asset'),
    ('6400','Amortizasiya xərcləri','expense'),
    ('4950','Məzənnə fərqindən gəlir','revenue'), ('6950','Məzənnə fərqindən zərər','expense')
  ) d(code, name, type) WHERE d.code = _code
  ON CONFLICT (tenant_id, code) DO NOTHING;
  SELECT id INTO result FROM public.chart_of_accounts WHERE tenant_id = _tenant AND code = _code LIMIT 1;
  IF result IS NULL THEN RAISE EXCEPTION 'ledger_account_missing: %', _code; END IF;
  RETURN result;
END;
$$;

-- Copied from 20261218090000; the cash register counts month-end revaluations.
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
  delivered_advances numeric;
  receivables numeric;
  receivable_accounts uuid[];
  payables numeric;
  payable_accounts uuid[];
  asset_book numeric;
  asset_accounts uuid[];
  checks jsonb := '[]'::jsonb;
BEGIN
  -- In AZN: each opening balance and cash line at the rate it was recorded with, plus month-end revaluations.
  SELECT round(coalesce(sum(round(coalesce(a.opening_balance, 0) * coalesce(a.fx_rate, 1), 2)), 0)
           + coalesce((SELECT sum(CASE WHEN t.direction::text = 'in' THEN 1 ELSE -1 END
                                  * round(t.amount * coalesce(t.fx_rate, 1), 2))
                         FROM public.cash_transactions t WHERE t.tenant_id = _tenant), 0)
           + coalesce((SELECT sum(r.difference) FROM public.fx_revaluations r WHERE r.tenant_id = _tenant), 0), 2)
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

  SELECT round(coalesce(sum(abs(private.order_advance_balance(_tenant, d.order_id))), 0), 2) INTO delivered_advances
    FROM (SELECT DISTINCT ev.order_id FROM public.order_accounting_events ev
           WHERE ev.tenant_id = _tenant AND ev.event_type = 'delivery'
             AND NOT EXISTS (SELECT 1 FROM public.order_accounting_events c
                              WHERE c.order_id = ev.order_id AND c.event_type = 'cancellation')) d;

  receivables := private.receivables_register(_tenant);
  SELECT coalesce(array_agg(c.id), '{}') INTO receivable_accounts
    FROM public.chart_of_accounts c WHERE c.tenant_id = _tenant AND c.code = '1200';

  payables := private.payables_register(_tenant);
  SELECT coalesce(array_agg(c.id), '{}') INTO payable_accounts
    FROM public.chart_of_accounts c WHERE c.tenant_id = _tenant AND c.code = '2200';

  asset_book := private.fixed_assets_book_value(_tenant);
  SELECT coalesce(array_agg(c.id), '{}') INTO asset_accounts
    FROM public.chart_of_accounts c WHERE c.tenant_id = _tenant AND c.code IN ('1600', '1690');

  checks := checks || private.reconciliation_check('cash', 'Kassa ↔ pul vəsaitləri hesabları (1000/1010/1090)',
    cash_register, private.ledger_balance(_tenant, cash_accounts));
  checks := checks || private.reconciliation_check('inventory', 'Anbar dəyəri ↔ 2050 Mal ehtiyatları',
    stock_value, private.ledger_balance(_tenant, stock_accounts));
  checks := checks || private.reconciliation_check('balance', 'Jurnal: debet cəmi ↔ kredit cəmi',
    total_debit, total_credit);
  checks := checks || private.reconciliation_check('entries', 'Balanssız jurnal yazılışları (say)',
    0, unbalanced);
  checks := checks || private.reconciliation_check('advances', 'Təhvil verilmiş satışlarda 2300 avans qalığı (0 olmalıdır)',
    0, delivered_advances);
  checks := checks || private.reconciliation_check('receivables', 'Debitorlar (satış, kredit, faktura) ↔ 1200 Debitor borcları',
    receivables, private.ledger_balance(_tenant, receivable_accounts));
  -- 2200 is a liability: its credit balance is what is owed.
  checks := checks || private.reconciliation_check('payables', 'Təchizatçılar (qəbul, faktura, yükləmə xərcləri) ↔ 2200 Təchizatçı borcları',
    payables, -private.ledger_balance(_tenant, payable_accounts));
  -- 1690 holds a credit balance, so the ledger balance of both is the book value.
  checks := checks || private.reconciliation_check('fixed_assets', 'Əsas vəsaitlərin qalıq dəyəri ↔ 1600 − 1690',
    asset_book, private.ledger_balance(_tenant, asset_accounts));
  RETURN checks;
END;
$$;

REVOKE ALL ON FUNCTION private.fx_cash_position(uuid, date) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION private.fx_revaluation_rows(uuid, date) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION private.fx_revaluation_month(text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION private.ledger_account(uuid, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION private.ledger_reconciliation(uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.fx_revaluation_preview(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.fx_revaluation_preview(uuid, text) TO authenticated, service_role;
REVOKE ALL ON FUNCTION public.run_fx_revaluation(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.run_fx_revaluation(uuid, text) TO authenticated, service_role;

NOTIFY pgrst, 'reload schema';
