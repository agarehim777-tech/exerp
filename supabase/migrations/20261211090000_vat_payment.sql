-- Settle and pay VAT for a month.
--
-- Output VAT sits on 2100 and recoverable input VAT on 1400. pay_vat(tenant, 'YYYY-MM', cash account), once the
-- month is over:
--   * offsets input against output VAT up to that month's end: Dr 2100 / Cr 1400 (journal entry 'vat_settlement');
--   * pays what is left from the cash account: a cash line with category 'vat_payment' that debits 2100.
-- Input VAT larger than output VAT stays on 1400 and is offset in a later month. Amounts are worked out from the
-- ledger by private.vat_position: VAT posted up to the month's end, less everything already settled (offsets,
-- payments, their edits and reversals, whatever their date). So paying a month also pays earlier unpaid months,
-- a second call for the same month pays nothing, and a reversed payment is owed again.
--
-- 'vat_payment' and 'payroll_tax' cash lines are now written only by their own commands, not by hand.

-- Copied from 20261210090000; only the 'vat_payment' line is new.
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
    WHEN tx.direction = 'in' THEN 'Digər mədaxil' ELSE 'Digər məxaric' END
$$;


-- Copied from 20261210090000; only the 'vat_payment' branch is new.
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


-- Copied from 20261128110000; 'payroll_tax' and 'vat_payment' are added to the reserved categories.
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
      'payroll_tax', 'vat_payment') THEN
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


-- VAT owed for one month as the ledger stands now (see the header).
CREATE OR REPLACE FUNCTION private.vat_position(_tenant uuid, _period text)
RETURNS TABLE(output_vat numeric, input_vat numeric, offset_amount numeric, payable numeric, carry_forward numeric)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  WITH bounds AS (
    SELECT (to_date(_period || '-01', 'YYYY-MM-DD') + interval '1 month' - interval '1 day')::date AS period_end
  ), vat_cash AS (
    SELECT t.id FROM public.cash_transactions t
     WHERE t.tenant_id = _tenant
       AND (t.category = 'vat_payment'
            OR t.reversal_of IN (SELECT p.id FROM public.cash_transactions p
                                  WHERE p.tenant_id = _tenant AND p.category = 'vat_payment'))
  ), lines AS (
    SELECT a.code, l.debit, l.credit, je.entry_date,
      (je.source_type = 'vat_settlement'
       OR (je.source_type IN ('cash_transaction', 'cash_transaction_adjustment')
           AND je.source_id IN (SELECT id FROM vat_cash))) AS settles
      FROM public.journal_entries je
      JOIN public.journal_lines l ON l.entry_id = je.id
      JOIN public.chart_of_accounts a ON a.id = l.account_id
     WHERE je.tenant_id = _tenant AND je.posted AND a.code IN ('2100', '1400')
  ), totals AS (
    SELECT
      coalesce(sum(l.credit - l.debit) FILTER (WHERE l.code = '2100' AND NOT l.settles AND l.entry_date <= b.period_end), 0) AS output_vat,
      coalesce(sum(l.debit - l.credit) FILTER (WHERE l.code = '1400' AND NOT l.settles AND l.entry_date <= b.period_end), 0) AS input_vat,
      coalesce(sum(l.debit - l.credit) FILTER (WHERE l.code = '2100' AND l.settles), 0) AS settled_output,
      coalesce(sum(l.credit - l.debit) FILTER (WHERE l.code = '1400' AND l.settles), 0) AS settled_input
    FROM bounds b LEFT JOIN lines l ON true
  ), open_vat AS (
    SELECT output_vat, input_vat, output_vat - settled_output AS open_output, input_vat - settled_input AS open_input,
      greatest(least(output_vat - settled_output, input_vat - settled_input), 0) AS offset_amount
      FROM totals
  )
  SELECT round(output_vat, 2), round(input_vat, 2), round(offset_amount, 2),
    round(greatest(open_output - offset_amount, 0), 2), round(greatest(open_input - offset_amount, 0), 2)
    FROM open_vat
$$;

CREATE OR REPLACE FUNCTION public.vat_balance(_tenant_id uuid, _period text)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE pos record;
BEGIN
  IF auth.uid() IS NULL
     OR NOT (coalesce(private.has_module_access(_tenant_id, 'finance', 'view'), false)
             OR coalesce(private.has_module_access(_tenant_id, 'accounting', 'view'), false)) THEN
    RAISE EXCEPTION 'permission_denied' USING ERRCODE = '42501';
  END IF;
  IF _period IS NULL OR _period !~ '^[0-9]{4}-(0[1-9]|1[0-2])$' THEN RAISE EXCEPTION 'invalid_vat_period'; END IF;
  SELECT * INTO pos FROM private.vat_position(_tenant_id, _period);
  RETURN jsonb_build_object('period', _period, 'offset', pos.offset_amount, 'payable', pos.payable,
    'carry_forward', pos.carry_forward);
