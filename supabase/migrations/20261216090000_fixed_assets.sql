-- Fixed assets and depreciation.
--
-- The ERP had no register of fixed assets: equipment, vehicles or furniture bought from a cash account went to
-- 6000/6900 as an ordinary expense in one month. Now:
--   * register_fixed_asset records an asset (cost, salvage value, useful life in months). Bought from a cash
--     account it writes a cash line 'fixed_asset_purchase' (Dr 1600 Əsas vəsaitlər / Cr cash). An asset the
--     company already owns (no cash account) is brought in with its depreciation to date:
--     Dr 1600 cost / Cr 1690 accumulated / Cr 3000 the rest.
--   * run_fixed_asset_depreciation posts straight-line depreciation for every month up to a finished month:
--     Dr 6400 Amortizasiya xərcləri / Cr 1690, one entry per asset and month, from the month after acquisition.
--     The monthly amount is (cost − salvage) / life; the last month takes what is left.
--   * dispose_fixed_asset sells or writes off an asset: depreciation is first brought up to the month before,
--     the sale price (if any) comes in through a cash line 'fixed_asset_sale' (Dr cash / Cr 1600), and
--     Dr 1690 accumulated / Cr 1600 the rest of the cost, with the gain (Cr 4900) or loss (Dr 6900).
--   * cancel_fixed_asset undoes a registration made by mistake, while no depreciation is posted.
-- Fixed asset cash lines cannot be edited, deleted, reversed or written by hand, and 1600/1690 are closed to
-- manual journals. The nightly ledger check compares the register's book value with 1600 − 1690.

CREATE TABLE IF NOT EXISTS public.fixed_assets (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  asset_no text NOT NULL,
  name text NOT NULL CHECK (length(trim(name)) BETWEEN 1 AND 200),
  category text NOT NULL DEFAULT 'equipment'
    CHECK (category IN ('equipment', 'vehicle', 'furniture', 'computer', 'building', 'other')),
  acquired_on date NOT NULL,
  cost numeric(14,2) NOT NULL CHECK (cost > 0),
  salvage_value numeric(14,2) NOT NULL DEFAULT 0 CHECK (salvage_value >= 0),
  useful_life_months integer NOT NULL CHECK (useful_life_months BETWEEN 1 AND 600),
  opening_accumulated numeric(14,2) NOT NULL DEFAULT 0 CHECK (opening_accumulated >= 0),
  funding text NOT NULL CHECK (funding IN ('cash', 'existing')),
  cash_account_id uuid REFERENCES public.cash_accounts(id),
  purchase_cash_id uuid,
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'disposed', 'cancelled')),
  disposed_on date,
  disposal_amount numeric(14,2),
  disposal_cash_id uuid,
  disposal_entry_id uuid,
  notes text,
  created_by uuid DEFAULT auth.uid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT fixed_assets_salvage_below_cost CHECK (salvage_value < cost),
  CONSTRAINT fixed_assets_opening_within_base CHECK (opening_accumulated <= cost - salvage_value),
  UNIQUE (tenant_id, asset_no)
);
CREATE INDEX IF NOT EXISTS fixed_assets_tenant_idx ON public.fixed_assets(tenant_id, status);

CREATE TABLE IF NOT EXISTS public.fixed_asset_depreciation (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  asset_id uuid NOT NULL REFERENCES public.fixed_assets(id) ON DELETE CASCADE,
  period date NOT NULL CHECK (period = date_trunc('month', period)::date),
  amount numeric(14,2) NOT NULL CHECK (amount > 0),
  journal_entry_id uuid,
  created_by uuid DEFAULT auth.uid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (asset_id, period)
);
CREATE INDEX IF NOT EXISTS fixed_asset_depreciation_tenant_idx ON public.fixed_asset_depreciation(tenant_id, period);

-- Read and written only through the functions below.
ALTER TABLE public.fixed_assets ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.fixed_asset_depreciation ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.fixed_assets, public.fixed_asset_depreciation FROM anon, authenticated;
GRANT ALL ON public.fixed_assets, public.fixed_asset_depreciation TO service_role;

-- Depreciation posted so far (with what was brought in), per asset.
CREATE OR REPLACE FUNCTION private.fixed_asset_accumulated(_asset uuid)
RETURNS numeric
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT round(a.opening_accumulated + coalesce((SELECT sum(d.amount) FROM public.fixed_asset_depreciation d
                                                  WHERE d.asset_id = a.id), 0), 2)
    FROM public.fixed_assets a WHERE a.id = _asset
$$;

-- What 1600 − 1690 should hold: the book value of the assets still owned.
CREATE OR REPLACE FUNCTION private.fixed_assets_book_value(_tenant uuid)
RETURNS numeric
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT round(coalesce(sum(a.cost - private.fixed_asset_accumulated(a.id)), 0), 2)
    FROM public.fixed_assets a WHERE a.tenant_id = _tenant AND a.status = 'active'
$$;

