-- Pay the landed costs of a shipment.
--
-- Receiving a shipment (receive_landed_cost_shipment) credits 2200 Təchizatçı borcları with the whole landed
-- cost: the goods (paid later through the vendor invoice), the shipment's extra costs (freight, customs clearance,
-- broker, insurance, ...) and the customs duty worked out from each line's duty rate. Nothing paid the last two:
-- paying them as a cash expense debited 6000, so the cost was booked twice (in the stock and as an expense) and
-- 2200 never went down.
--
-- pay_shipment_cost(tenant, shipment, cost, cash account) pays one of them from a cash account once the costing
-- is approved: a cost line (cost = its id) or the rate-based customs duty (cost = NULL). It writes a cash line with
-- category 'shipment_cost_payment' that debits 2200; reversing that line makes the cost owed again. A paid cost
-- line can no longer be changed or deleted, nor the shipment lines the paid duty was worked out from.
-- shipment_cost_payables lists what can be paid and what is paid. Costs are paid in AZN: their AZN amount
-- (amount_base) is what the receipt booked.
--
-- 'shipment_cost_payment' and 'vendor_invoice_payment' cash lines can no longer be written by hand: a manual
-- 'vendor_invoice_payment' line posted nothing to the ledger.

-- Copied from 20261211090000; only the 'shipment_cost_payment' line is new.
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
    WHEN tx.direction = 'in' THEN 'Digər mədaxil' ELSE 'Digər məxaric' END
$$;

-- Copied from 20261211090000; only the 'shipment_cost_payment' branch is new.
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

-- Copied from 20261211090000; 'shipment_cost_payment' and 'vendor_invoice_payment' are added to the reserved categories.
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
      'payroll_tax', 'vat_payment', 'shipment_cost_payment', 'vendor_invoice_payment') THEN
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

-- What a shipment owes besides its goods: each cost line (amount_base) and the customs duty from the line duty
-- rates, with the cash line that paid it (a payment counts until it is reversed).
CREATE OR REPLACE FUNCTION private.shipment_payables(_tenant uuid, _shipment uuid)
RETURNS TABLE(cost_id uuid, kind text, vendor_id uuid, document_no text, amount numeric, paid_by uuid, paid_at timestamptz)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  WITH items AS (
    SELECT c.id AS cost_id, c.cost_type AS kind, c.vendor_id, c.document_no, round(c.amount_base, 2) AS amount,
           'procurement_shipment_cost'::text AS ref_type, c.id AS ref_id, c.created_at AS sort_at
      FROM public.procurement_shipment_costs c
     WHERE c.tenant_id = _tenant AND c.shipment_id = _shipment AND round(c.amount_base, 2) > 0
    UNION ALL
    SELECT NULL::uuid, 'customs_duty_rate', NULL::uuid, NULL::text, d.amount, 'procurement_shipment_duty', _shipment, NULL
      FROM (SELECT round(sum(l.invoice_amount_base * l.duty_rate), 2) AS amount FROM public.procurement_shipment_lines l
             WHERE l.tenant_id = _tenant AND l.shipment_id = _shipment) d
     WHERE d.amount > 0
  )
  SELECT i.cost_id, i.kind, i.vendor_id, i.document_no, i.amount, p.id, p.created_at
    FROM items i
    LEFT JOIN LATERAL (
      SELECT t.id, t.created_at FROM public.cash_transactions t
       WHERE t.tenant_id = _tenant AND t.category = 'shipment_cost_payment' AND t.reversal_of IS NULL
         AND t.reference_type = i.ref_type AND t.reference_id = i.ref_id
         AND NOT EXISTS (SELECT 1 FROM public.cash_transactions r WHERE r.tenant_id = _tenant AND r.reversal_of = t.id)
       ORDER BY t.created_at DESC, t.id LIMIT 1) p ON true
   ORDER BY i.cost_id IS NULL, i.sort_at, i.cost_id
$$;