END;
$$;

CREATE OR REPLACE FUNCTION public.pay_vat(_tenant_id uuid, _period text, _account_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  account public.cash_accounts%rowtype;
  pos record;
  available numeric;
  cash_id uuid;
  pay_date date := (now() AT TIME ZONE 'Asia/Baku')::date;
BEGIN
  IF auth.uid() IS NULL OR NOT coalesce(private.has_module_access(_tenant_id, 'finance', 'edit'), false) THEN
    RAISE EXCEPTION 'permission_denied' USING ERRCODE = '42501';
  END IF;
  IF _period IS NULL OR _period !~ '^[0-9]{4}-(0[1-9]|1[0-2])$' THEN RAISE EXCEPTION 'invalid_vat_period'; END IF;
  IF (to_date(_period || '-01', 'YYYY-MM-DD') + interval '1 month')::date > pay_date THEN
    RAISE EXCEPTION 'vat_period_not_ended';
  END IF;
  IF _account_id IS NULL THEN RAISE EXCEPTION 'account_required'; END IF;
  PERFORM pg_advisory_xact_lock(hashtext('vat:' || _tenant_id::text));
  SELECT * INTO account FROM public.cash_accounts WHERE id = _account_id AND tenant_id = _tenant_id AND is_active FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'account_not_found'; END IF;
  PERFORM private.assert_open_accounting_period(_tenant_id, pay_date);

  SELECT * INTO pos FROM private.vat_position(_tenant_id, _period);
  IF pos.offset_amount = 0 AND pos.payable = 0 THEN
    RETURN jsonb_build_object('period', _period, 'offset', 0, 'amount', 0);
  END IF;
  IF pos.payable > 0 THEN
    SELECT coalesce(account.opening_balance, 0) + coalesce(sum(CASE WHEN t.direction::text = 'in' THEN t.amount ELSE -t.amount END), 0)
      INTO available FROM public.cash_transactions t WHERE t.tenant_id = _tenant_id AND t.account_id = account.id;
    IF pos.payable > available THEN RAISE EXCEPTION 'insufficient_funds'; END IF;
  END IF;

  IF pos.offset_amount > 0 THEN
    PERFORM private.post_ledger_lines(_tenant_id, pay_date, 'VAT:' || _period, 'ƏDV əvəzləşdirilməsi · ' || _period,
      'vat_settlement', NULL, jsonb_build_array(
        jsonb_build_object('account_id', private.ledger_account(_tenant_id, '2100'), 'debit', pos.offset_amount,
          'credit', 0, 'memo', 'Satış üzrə ƏDV'),
        jsonb_build_object('account_id', private.ledger_account(_tenant_id, '1400'), 'debit', 0,
          'credit', pos.offset_amount, 'memo', 'Əvəzləşdirilən ƏDV')));
  END IF;
  IF pos.payable > 0 THEN
    cash_id := gen_random_uuid();
    INSERT INTO public.cash_transactions(id, tenant_id, transaction_no, account_id, direction, amount, currency, category,
        reference, description, occurred_at, created_by)
      VALUES (cash_id, _tenant_id, 'EDV-' || cash_id::text, account.id, 'out', pos.payable, account.currency,
        'vat_payment', 'VAT:' || _period, 'ƏDV ödənişi · ' || _period, now(), auth.uid());
  END IF;

  INSERT INTO public.audit_events(id, tenant_id, actor_id, module, action, detail, payload)
    VALUES (gen_random_uuid()::text, _tenant_id, auth.uid(), 'finance', 'vat_paid', 'ƏDV ödənildi · ' || _period,
      jsonb_build_object('period', _period, 'account_id', _account_id, 'offset', pos.offset_amount, 'amount', pos.payable));
  RETURN jsonb_build_object('period', _period, 'offset', pos.offset_amount, 'amount', pos.payable);
END;
$$;

REVOKE ALL ON FUNCTION private.vat_position(uuid, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION private.cash_gl_lines(public.cash_transactions) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.vat_balance(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.vat_balance(uuid, text) TO authenticated, service_role;
REVOKE ALL ON FUNCTION public.pay_vat(uuid, text, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.pay_vat(uuid, text, uuid) TO authenticated, service_role;

NOTIFY pgrst, 'reload schema';