-- Posts the depreciation an active asset still owes for every month up to _through (a month's first day).
-- Returns what was posted.
CREATE OR REPLACE FUNCTION private.depreciate_fixed_asset(_asset uuid, _through date)
RETURNS numeric
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  a public.fixed_assets%rowtype;
  month date;
  monthly numeric;
  remaining numeric;
  amount numeric;
  dep_id uuid;
  entry uuid;
  posted numeric := 0;
  month_end date;
BEGIN
  SELECT * INTO a FROM public.fixed_assets WHERE id = _asset FOR UPDATE;
  IF NOT FOUND OR a.status <> 'active' THEN RETURN 0; END IF;
  monthly := round((a.cost - a.salvage_value) / a.useful_life_months, 2);
  remaining := round(a.cost - a.salvage_value - private.fixed_asset_accumulated(a.id), 2);
  SELECT coalesce((max(d.period) + interval '1 month')::date,
                  (date_trunc('month', a.acquired_on) + interval '1 month')::date)
    INTO month FROM public.fixed_asset_depreciation d WHERE d.asset_id = a.id;
  WHILE month <= _through AND remaining > 0 LOOP
    -- The month of the useful life that this is (1 = the month after acquisition); the last one takes the rest.
    IF (extract(year FROM age(month, (date_trunc('month', a.acquired_on) + interval '1 month')::date)) * 12
        + extract(month FROM age(month, (date_trunc('month', a.acquired_on) + interval '1 month')::date)) + 1)
       >= a.useful_life_months THEN
      amount := remaining;
    ELSE
      amount := least(monthly, remaining);
    END IF;
    month_end := (month + interval '1 month' - interval '1 day')::date;
    PERFORM private.assert_open_accounting_period(a.tenant_id, month_end);
    dep_id := gen_random_uuid();
    entry := private.post_ledger_lines(a.tenant_id, month_end, a.asset_no,
      'Amortizasiya · ' || a.name || ' · ' || to_char(month, 'YYYY-MM'), 'fixed_asset_depreciation', dep_id,
      jsonb_build_array(
        jsonb_build_object('account_id', private.ledger_account(a.tenant_id, '6400'), 'debit', amount, 'credit', 0, 'memo', 'Amortizasiya'),
        jsonb_build_object('account_id', private.ledger_account(a.tenant_id, '1690'), 'debit', 0, 'credit', amount, 'memo', 'Yığılmış amortizasiya')));
    INSERT INTO public.fixed_asset_depreciation(id, tenant_id, asset_id, period, amount, journal_entry_id)
      VALUES (dep_id, a.tenant_id, a.id, month, amount, entry);
    posted := posted + amount;
    remaining := round(remaining - amount, 2);
    month := (month + interval '1 month')::date;
  END LOOP;
  RETURN posted;
END;
$$;

-- Copied from 20261212090000; the fixed asset lines are new.
CREATE OR REPLACE FUNCTION private.cash_entry_description(tx public.cash_transactions)
RETURNS text
LANGUAGE sql
IMMUTABLE
SET search_path = ''
AS $$
  SELECT CASE
    WHEN tx.reversal_of IS NOT NULL THEN 'Kassa əməliyyatının ləğvi'
    WHEN tx.category = 'expense' THEN 'Kassa xərci'
    WHEN tx.category = 'credit_payment' THEN 'Kredit ödənişi'
    WHEN tx.category = 'credit_initial' THEN 'Kredit üzrə ilkin ödəniş'
    WHEN tx.category IN ('sales_payment', 'receivable_payment') THEN 'Satış ödənişi'
    WHEN tx.category = 'internal_transfer' THEN 'Kassalar arası köçürmə'
    WHEN tx.category = 'payroll_tax' THEN 'Əmək haqqı üzrə vergi və sığorta ödənişi'
    WHEN tx.category = 'vat_payment' THEN 'ƏDV ödənişi'
    WHEN tx.category = 'shipment_cost_payment' THEN 'Yükləmə xərcinin ödənişi'
    WHEN tx.category = 'fixed_asset_purchase' THEN 'Əsas vəsaitin alınması'
    WHEN tx.category = 'fixed_asset_sale' THEN 'Əsas vəsaitin satışı'
    WHEN tx.category = 'fixed_asset_cancel' THEN 'Əsas vəsaitin qeydiyyatının ləğvi'
    WHEN tx.direction = 'in' THEN 'Digər mədaxil' ELSE 'Digər məxaric' END
$$;

-- Copied from 20261212090000; the fixed asset branch is new.
CREATE OR REPLACE FUNCTION private.cash_gl_lines(tx public.cash_transactions)
RETURNS TABLE(account_id uuid, debit numeric, credit numeric, memo text)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  cash_gl uuid;
  amount numeric := round(coalesce(tx.amount, 0), 2);
  original public.cash_transactions%rowtype;
  order_id uuid;
  payment public.credit_payments%rowtype;
  expense_category text;
  counter_code text;
  splits jsonb := '[]'::jsonb;
  item jsonb;
BEGIN
  IF amount <= 0 OR tx.category IN ('invoice_payment', 'vendor_invoice_payment', 'sales_refund') THEN RETURN; END IF;

  -- A reversal mirrors what the reversed operation posted (nothing when its writer posts on its own).
  IF tx.reversal_of IS NOT NULL THEN
    SELECT * INTO original FROM public.cash_transactions WHERE id = tx.reversal_of;
    IF NOT FOUND THEN RETURN; END IF;
    -- A receipt taken before delivery sits in 1200 once the sale is delivered (the delivery moved it there), so
    -- reversing it afterwards debits 1200, not 2300.
    RETURN QUERY SELECT private.receipt_account_now(original, l.account_id, tx.created_at), l.credit, l.debit,
        'Ləğv: ' || coalesce(l.memo, '')
      FROM private.cash_gl_lines(original) l;
    RETURN;
  END IF;
  IF tx.category = 'transaction_reversal' THEN RETURN; END IF;

  SELECT coalesce(a.gl_account_id, private.ledger_account(tx.tenant_id, CASE WHEN a.type = 'bank' THEN '1010' ELSE '1000' END))
    INTO cash_gl FROM public.cash_accounts a WHERE a.id = tx.account_id;
  IF cash_gl IS NULL THEN RETURN; END IF;

  IF tx.category = 'credit_payment' THEN
    SELECT * INTO payment FROM public.credit_payments WHERE id = tx.reference_id;
    SELECT c.order_id INTO order_id FROM public.credit_contracts c WHERE c.id = payment.credit_id;
    IF coalesce(payment.penalty_amount, 0) > 0 THEN
      splits := splits || jsonb_build_object('account', private.ledger_account(tx.tenant_id, '4100'),
        'amount', least(amount, round(payment.penalty_amount, 2)), 'memo', 'Cərimə');
    END IF;
    splits := splits || jsonb_build_object('account', private.sale_receipt_account(tx.tenant_id, order_id, tx.created_at),
      'amount', amount - least(amount, round(coalesce(payment.penalty_amount, 0), 2)), 'memo', 'Kredit ödənişi');
  ELSIF tx.category IN ('sales_payment', 'receivable_payment', 'credit_initial') THEN
    IF tx.category = 'credit_initial' THEN
      SELECT c.order_id INTO order_id FROM public.credit_contracts c WHERE c.id = tx.reference_id;
    ELSE
      SELECT o.id INTO order_id FROM public.orders o
       WHERE o.tenant_id = tx.tenant_id
         AND (o.id = tx.reference_id OR (tx.reference_id IS NULL AND o.order_no = tx.reference))
       LIMIT 1;
    END IF;
    splits := jsonb_build_array(jsonb_build_object('account', private.sale_receipt_account(tx.tenant_id, order_id, tx.created_at),
      'amount', amount, 'memo', CASE WHEN tx.category = 'credit_initial' THEN 'İlkin ödəniş' ELSE 'Satış ödənişi' END));
  ELSIF tx.category = 'payroll_tax' THEN
    -- Paying a payroll tax or insurance liability (pay_payroll_taxes): the liability account is in the reference.
    counter_code := split_part(coalesce(tx.reference, ''), ':', 3);
    IF counter_code NOT IN ('2410', '2420', '2430', '2440') THEN counter_code := '6900'; END IF;
    splits := jsonb_build_array(jsonb_build_object('account', private.ledger_account(tx.tenant_id, counter_code),
      'amount', amount, 'memo', private.payroll_liability_name(counter_code)));
  ELSIF tx.category = 'vat_payment' THEN
    -- Paying VAT (pay_vat): settles output VAT.
    splits := jsonb_build_array(jsonb_build_object('account', private.ledger_account(tx.tenant_id, '2100'),
      'amount', amount, 'memo', 'ƏDV ödənişi'));
  ELSIF tx.category = 'shipment_cost_payment' THEN
    -- Paying a landed cost of a shipment (pay_shipment_cost): settles what the receipt credited to 2200.
    splits := jsonb_build_array(jsonb_build_object('account', private.ledger_account(tx.tenant_id, '2200'),
      'amount', amount, 'memo', 'Yükləmə xərci'));
  ELSIF tx.category IN ('fixed_asset_purchase', 'fixed_asset_sale', 'fixed_asset_cancel') THEN
    -- Buying a fixed asset debits 1600; selling it or cancelling its registration credits 1600
    -- (register_fixed_asset, dispose_fixed_asset, cancel_fixed_asset).
    splits := jsonb_build_array(jsonb_build_object('account', private.ledger_account(tx.tenant_id, '1600'),
      'amount', amount, 'memo', 'Əsas vəsait'));
  ELSIF tx.category IN ('expense', 'expense_reversal') THEN
    SELECT e.category INTO expense_category FROM public.expenses e
     WHERE e.tenant_id = tx.tenant_id
       AND (e.cash_transaction_id = tx.id OR e.id = tx.reference_id
            OR tx.reference IN ('EXPENSE:' || e.id::text, 'EXPENSE:' || e.expense_no,
                                'EXPENSE-REVERSAL:' || e.id::text, 'EXPENSE-REVERSAL:' || e.expense_no))
     LIMIT 1;
    expense_category := lower(coalesce(expense_category, ''));
    counter_code := CASE
      WHEN expense_category ~ '(əmək haqq|maaş|kpi|bonus)' THEN '6100'
      WHEN expense_category ~ '(icarə|kommunal)' THEN '6200'
      ELSE '6000' END;
    splits := jsonb_build_array(jsonb_build_object('account', private.ledger_account(tx.tenant_id, counter_code),
      'amount', amount, 'memo', 'Xərc'));
  ELSIF tx.category = 'internal_transfer' THEN
    splits := jsonb_build_array(jsonb_build_object('account', private.ledger_account(tx.tenant_id, '1090'),
      'amount', amount, 'memo', 'Kassalar arası köçürmə'));
  ELSE
    splits := jsonb_build_array(jsonb_build_object(
      'account', private.ledger_account(tx.tenant_id, CASE WHEN tx.direction = 'in' THEN '4900' ELSE '6900' END),
      'amount', amount, 'memo', CASE WHEN tx.direction = 'in' THEN 'Digər mədaxil' ELSE 'Digər məxaric' END));
  END IF;

  IF tx.direction = 'in' THEN
    RETURN QUERY SELECT cash_gl, amount, 0::numeric, 'Kassa/bank'::text;
    FOR item IN SELECT * FROM jsonb_array_elements(splits) LOOP
      IF (item->>'amount')::numeric > 0 THEN
        RETURN QUERY SELECT (item->>'account')::uuid, 0::numeric, (item->>'amount')::numeric, item->>'memo';
      END IF;
    END LOOP;
  ELSE
    FOR item IN SELECT * FROM jsonb_array_elements(splits) LOOP
      IF (item->>'amount')::numeric > 0 THEN
        RETURN QUERY SELECT (item->>'account')::uuid, (item->>'amount')::numeric, 0::numeric, item->>'memo';
      END IF;
    END LOOP;
    RETURN QUERY SELECT cash_gl, 0::numeric, amount, 'Kassa/bank'::text;
  END IF;
END;
$$;

-- Copied from 20261212090000; the fixed asset categories are reserved.
CREATE OR REPLACE FUNCTION public.post_manual_cash_transaction(
  _tenant_id uuid, _transaction_no text, _account_id uuid, _direction text, _amount numeric,
  _category text, _description text DEFAULT NULL, _customer_id uuid DEFAULT NULL,
  _counterparty text DEFAULT NULL, _occurred_at date DEFAULT NULL)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_account public.cash_accounts%rowtype;
  v_existing public.cash_transactions%rowtype;
  v_id uuid;
  v_amount numeric := round(_amount, 2);
  v_category text := nullif(trim(_category), '');
  v_no text := nullif(trim(_transaction_no), '');
  v_counterparty text := nullif(trim(_counterparty), '');
BEGIN
  IF auth.uid() IS NULL OR NOT coalesce(private.has_module_access(_tenant_id, 'finance', 'edit'), false) THEN
    RAISE EXCEPTION 'permission_denied' USING ERRCODE = '42501';
  END IF;
  IF v_no IS NULL OR length(v_no) > 80 THEN RAISE EXCEPTION 'cash_transaction_no_required'; END IF;
  IF _direction NOT IN ('in', 'out') THEN RAISE EXCEPTION 'cash_direction_invalid'; END IF;
  IF v_amount IS NULL OR v_amount <= 0 OR _amount::text IN ('NaN', 'Infinity', '-Infinity') THEN
    RAISE EXCEPTION 'cash_amount_invalid';
  END IF;
  IF v_category IS NULL OR length(v_category) > 120 THEN RAISE EXCEPTION 'cash_category_required'; END IF;
  IF lower(v_category) IN ('sales_payment', 'credit_payment', 'credit_initial', 'receivable_payment',
      'internal_transfer', 'vendor_payment', 'expense', 'invoice_payment', 'sales_refund', 'salary', 'payroll',
      'payroll_tax', 'vat_payment', 'shipment_cost_payment', 'vendor_invoice_payment',
      'fixed_asset_purchase', 'fixed_asset_sale', 'fixed_asset_cancel') THEN
    RAISE EXCEPTION 'cash_category_reserved';
  END IF;

  SELECT * INTO v_existing FROM public.cash_transactions WHERE tenant_id = _tenant_id AND transaction_no = v_no;
  IF FOUND THEN
    IF v_existing.account_id = _account_id AND v_existing.direction = _direction AND v_existing.amount = v_amount
      AND v_existing.category = v_category THEN
      RETURN v_existing.id;
    END IF;
    RAISE EXCEPTION 'cash_transaction_no_taken';
  END IF;

  SELECT * INTO v_account FROM public.cash_accounts WHERE id = _account_id AND tenant_id = _tenant_id AND is_active;
  IF NOT FOUND THEN RAISE EXCEPTION 'cash_account_not_found'; END IF;
  IF _customer_id IS NOT NULL THEN
    SELECT coalesce(v_counterparty, c.name) INTO v_counterparty FROM public.customers c
      WHERE c.id = _customer_id AND c.tenant_id = _tenant_id;
    IF NOT FOUND THEN RAISE EXCEPTION 'customer_not_found'; END IF;
  END IF;

  INSERT INTO public.cash_transactions(tenant_id, account_id, transaction_no, direction, amount, category,
      description, occurred_at, customer_id, counterparty, currency)
    VALUES (_tenant_id, _account_id, v_no, _direction, v_amount, v_category, nullif(trim(_description), ''),
      coalesce(_occurred_at::timestamptz, now()), _customer_id, v_counterparty, v_account.currency)
    RETURNING id INTO v_id;
  RETURN v_id;
END;
$$;

-- Copied from 20261210090000; 1600, 1690 and 6400 join the accounts created on first use.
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
    ('6400','Amortizasiya xərcləri','expense')
  ) d(code, name, type) WHERE d.code = _code
  ON CONFLICT (tenant_id, code) DO NOTHING;
  SELECT id INTO result FROM public.chart_of_accounts WHERE tenant_id = _tenant AND code = _code LIMIT 1;
  IF result IS NULL THEN RAISE EXCEPTION 'ledger_account_missing: %', _code; END IF;
  RETURN result;