CREATE OR REPLACE FUNCTION public.shipment_cost_payables(_tenant_id uuid, _shipment_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF auth.uid() IS NULL OR NOT (coalesce(private.has_module_access(_tenant_id, 'procurement', 'view'), false)
      OR coalesce(private.has_module_access(_tenant_id, 'finance', 'view'), false)) THEN
    RAISE EXCEPTION 'permission_denied' USING ERRCODE = '42501';
  END IF;
  RETURN coalesce((SELECT jsonb_agg(jsonb_build_object('cost_id', p.cost_id, 'kind', p.kind, 'vendor_id', p.vendor_id,
      'document_no', p.document_no, 'amount', p.amount, 'paid', p.paid_by IS NOT NULL, 'paid_at', p.paid_at))
    FROM private.shipment_payables(_tenant_id, _shipment_id) p), '[]'::jsonb);
END;
$$;

CREATE OR REPLACE FUNCTION public.pay_shipment_cost(_tenant_id uuid, _shipment_id uuid, _cost_id uuid, _account_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  shipment public.procurement_shipments%rowtype;
  account public.cash_accounts%rowtype;
  item record;
  available numeric;
  cash_id uuid;
  pay_date date := (now() AT TIME ZONE 'Asia/Baku')::date;
BEGIN
  IF auth.uid() IS NULL OR NOT coalesce(private.has_module_access(_tenant_id, 'finance', 'edit'), false)
      OR NOT coalesce(private.has_module_access(_tenant_id, 'procurement', 'edit'), false) THEN
    RAISE EXCEPTION 'permission_denied' USING ERRCODE = '42501';
  END IF;
  IF _account_id IS NULL THEN RAISE EXCEPTION 'account_required'; END IF;
  SELECT * INTO shipment FROM public.procurement_shipments WHERE id = _shipment_id AND tenant_id = _tenant_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'shipment_not_found'; END IF;
  IF shipment.costing_approved_at IS NULL OR shipment.status NOT IN ('costed', 'received', 'closed') THEN
    RAISE EXCEPTION 'shipment_costing_not_approved';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtext('shipment_cost:' || _shipment_id::text));

  SELECT * INTO item FROM private.shipment_payables(_tenant_id, _shipment_id) p
   WHERE p.cost_id IS NOT DISTINCT FROM _cost_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'shipment_cost_not_found'; END IF;
  IF item.paid_by IS NOT NULL THEN RAISE EXCEPTION 'shipment_cost_already_paid'; END IF;

  SELECT * INTO account FROM public.cash_accounts WHERE id = _account_id AND tenant_id = _tenant_id AND is_active FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'account_not_found'; END IF;
  IF account.currency <> 'AZN' THEN RAISE EXCEPTION 'currency_mismatch'; END IF;
  PERFORM private.assert_open_accounting_period(_tenant_id, pay_date);
  SELECT coalesce(account.opening_balance, 0) + coalesce(sum(CASE WHEN t.direction::text = 'in' THEN t.amount ELSE -t.amount END), 0)
    INTO available FROM public.cash_transactions t WHERE t.tenant_id = _tenant_id AND t.account_id = account.id;
  IF item.amount > available THEN RAISE EXCEPTION 'insufficient_funds'; END IF;

  PERFORM public.ensure_inventory_accounts(_tenant_id);
  cash_id := gen_random_uuid();
  INSERT INTO public.cash_transactions(id, tenant_id, transaction_no, account_id, direction, amount, currency, category,
      reference_type, reference_id, reference, vendor_id, description, occurred_at, created_by)
    VALUES (cash_id, _tenant_id, 'YXO-' || cash_id::text, account.id, 'out', item.amount, account.currency,
      'shipment_cost_payment',
      CASE WHEN _cost_id IS NULL THEN 'procurement_shipment_duty' ELSE 'procurement_shipment_cost' END,
      coalesce(_cost_id, _shipment_id), shipment.shipment_no, item.vendor_id,
      'Yükləmə xərci · ' || shipment.shipment_no, now(), auth.uid());

  INSERT INTO public.audit_events(id, tenant_id, actor_id, module, action, detail, payload)
    VALUES (gen_random_uuid()::text, _tenant_id, auth.uid(), 'procurement', 'shipment_cost_paid',
      'Yükləmə xərci ödənildi · ' || shipment.shipment_no,
      jsonb_build_object('shipment_id', _shipment_id, 'cost_id', _cost_id, 'kind', item.kind, 'account_id', _account_id,
        'amount', item.amount, 'cash_transaction_id', cash_id));
  RETURN jsonb_build_object('shipment_id', _shipment_id, 'cost_id', _cost_id, 'amount', item.amount,
    'cash_transaction_id', cash_id);
END;
$$;

-- A paid cost keeps the amount it was paid for; the duty keeps the lines it was worked out from.
CREATE OR REPLACE FUNCTION private.guard_paid_shipment_cost()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF TG_OP = 'UPDATE' AND NEW.amount = OLD.amount AND NEW.currency = OLD.currency
      AND NEW.exchange_rate = OLD.exchange_rate THEN
    RETURN NEW;
  END IF;
  IF EXISTS (SELECT 1 FROM private.shipment_payables(OLD.tenant_id, OLD.shipment_id) p
              WHERE p.cost_id = OLD.id AND p.paid_by IS NOT NULL) THEN
    RAISE EXCEPTION 'shipment_cost_paid';
  END IF;
  RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
END;
$$;

CREATE OR REPLACE FUNCTION private.guard_paid_shipment_duty()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF TG_OP = 'UPDATE' AND NEW.shipped_qty = OLD.shipped_qty AND NEW.invoice_unit_price = OLD.invoice_unit_price
      AND NEW.exchange_rate = OLD.exchange_rate AND NEW.duty_rate = OLD.duty_rate THEN
    RETURN NEW;
  END IF;
  IF EXISTS (SELECT 1 FROM private.shipment_payables(OLD.tenant_id, OLD.shipment_id) p
              WHERE p.cost_id IS NULL AND p.paid_by IS NOT NULL) THEN
    RAISE EXCEPTION 'shipment_duty_paid';
  END IF;
  RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
END;
$$;

DROP TRIGGER IF EXISTS trg_guard_paid_shipment_cost ON public.procurement_shipment_costs;
CREATE TRIGGER trg_guard_paid_shipment_cost BEFORE UPDATE OR DELETE ON public.procurement_shipment_costs
  FOR EACH ROW EXECUTE FUNCTION private.guard_paid_shipment_cost();
DROP TRIGGER IF EXISTS trg_guard_paid_shipment_duty ON public.procurement_shipment_lines;
CREATE TRIGGER trg_guard_paid_shipment_duty BEFORE UPDATE OR DELETE ON public.procurement_shipment_lines
  FOR EACH ROW EXECUTE FUNCTION private.guard_paid_shipment_duty();

REVOKE ALL ON FUNCTION private.shipment_payables(uuid, uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION private.guard_paid_shipment_cost() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION private.guard_paid_shipment_duty() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION private.cash_gl_lines(public.cash_transactions) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.shipment_cost_payables(uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.shipment_cost_payables(uuid, uuid) TO authenticated, service_role;
REVOKE ALL ON FUNCTION public.pay_shipment_cost(uuid, uuid, uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.pay_shipment_cost(uuid, uuid, uuid, uuid) TO authenticated, service_role;

NOTIFY pgrst, 'reload schema';
