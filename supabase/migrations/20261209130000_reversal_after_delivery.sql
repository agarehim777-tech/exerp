-- Reversing or editing a receipt taken before delivery, after the sale was delivered, hits 1200.
--
-- A payment received before delivery is credited to 2300 Müştəri avansları; the delivery moves it to 1200
-- (process_sales_order_status for orders.paid_amount, 20261209100000 for credit instalments). A reversal
-- mirrored the original lines, so reversing such a payment after delivery debited 2300 again: 2300 went
-- negative and 1200 did not show that the customer owes the refunded amount. Editing its amount after
-- delivery did the same with the difference. The daily checks "advances" and "receivables" would report it;
-- on 2026-12-09 no company had such a case, so nothing is re-posted.
--
-- Now, when the reversal or edit happens while the sale is delivered and not cancelled, the 2300 line of a
-- receipt for that sale goes to 1200 instead. Before delivery, after a cancellation (the cancellation puts
-- receipts back in 2300 as refundable) and for every other line nothing changes.

-- The sale a receipt belongs to (sales payment, credit down payment or credit instalment), or NULL.
CREATE OR REPLACE FUNCTION private.cash_receipt_order(tx public.cash_transactions)
RETURNS uuid
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT CASE
    WHEN tx.category = 'credit_payment' THEN
      (SELECT c.order_id FROM public.credit_payments p JOIN public.credit_contracts c ON c.id = p.credit_id WHERE p.id = tx.reference_id)
    WHEN tx.category = 'credit_initial' THEN
      (SELECT c.order_id FROM public.credit_contracts c WHERE c.id = tx.reference_id)
    WHEN tx.category IN ('sales_payment', 'receivable_payment') THEN
      (SELECT o.id FROM public.orders o
        WHERE o.tenant_id = tx.tenant_id
          AND (o.id = tx.reference_id OR (tx.reference_id IS NULL AND o.order_no = tx.reference))
        LIMIT 1)
  END
$$;

-- The account a receipt line belongs on at _at: its 2300 line moves to 1200 while the sale is delivered and
-- not cancelled; every other line keeps its account.
CREATE OR REPLACE FUNCTION private.receipt_account_now(tx public.cash_transactions, _account uuid, _at timestamptz)
RETURNS uuid
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  sale uuid;
BEGIN
  IF tx.category NOT IN ('sales_payment', 'receivable_payment', 'credit_initial', 'credit_payment')
     OR NOT EXISTS (SELECT 1 FROM public.chart_of_accounts a WHERE a.id = _account AND a.code = '2300') THEN
    RETURN _account;
  END IF;
  sale := private.cash_receipt_order(tx);
  IF sale IS NULL
     OR NOT EXISTS (SELECT 1 FROM public.order_accounting_events e
                     WHERE e.order_id = sale AND e.event_type = 'delivery' AND e.created_at <= _at)
     OR EXISTS (SELECT 1 FROM public.order_accounting_events e
                 WHERE e.order_id = sale AND e.event_type = 'cancellation' AND e.created_at <= _at) THEN
    RETURN _account;
  END IF;
  RETURN private.ledger_account(tx.tenant_id, '1200');
END;
$$;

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

CREATE OR REPLACE FUNCTION private.post_cash_transaction_gl()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE lines jsonb;
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF EXISTS (SELECT 1 FROM public.journal_entries WHERE source_type = 'cash_transaction' AND source_id = NEW.id) THEN
      RETURN NEW;
    END IF;
    SELECT coalesce(jsonb_agg(jsonb_build_object('account_id', l.account_id, 'debit', l.debit, 'credit', l.credit, 'memo', l.memo)), '[]')
      INTO lines FROM private.cash_gl_lines(NEW) l;
    PERFORM private.post_ledger_lines(NEW.tenant_id, (coalesce(NEW.occurred_at, now()) AT TIME ZONE 'Asia/Baku')::date,
      coalesce(NEW.transaction_no, NEW.reference), private.cash_entry_description(NEW), 'cash_transaction', NEW.id, lines);
  ELSE
    -- An edited operation (amount, account, date, kind): reverse what was posted for the old values, post the new.
    SELECT coalesce(jsonb_agg(x), '[]') INTO lines FROM (
      -- After delivery both the old and the new receipt sit in 1200 (see private.receipt_account_now).
      SELECT jsonb_build_object('account_id', private.receipt_account_now(OLD, l.account_id, now()),
          'debit', l.credit, 'credit', l.debit, 'memo', 'Düzəliş: ' || coalesce(l.memo, '')) x
        FROM private.cash_gl_lines(OLD) l
      UNION ALL
      SELECT jsonb_build_object('account_id', private.receipt_account_now(NEW, l.account_id, now()),
          'debit', l.debit, 'credit', l.credit, 'memo', l.memo)
        FROM private.cash_gl_lines(NEW) l) s;
    PERFORM private.post_ledger_lines(NEW.tenant_id, (now() AT TIME ZONE 'Asia/Baku')::date,
      coalesce(NEW.transaction_no, NEW.reference), 'Kassa əməliyyatının düzəlişi', 'cash_transaction_adjustment', NEW.id, lines);
  END IF;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION private.cash_receipt_order(public.cash_transactions) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION private.receipt_account_now(public.cash_transactions, uuid, timestamptz) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION private.cash_gl_lines(public.cash_transactions) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION private.post_cash_transaction_gl() FROM PUBLIC, anon, authenticated;