END;
$$;

-- Copied from 20261215090000; 1600 and 1690 change only through fixed asset documents.
CREATE OR REPLACE FUNCTION private.is_control_account(_tenant uuid, _account uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO ''
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.chart_of_accounts c
     WHERE c.id = _account AND c.tenant_id = _tenant
       AND (c.code IN ('1000', '1010', '1090', '1200', '1600', '1690', '2050', '2200', '2300')
            OR c.id IN (SELECT a.gl_account_id FROM public.cash_accounts a
                         WHERE a.tenant_id = _tenant AND a.gl_account_id IS NOT NULL)));
$$;

-- Copied from 20261213090000; the fixed assets check is new.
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

-- What a cash account holds now.
CREATE OR REPLACE FUNCTION private.cash_account_available(_account uuid)
RETURNS numeric
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT coalesce(a.opening_balance, 0)
       + coalesce((SELECT sum(CASE WHEN t.direction::text = 'in' THEN t.amount ELSE -t.amount END)
                     FROM public.cash_transactions t WHERE t.tenant_id = a.tenant_id AND t.account_id = a.id), 0)
    FROM public.cash_accounts a WHERE a.id = _account
$$;

-- Writes a fixed asset cash line (the guard below lets only these functions write them).
CREATE OR REPLACE FUNCTION private.fixed_asset_cash(_asset public.fixed_assets, _account public.cash_accounts,
  _direction text, _amount numeric, _category text, _prefix text, _description text, _on date)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE cash_id uuid := gen_random_uuid();
