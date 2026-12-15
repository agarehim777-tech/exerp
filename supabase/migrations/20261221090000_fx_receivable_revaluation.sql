-- Month-end revaluation of receivables in another currency.
--
-- A sale in USD reaches 1200 at the rate fixed on the sale (20261218090000), and its receipts close 1200 at that
-- same rate, so what the customer still owes stays in the ledger at the sale's rate however the rate moves.
-- run_fx_revaluation now also revalues, for a finished month, every delivered sale in another currency: what is
-- still owed in the sale's currency at the end of the month × that day's rate (the Valyutalar page; USD without
-- one 1.7) against its AZN value in the ledger, and posts the difference dated the last day of the month:
--   gain: Dr 1200 Debitor borcları / Cr 4950 Məzənnə fərqindən gəlir
--   loss: Dr 6950 Məzənnə fərqindən zərər / Cr 1200 Debitor borcları
-- The ledger value counted is the delivery, less the receipts dated up to that day (net of reversals dated up to
-- it), plus the revaluations of earlier months. A sale paid off or cancelled later still carries its earlier
-- revaluations in 1200, so the next month's run takes them back out. Advances received before delivery (2300)
-- are not revalued. Each sale is revalued once per month; a month earlier than one already revalued is refused.
-- The nightly receivables check counts the revaluations, so the register keeps matching 1200.

CREATE TABLE IF NOT EXISTS public.fx_receivable_revaluations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  order_id uuid NOT NULL REFERENCES public.orders(id) ON DELETE CASCADE,
  period date NOT NULL CHECK (period = date_trunc('month', period)::date),
  currency text NOT NULL,
  foreign_balance numeric(18,2) NOT NULL,
  rate numeric(18,6) NOT NULL CHECK (rate > 0),
  book_value numeric(18,2) NOT NULL,
  difference numeric(18,2) NOT NULL,
  journal_entry_id uuid REFERENCES public.journal_entries(id),
  created_by uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (order_id, period)
);
CREATE INDEX IF NOT EXISTS fx_receivable_revaluations_tenant_idx ON public.fx_receivable_revaluations(tenant_id, period);

-- Read and written only through the functions below.
ALTER TABLE public.fx_receivable_revaluations ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.fx_receivable_revaluations FROM anon, authenticated;
GRANT ALL ON public.fx_receivable_revaluations TO service_role;

-- What a sale in another currency is still owed on _day: in its own currency and at its AZN value in 1200.
CREATE OR REPLACE FUNCTION private.fx_order_position(_order uuid, _day date)
RETURNS TABLE(foreign_balance numeric, book_value numeric)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT round(CASE WHEN d.amount IS NOT NULL AND c.found IS NULL THEN o.total - coalesce(r.foreign_sum, 0) ELSE 0 END, 2),
         round(CASE WHEN d.amount IS NOT NULL AND c.found IS NULL THEN d.amount - coalesce(r.azn_sum, 0) ELSE 0 END
               + coalesce((SELECT sum(v.difference) FROM public.fx_receivable_revaluations v
                            WHERE v.order_id = o.id AND v.period <= _day), 0), 2)
    FROM public.orders o
    LEFT JOIN LATERAL (
      SELECT coalesce(ev.amount, o.total) AS amount FROM public.order_accounting_events ev
        JOIN public.journal_entries e ON e.id = ev.journal_entry_id
       WHERE ev.order_id = o.id AND ev.event_type = 'delivery' AND e.entry_date <= _day LIMIT 1) d ON true
    LEFT JOIN LATERAL (
      SELECT true AS found FROM public.order_accounting_events ev
        JOIN public.journal_entries e ON e.id = ev.journal_entry_id
       WHERE ev.order_id = o.id AND ev.event_type = 'cancellation' AND e.entry_date <= _day LIMIT 1) c ON true
    LEFT JOIN LATERAL (
      SELECT sum(t.amount) AS foreign_sum, sum(round(t.amount * coalesce(t.fx_rate, 1), 2)) AS azn_sum
        FROM public.cash_transactions t
       WHERE t.tenant_id = o.tenant_id AND t.reversal_of IS NULL AND t.direction::text = 'in'
         AND t.category IN ('sales_payment', 'receivable_payment')
         AND (t.reference_id = o.id OR (t.reference_id IS NULL AND t.reference = o.order_no))
         AND (t.occurred_at AT TIME ZONE 'Asia/Baku')::date <= _day
         AND NOT EXISTS (SELECT 1 FROM public.cash_transactions x
                          WHERE x.tenant_id = o.tenant_id AND x.reversal_of = t.id
                            AND (x.occurred_at AT TIME ZONE 'Asia/Baku')::date <= _day)) r ON true
   WHERE o.id = _order
$$;