BEGIN
  PERFORM set_config('app.fixed_asset_cash', 'on', true);
  INSERT INTO public.cash_transactions(id, tenant_id, transaction_no, account_id, direction, amount, currency, category,
      reference_type, reference_id, reference, description, occurred_at, created_by)
    VALUES (cash_id, _asset.tenant_id, _prefix || '-' || cash_id::text, _account.id, _direction, _amount, _account.currency,
      _category, 'fixed_asset', _asset.id, _asset.asset_no, _description || ' · ' || _asset.asset_no || ' · ' || _asset.name,
      CASE WHEN _on = (now() AT TIME ZONE 'Asia/Baku')::date THEN now() ELSE (_on::timestamp + interval '12 hours') AT TIME ZONE 'Asia/Baku' END,
      auth.uid());
  PERFORM set_config('app.fixed_asset_cash', 'off', true);
  RETURN cash_id;
END;
$$;

-- An active AZN cash account of the company that holds at least _need (locked for the payment).
CREATE OR REPLACE FUNCTION private.fixed_asset_cash_account(_tenant uuid, _account uuid, _need numeric)
RETURNS public.cash_accounts
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE account public.cash_accounts%rowtype;
BEGIN
  SELECT * INTO account FROM public.cash_accounts WHERE id = _account AND tenant_id = _tenant AND is_active FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'account_not_found'; END IF;
  IF account.currency <> 'AZN' THEN RAISE EXCEPTION 'currency_mismatch'; END IF;
  IF _need > 0 AND _need > private.cash_account_available(account.id) THEN RAISE EXCEPTION 'insufficient_funds'; END IF;
  RETURN account;
END;
$$;

CREATE OR REPLACE FUNCTION public.register_fixed_asset(
  _tenant_id uuid, _name text, _category text, _acquired_on date, _cost numeric, _salvage_value numeric,
  _useful_life_months integer, _account_id uuid DEFAULT NULL, _opening_accumulated numeric DEFAULT 0,
  _notes text DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  today date := (now() AT TIME ZONE 'Asia/Baku')::date;
  v_cost numeric := round(_cost, 2);
  v_salvage numeric := round(coalesce(_salvage_value, 0), 2);
  v_opening numeric := round(coalesce(_opening_accumulated, 0), 2);
  v_no text;
  asset public.fixed_assets%rowtype;
  account public.cash_accounts%rowtype;
  cash_id uuid;
BEGIN
  IF auth.uid() IS NULL OR NOT coalesce(private.has_module_access(_tenant_id, 'accounting', 'edit'), false)
     OR (_account_id IS NOT NULL AND NOT coalesce(private.has_module_access(_tenant_id, 'finance', 'edit'), false)) THEN
    RAISE EXCEPTION 'permission_denied' USING ERRCODE = '42501';
  END IF;
  IF nullif(trim(_name), '') IS NULL THEN RAISE EXCEPTION 'fixed_asset_name_required'; END IF;
  IF _acquired_on IS NULL OR _acquired_on > today THEN RAISE EXCEPTION 'fixed_asset_date_invalid'; END IF;
  IF v_cost IS NULL OR v_cost <= 0 OR _cost::text IN ('NaN', 'Infinity') THEN RAISE EXCEPTION 'fixed_asset_cost_invalid'; END IF;
  IF v_salvage < 0 OR v_salvage >= v_cost THEN RAISE EXCEPTION 'fixed_asset_salvage_invalid'; END IF;
  IF _useful_life_months IS NULL OR _useful_life_months NOT BETWEEN 1 AND 600 THEN RAISE EXCEPTION 'fixed_asset_life_invalid'; END IF;
  IF v_opening < 0 OR v_opening > v_cost - v_salvage THEN RAISE EXCEPTION 'fixed_asset_opening_invalid'; END IF;
  IF _account_id IS NOT NULL AND v_opening > 0 THEN RAISE EXCEPTION 'fixed_asset_opening_only_existing'; END IF;
  PERFORM private.assert_open_accounting_period(_tenant_id, today);
  IF _account_id IS NOT NULL THEN
    account := private.fixed_asset_cash_account(_tenant_id, _account_id, v_cost);
  END IF;

  PERFORM pg_advisory_xact_lock(hashtext('fixed_asset_no:' || _tenant_id::text));
  SELECT 'ƏV-' || lpad((coalesce(max(substring(f.asset_no FROM '[0-9]+$')::int), 0) + 1)::text, 4, '0') INTO v_no
    FROM public.fixed_assets f WHERE f.tenant_id = _tenant_id;
  INSERT INTO public.fixed_assets(tenant_id, asset_no, name, category, acquired_on, cost, salvage_value,
      useful_life_months, opening_accumulated, funding, cash_account_id, notes)
    VALUES (_tenant_id, v_no, trim(_name), coalesce(nullif(_category, ''), 'equipment'), _acquired_on, v_cost, v_salvage,
      _useful_life_months, v_opening, CASE WHEN _account_id IS NULL THEN 'existing' ELSE 'cash' END, _account_id,
      nullif(trim(_notes), ''))
    RETURNING * INTO asset;

  IF _account_id IS NOT NULL THEN
    cash_id := private.fixed_asset_cash(asset, account, 'out', v_cost, 'fixed_asset_purchase', 'ƏVA', 'Əsas vəsaitin alınması', today);
    UPDATE public.fixed_assets SET purchase_cash_id = cash_id WHERE id = asset.id;
  ELSE
    -- An asset the company already owns: its cost and the depreciation to date come in against capital.
    PERFORM private.post_ledger_lines(_tenant_id, today, asset.asset_no, 'Əsas vəsaitin açılış qalığı · ' || asset.name,
      'fixed_asset_opening', asset.id, (SELECT jsonb_agg(l) FROM jsonb_array_elements(jsonb_build_array(
        jsonb_build_object('account_id', private.ledger_account(_tenant_id, '1600'), 'debit', v_cost, 'credit', 0, 'memo', 'Əsas vəsait'),
        jsonb_build_object('account_id', private.ledger_account(_tenant_id, '1690'), 'debit', 0, 'credit', v_opening, 'memo', 'Yığılmış amortizasiya'),
        jsonb_build_object('account_id', private.ledger_account(_tenant_id, '3000'), 'debit', 0, 'credit', v_cost - v_opening, 'memo', 'Açılış qalığı'))) l
        WHERE (l->>'debit')::numeric > 0 OR (l->>'credit')::numeric > 0));
  END IF;

  INSERT INTO public.audit_events(id, tenant_id, actor_id, module, action, detail, payload)
    VALUES (gen_random_uuid()::text, _tenant_id, auth.uid(), 'accounting', 'fixed_asset_registered',
      'Əsas vəsait qeydə alındı · ' || asset.asset_no,
      jsonb_build_object('asset_id', asset.id, 'cost', v_cost, 'funding', asset.funding, 'cash_transaction_id', cash_id));
  RETURN jsonb_build_object('id', asset.id, 'asset_no', asset.asset_no, 'cash_transaction_id', cash_id);
END;
$$;

CREATE OR REPLACE FUNCTION public.run_fixed_asset_depreciation(_tenant_id uuid, _period text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  through date;
  asset_id uuid;
  amount numeric;
  total numeric := 0;
  assets integer := 0;
BEGIN
  IF auth.uid() IS NULL OR NOT coalesce(private.has_module_access(_tenant_id, 'accounting', 'edit'), false) THEN
    RAISE EXCEPTION 'permission_denied' USING ERRCODE = '42501';
  END IF;
  IF _period IS NULL OR _period !~ '^\d{4}-(0[1-9]|1[0-2])$' THEN RAISE EXCEPTION 'depreciation_period_invalid'; END IF;
  through := to_date(_period || '-01', 'YYYY-MM-DD');
  IF through >= date_trunc('month', (now() AT TIME ZONE 'Asia/Baku'))::date THEN
    RAISE EXCEPTION 'depreciation_period_not_ended';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtext('fixed_asset_depreciation:' || _tenant_id::text));
  FOR asset_id IN SELECT f.id FROM public.fixed_assets f
                   WHERE f.tenant_id = _tenant_id AND f.status = 'active' ORDER BY f.asset_no LOOP
    amount := private.depreciate_fixed_asset(asset_id, through);
    IF amount > 0 THEN assets := assets + 1; total := total + amount; END IF;
  END LOOP;
  IF total > 0 THEN
    INSERT INTO public.audit_events(id, tenant_id, actor_id, module, action, detail, payload)
      VALUES (gen_random_uuid()::text, _tenant_id, auth.uid(), 'accounting', 'fixed_asset_depreciation',
        'Amortizasiya hesablandı · ' || _period, jsonb_build_object('period', _period, 'assets', assets, 'amount', total));
  END IF;
  RETURN jsonb_build_object('period', _period, 'assets', assets, 'amount', round(total, 2));
END;
$$;

CREATE OR REPLACE FUNCTION public.dispose_fixed_asset(_tenant_id uuid, _asset_id uuid, _disposed_on date,
  _sale_amount numeric DEFAULT 0, _account_id uuid DEFAULT NULL, _notes text DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  today date := (now() AT TIME ZONE 'Asia/Baku')::date;
  asset public.fixed_assets%rowtype;
  account public.cash_accounts%rowtype;
  proceeds numeric := round(coalesce(_sale_amount, 0), 2);
  accumulated numeric;
  book numeric;
  cash_id uuid;
  entry uuid;
  lines jsonb;
BEGIN
  IF auth.uid() IS NULL OR NOT coalesce(private.has_module_access(_tenant_id, 'accounting', 'edit'), false)
     OR (proceeds > 0 AND NOT coalesce(private.has_module_access(_tenant_id, 'finance', 'edit'), false)) THEN
    RAISE EXCEPTION 'permission_denied' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO asset FROM public.fixed_assets WHERE id = _asset_id AND tenant_id = _tenant_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'fixed_asset_not_found'; END IF;
  IF asset.status <> 'active' THEN RAISE EXCEPTION 'fixed_asset_not_active'; END IF;
  IF _disposed_on IS NULL OR _disposed_on > today OR _disposed_on < asset.acquired_on THEN
    RAISE EXCEPTION 'fixed_asset_date_invalid';
  END IF;
  IF proceeds < 0 OR _sale_amount::text IN ('NaN', 'Infinity') THEN RAISE EXCEPTION 'fixed_asset_sale_invalid'; END IF;
  IF proceeds > 0 AND _account_id IS NULL THEN RAISE EXCEPTION 'account_required'; END IF;
  PERFORM private.assert_open_accounting_period(_tenant_id, _disposed_on);

  -- Depreciation runs up to the month before the disposal.
  PERFORM private.depreciate_fixed_asset(asset.id, (date_trunc('month', _disposed_on) - interval '1 month')::date);
  accumulated := private.fixed_asset_accumulated(asset.id);
  book := asset.cost - accumulated;

  IF proceeds > 0 THEN
    account := private.fixed_asset_cash_account(_tenant_id, _account_id, 0);
    cash_id := private.fixed_asset_cash(asset, account, 'in', proceeds, 'fixed_asset_sale', 'ƏVS', 'Əsas vəsaitin satışı', _disposed_on);
  END IF;

  -- The sale price already credited 1600; the rest of the cost leaves 1600 against the depreciation and the
  -- gain or loss.
  SELECT jsonb_agg(l) INTO lines FROM jsonb_array_elements(jsonb_build_array(
    jsonb_build_object('account_id', private.ledger_account(_tenant_id, '1690'), 'debit', accumulated, 'credit', 0, 'memo', 'Yığılmış amortizasiya'),
    jsonb_build_object('account_id', private.ledger_account(_tenant_id, '6900'), 'debit', greatest(book - proceeds, 0), 'credit', 0, 'memo', 'Əsas vəsaitin silinməsindən zərər'),
    jsonb_build_object('account_id', private.ledger_account(_tenant_id, '1600'), 'debit', greatest(proceeds - asset.cost, 0), 'credit', greatest(asset.cost - proceeds, 0), 'memo', 'Əsas vəsait'),
    jsonb_build_object('account_id', private.ledger_account(_tenant_id, '4900'), 'debit', 0, 'credit', greatest(proceeds - book, 0), 'memo', 'Əsas vəsaitin satışından gəlir'))) l
   WHERE (l->>'debit')::numeric > 0 OR (l->>'credit')::numeric > 0;
  entry := private.post_ledger_lines(_tenant_id, _disposed_on, asset.asset_no,
    CASE WHEN proceeds > 0 THEN 'Əsas vəsaitin satışı · ' ELSE 'Əsas vəsaitin silinməsi · ' END || asset.name,
    'fixed_asset_disposal', asset.id, lines);

  UPDATE public.fixed_assets
     SET status = 'disposed', disposed_on = _disposed_on, disposal_amount = proceeds, disposal_cash_id = cash_id,
         disposal_entry_id = entry, notes = coalesce(nullif(trim(_notes), ''), notes)
   WHERE id = asset.id;
  INSERT INTO public.audit_events(id, tenant_id, actor_id, module, action, detail, payload)
    VALUES (gen_random_uuid()::text, _tenant_id, auth.uid(), 'accounting', 'fixed_asset_disposed',
      'Əsas vəsait silindi · ' || asset.asset_no,
      jsonb_build_object('asset_id', asset.id, 'sale_amount', proceeds, 'book_value', book, 'cash_transaction_id', cash_id));
  RETURN jsonb_build_object('id', asset.id, 'book_value', round(book, 2), 'sale_amount', proceeds,
    'result', round(proceeds - book, 2));
END;
$$;

CREATE OR REPLACE FUNCTION public.cancel_fixed_asset(_tenant_id uuid, _asset_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  today date := (now() AT TIME ZONE 'Asia/Baku')::date;
  asset public.fixed_assets%rowtype;
  account public.cash_accounts%rowtype;
  cash_id uuid;
BEGIN
  IF auth.uid() IS NULL OR NOT coalesce(private.has_module_access(_tenant_id, 'accounting', 'edit'), false) THEN
    RAISE EXCEPTION 'permission_denied' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO asset FROM public.fixed_assets WHERE id = _asset_id AND tenant_id = _tenant_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'fixed_asset_not_found'; END IF;
  IF asset.status <> 'active' THEN RAISE EXCEPTION 'fixed_asset_not_active'; END IF;
  IF EXISTS (SELECT 1 FROM public.fixed_asset_depreciation d WHERE d.asset_id = asset.id) THEN
    RAISE EXCEPTION 'fixed_asset_has_depreciation';
  END IF;
  PERFORM private.assert_open_accounting_period(_tenant_id, today);

  IF asset.funding = 'cash' THEN
    IF NOT coalesce(private.has_module_access(_tenant_id, 'finance', 'edit'), false) THEN
      RAISE EXCEPTION 'permission_denied' USING ERRCODE = '42501';
    END IF;
    -- The purchase money goes back to the account it was paid from.
    SELECT * INTO account FROM public.cash_accounts WHERE id = asset.cash_account_id AND tenant_id = _tenant_id FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'account_not_found'; END IF;
    cash_id := private.fixed_asset_cash(asset, account, 'in', asset.cost, 'fixed_asset_cancel', 'ƏVL', 'Əsas vəsaitin qeydiyyatının ləğvi', today);
  ELSE
    PERFORM private.post_ledger_lines(_tenant_id, today, asset.asset_no, 'Əsas vəsaitin qeydiyyatının ləğvi · ' || asset.name,
      'fixed_asset_cancel', asset.id, (SELECT jsonb_agg(l) FROM jsonb_array_elements(jsonb_build_array(
        jsonb_build_object('account_id', private.ledger_account(_tenant_id, '3000'), 'debit', asset.cost - asset.opening_accumulated, 'credit', 0, 'memo', 'Açılış qalığının ləğvi'),
        jsonb_build_object('account_id', private.ledger_account(_tenant_id, '1690'), 'debit', asset.opening_accumulated, 'credit', 0, 'memo', 'Yığılmış amortizasiya'),
        jsonb_build_object('account_id', private.ledger_account(_tenant_id, '1600'), 'debit', 0, 'credit', asset.cost, 'memo', 'Əsas vəsait'))) l
        WHERE (l->>'debit')::numeric > 0 OR (l->>'credit')::numeric > 0));
  END IF;
  UPDATE public.fixed_assets SET status = 'cancelled' WHERE id = asset.id;
  INSERT INTO public.audit_events(id, tenant_id, actor_id, module, action, detail, payload)
    VALUES (gen_random_uuid()::text, _tenant_id, auth.uid(), 'accounting', 'fixed_asset_cancelled',
      'Əsas vəsaitin qeydiyyatı ləğv edildi · ' || asset.asset_no,
      jsonb_build_object('asset_id', asset.id, 'cash_transaction_id', cash_id));
  RETURN jsonb_build_object('id', asset.id, 'cash_transaction_id', cash_id);
END;
$$;

-- The register with depreciation to date and book value.
CREATE OR REPLACE FUNCTION public.fixed_asset_register(_tenant_id uuid)
RETURNS TABLE(id uuid, asset_no text, name text, category text, acquired_on date, cost numeric, salvage_value numeric,
  useful_life_months integer, funding text, status text, disposed_on date, disposal_amount numeric,
  accumulated numeric, book_value numeric, monthly_amount numeric, last_period date, depreciation_count integer)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF auth.uid() IS NULL OR NOT coalesce(private.has_module_access(_tenant_id, 'accounting', 'view'), false) THEN
    RAISE EXCEPTION 'permission_denied' USING ERRCODE = '42501';
  END IF;
  RETURN QUERY
  SELECT f.id, f.asset_no, f.name, f.category, f.acquired_on, f.cost, f.salvage_value, f.useful_life_months, f.funding,
         f.status, f.disposed_on, f.disposal_amount, private.fixed_asset_accumulated(f.id),
         CASE WHEN f.status = 'active' THEN round(f.cost - private.fixed_asset_accumulated(f.id), 2) ELSE 0::numeric END,
         round((f.cost - f.salvage_value) / f.useful_life_months, 2),
         (SELECT max(d.period) FROM public.fixed_asset_depreciation d WHERE d.asset_id = f.id),
         (SELECT count(*)::int FROM public.fixed_asset_depreciation d WHERE d.asset_id = f.id)
    FROM public.fixed_assets f
   WHERE f.tenant_id = _tenant_id
   ORDER BY f.status = 'active' DESC, f.asset_no;
END;
$$;

-- Fixed asset cash lines are written only by the functions above and never changed, deleted or reversed: the
-- register would no longer match the cash.
CREATE OR REPLACE FUNCTION private.guard_fixed_asset_cash()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF OLD.category IN ('fixed_asset_purchase', 'fixed_asset_sale', 'fixed_asset_cancel') THEN
      RAISE EXCEPTION 'fixed_asset_cash_is_immutable';
    END IF;
    RETURN OLD;
  END IF;
  IF TG_OP = 'INSERT' AND NEW.category IN ('fixed_asset_purchase', 'fixed_asset_sale', 'fixed_asset_cancel')
     AND coalesce(current_setting('app.fixed_asset_cash', true), '') <> 'on' THEN
    RAISE EXCEPTION 'fixed_asset_cash_is_immutable';
  END IF;
  IF TG_OP = 'UPDATE' AND (OLD.category IN ('fixed_asset_purchase', 'fixed_asset_sale', 'fixed_asset_cancel')
       OR NEW.category IN ('fixed_asset_purchase', 'fixed_asset_sale', 'fixed_asset_cancel')) AND (
       NEW.tenant_id IS DISTINCT FROM OLD.tenant_id OR NEW.account_id IS DISTINCT FROM OLD.account_id
    OR NEW.direction IS DISTINCT FROM OLD.direction OR NEW.amount IS DISTINCT FROM OLD.amount
    OR NEW.currency IS DISTINCT FROM OLD.currency OR NEW.category IS DISTINCT FROM OLD.category
    OR NEW.reference_type IS DISTINCT FROM OLD.reference_type OR NEW.reference_id IS DISTINCT FROM OLD.reference_id
    OR NEW.reversal_of IS DISTINCT FROM OLD.reversal_of OR NEW.occurred_at IS DISTINCT FROM OLD.occurred_at) THEN
    RAISE EXCEPTION 'fixed_asset_cash_is_immutable';
  END IF;
  IF NEW.reversal_of IS NOT NULL AND NEW.reversal_of IS DISTINCT FROM (CASE WHEN TG_OP = 'UPDATE' THEN OLD.reversal_of END)
     AND EXISTS (SELECT 1 FROM public.cash_transactions o
                  WHERE o.id = NEW.reversal_of AND o.category IN ('fixed_asset_purchase', 'fixed_asset_sale', 'fixed_asset_cancel')) THEN
    RAISE EXCEPTION 'fixed_asset_cash_is_immutable';
  END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS trg_guard_fixed_asset_cash ON public.cash_transactions;
CREATE TRIGGER trg_guard_fixed_asset_cash BEFORE INSERT OR UPDATE OR DELETE ON public.cash_transactions
  FOR EACH ROW EXECUTE FUNCTION private.guard_fixed_asset_cash();

REVOKE ALL ON FUNCTION private.fixed_asset_accumulated(uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION private.fixed_assets_book_value(uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION private.depreciate_fixed_asset(uuid, date) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION private.cash_account_available(uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION private.fixed_asset_cash(public.fixed_assets, public.cash_accounts, text, numeric, text, text, text, date) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION private.fixed_asset_cash_account(uuid, uuid, numeric) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION private.guard_fixed_asset_cash() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION private.ledger_account(uuid, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION private.cash_gl_lines(public.cash_transactions) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION private.is_control_account(uuid, uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION private.ledger_reconciliation(uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.register_fixed_asset(uuid, text, text, date, numeric, numeric, integer, uuid, numeric, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.register_fixed_asset(uuid, text, text, date, numeric, numeric, integer, uuid, numeric, text) TO authenticated, service_role;
REVOKE ALL ON FUNCTION public.run_fixed_asset_depreciation(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.run_fixed_asset_depreciation(uuid, text) TO authenticated, service_role;
REVOKE ALL ON FUNCTION public.dispose_fixed_asset(uuid, uuid, date, numeric, uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.dispose_fixed_asset(uuid, uuid, date, numeric, uuid, text) TO authenticated, service_role;
REVOKE ALL ON FUNCTION public.cancel_fixed_asset(uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.cancel_fixed_asset(uuid, uuid) TO authenticated, service_role;
REVOKE ALL ON FUNCTION public.fixed_asset_register(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.fixed_asset_register(uuid) TO authenticated, service_role;

NOTIFY pgrst, 'reload schema';