-- The sales a month's revaluation covers, with what it would post.
CREATE OR REPLACE FUNCTION private.fx_receivable_revaluation_rows(_tenant uuid, _month date)
RETURNS TABLE(order_id uuid, order_no text, customer_name text, currency text, foreign_balance numeric, rate numeric,
  book_value numeric, revalued_value numeric, difference numeric, done boolean, later_done boolean, rate_missing boolean)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  month_end date := (_month + interval '1 month' - interval '1 day')::date;
  o record;
  pos record;
  r numeric;
  done_row public.fx_receivable_revaluations%rowtype;
BEGIN
  FOR o IN SELECT s.id, s.order_no::text AS order_no, coalesce(cu.name, '')::text AS customer_name,
                  upper(trim(s.currency)) AS currency
             FROM public.orders s
             LEFT JOIN public.customers cu ON cu.id = s.customer_id
            WHERE s.tenant_id = _tenant AND upper(trim(coalesce(s.currency, 'AZN'))) <> 'AZN'
              AND EXISTS (SELECT 1 FROM public.order_accounting_events ev
                           WHERE ev.order_id = s.id AND ev.event_type = 'delivery')
            ORDER BY s.order_no LOOP
    SELECT * INTO done_row FROM public.fx_receivable_revaluations v WHERE v.order_id = o.id AND v.period = _month;
    IF FOUND THEN
      RETURN QUERY SELECT o.id, o.order_no, o.customer_name, o.currency, done_row.foreign_balance, done_row.rate,
        done_row.book_value, round(done_row.foreign_balance * done_row.rate, 2), done_row.difference, true, false, false;
      CONTINUE;
    END IF;
    SELECT * INTO pos FROM private.fx_order_position(o.id, month_end);
    CONTINUE WHEN pos.foreign_balance = 0 AND pos.book_value = 0;
    BEGIN
      r := private.azn_rate(_tenant, o.currency, month_end);
    EXCEPTION WHEN others THEN
      r := NULL;
    END;
    RETURN QUERY SELECT o.id, o.order_no, o.customer_name, o.currency, pos.foreign_balance, r, pos.book_value,
      CASE WHEN r IS NULL THEN NULL ELSE round(pos.foreign_balance * r, 2) END,
      CASE WHEN r IS NULL THEN NULL ELSE round(round(pos.foreign_balance * r, 2) - pos.book_value, 2) END,
      false,
      EXISTS (SELECT 1 FROM public.fx_receivable_revaluations v WHERE v.order_id = o.id AND v.period > _month),
      r IS NULL;
  END LOOP;
END;
$$;

-- What run_fx_revaluation would post on receivables for a month (and what it posted, once done).
CREATE OR REPLACE FUNCTION public.fx_receivable_revaluation_preview(_tenant_id uuid, _period text)
RETURNS TABLE(order_id uuid, order_no text, customer_name text, currency text, foreign_balance numeric, rate numeric,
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
  RETURN QUERY SELECT * FROM private.fx_receivable_revaluation_rows(_tenant_id, private.fx_revaluation_month(_period));
END;
$$;

-- Copied from 20261219090000; also revalues receivables in another currency.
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
  ar_gl uuid;
  reval_id uuid;
  entry uuid;
  gain numeric := 0;
  loss numeric := 0;
  accounts integer := 0;
  receivables integer := 0;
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
  FOR item IN SELECT * FROM private.fx_receivable_revaluation_rows(_tenant_id, month) LOOP
    CONTINUE WHEN item.done;
    IF item.later_done THEN RAISE EXCEPTION 'fx_revaluation_out_of_order'; END IF;
    IF item.rate_missing THEN RAISE EXCEPTION 'exchange_rate_missing'; END IF;
    PERFORM private.assert_open_accounting_period(_tenant_id, month_end);
    reval_id := gen_random_uuid();
    entry := NULL;
    IF item.difference <> 0 THEN
      ar_gl := public.gl_account_by_code(_tenant_id, '1200');
      entry := private.post_ledger_lines(_tenant_id, month_end, item.order_no || ' · ' || to_char(month, 'YYYY-MM'),
        'Məzənnə fərqi · debitor · ' || item.order_no || ' · ' || to_char(month, 'YYYY-MM'), 'fx_receivable_revaluation', reval_id,
        CASE WHEN item.difference > 0 THEN jsonb_build_array(
          jsonb_build_object('account_id', ar_gl, 'debit', item.difference, 'credit', 0, 'memo', 'Məzənnə fərqi'),
          jsonb_build_object('account_id', private.ledger_account(_tenant_id, '4950'), 'debit', 0, 'credit', item.difference, 'memo', 'Məzənnə fərqindən gəlir'))
        ELSE jsonb_build_array(
          jsonb_build_object('account_id', private.ledger_account(_tenant_id, '6950'), 'debit', -item.difference, 'credit', 0, 'memo', 'Məzənnə fərqindən zərər'),
          jsonb_build_object('account_id', ar_gl, 'debit', 0, 'credit', -item.difference, 'memo', 'Məzənnə fərqi')) END);
    END IF;
    INSERT INTO public.fx_receivable_revaluations(id, tenant_id, order_id, period, currency, foreign_balance, rate,
        book_value, difference, journal_entry_id, created_by)
      VALUES (reval_id, _tenant_id, item.order_id, month, item.currency, item.foreign_balance, item.rate,
        item.book_value, item.difference, entry, auth.uid());
    receivables := receivables + 1;
    IF item.difference > 0 THEN gain := gain + item.difference; ELSE loss := loss - item.difference; END IF;
  END LOOP;
  IF accounts + receivables > 0 THEN
    INSERT INTO public.audit_events(id, tenant_id, actor_id, module, action, detail, payload)
      VALUES (gen_random_uuid()::text, _tenant_id, auth.uid(), 'accounting', 'fx_revaluation',
        'Məzənnə fərqi hesablandı · ' || _period,
        jsonb_build_object('period', _period, 'accounts', accounts, 'receivables', receivables, 'gain', gain, 'loss', loss));
  END IF;
  RETURN jsonb_build_object('period', _period, 'accounts', accounts, 'receivables', receivables,
    'gain', round(gain, 2), 'loss', round(loss, 2));
END;
$$;

-- Copied from 20261218090000; month-end revaluations of receivables count.
CREATE OR REPLACE FUNCTION private.receivables_register(_tenant uuid)
RETURNS numeric
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  WITH delivered AS (
    SELECT ev.order_id, o.order_no, round(coalesce(ev.amount, o.total, 0), 2) AS amount
      FROM public.order_accounting_events ev
      JOIN public.orders o ON o.id = ev.order_id
     WHERE ev.tenant_id = _tenant AND ev.event_type = 'delivery'
       AND NOT EXISTS (SELECT 1 FROM public.order_accounting_events c
                        WHERE c.order_id = ev.order_id AND c.event_type = 'cancellation')
  ), contracts AS (
    SELECT c.id, c.order_id FROM public.credit_contracts c JOIN delivered d ON d.order_id = c.order_id
     WHERE c.tenant_id = _tenant
  ), receipts AS (
    SELECT t.id, round(t.amount * coalesce(t.fx_rate, 1), 2) AS amount FROM public.cash_transactions t JOIN delivered d
        ON t.reference_id = d.order_id OR (t.reference_id IS NULL AND t.reference = d.order_no)
     WHERE t.tenant_id = _tenant AND t.reversal_of IS NULL AND t.direction::text = 'in'
       AND t.category IN ('sales_payment', 'receivable_payment')
    UNION ALL
    SELECT t.id, round(t.amount * coalesce(t.fx_rate, 1), 2) FROM public.cash_transactions t JOIN contracts c ON t.reference_id = c.id
     WHERE t.tenant_id = _tenant AND t.reversal_of IS NULL AND t.category = 'credit_initial'
    UNION ALL
    SELECT t.id, round(t.amount, 2) - least(round(t.amount, 2), round(coalesce(p.penalty_amount, 0), 2))
      FROM public.cash_transactions t
      JOIN public.credit_payments p ON p.id = t.reference_id
      JOIN contracts c ON c.id = p.credit_id
     WHERE t.tenant_id = _tenant AND t.reversal_of IS NULL AND t.category = 'credit_payment'
  )
  SELECT round(
      coalesce((SELECT sum(amount) FROM delivered), 0)
    - coalesce((SELECT sum(r.amount) FROM receipts r
                 WHERE NOT EXISTS (SELECT 1 FROM public.cash_transactions x
                                    WHERE x.tenant_id = _tenant AND x.reversal_of = r.id)), 0)
    + coalesce((SELECT sum(greatest(0, coalesce(i.principal_due, 0) - coalesce(i.principal_paid, 0)))
                  FROM public.credit_installments i JOIN public.credit_contracts c ON c.id = i.credit_id
                 WHERE c.tenant_id = _tenant AND c.order_id IS NULL
                   AND c.status NOT IN ('closed', 'cancelled') AND i.status <> 'waived'), 0)
    + coalesce((SELECT sum(s.total - coalesce(s.paid_amount, 0)) FROM public.sales_invoices s
                 WHERE s.tenant_id = _tenant AND s.order_id IS NULL AND s.posted
                   AND s.status::text <> 'cancelled'), 0)
    + coalesce((SELECT sum(v.difference) FROM public.fx_receivable_revaluations v WHERE v.tenant_id = _tenant), 0), 2)
$$;

REVOKE ALL ON FUNCTION private.fx_order_position(uuid, date) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION private.fx_receivable_revaluation_rows(uuid, date) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION private.receivables_register(uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.fx_receivable_revaluation_preview(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.fx_receivable_revaluation_preview(uuid, text) TO authenticated, service_role;
REVOKE ALL ON FUNCTION public.run_fx_revaluation(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.run_fx_revaluation(uuid, text) TO authenticated, service_role;

NOTIFY pgrst, 'reload schema';
