-- Credit instalments paid before delivery leave 2300 when the sale is delivered.
--
-- A payment received before delivery is credited to 2300 Müştəri avansları (private.sale_receipt_account). The
-- delivery posting (process_sales_order_status) debits 1200 with the order total and then moves
-- least(orders.paid_amount, total) from 2300 to 1200. Credit instalments (post_credit_payment) never change
-- orders.paid_amount, so an instalment paid before delivery stayed in 2300 for good and 1200 kept the same
-- amount as debt the customer had already paid. Activating a credit before delivery is normal practice here,
-- so this happens in ordinary use.
--
-- From now on, right after the delivery entry, whatever the order still has in 2300 (its cash receipts and
-- their reversals, its delivery and earlier transfers) is moved to 1200 in a separate entry
-- 'credit_advance_transfer'. A later cancellation of the delivery reverses that entry, so the refundable
-- amount returns to 2300 as before. Delivered orders from the past get the same transfer once, dated with the
-- delivery entry, or today when that date is in a locked period (skipped when today is locked too).
--
-- The daily ledger check (private.ledger_reconciliation) gains "advances": the 2300 balance left on
-- delivered, not cancelled orders must be 0 (each order counted by its absolute balance, so an overdrawn
-- advance on one order cannot hide an open one on another).

-- 2300 balance (credit − debit) the ledger holds for one order: receipts linked to it (sales payments, credit
-- down payments and instalments of its credit contracts, their reversals and edits), its delivery and
-- cancellation entries and the transfers below.
CREATE OR REPLACE FUNCTION private.order_advance_balance(_tenant uuid, _order uuid)
RETURNS numeric
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  WITH contracts AS (
    SELECT c.id FROM public.credit_contracts c WHERE c.tenant_id = _tenant AND c.order_id = _order
  ), receipts AS (
    SELECT t.id FROM public.cash_transactions t
     WHERE t.tenant_id = _tenant AND t.reversal_of IS NULL
       AND (t.reference_id = _order
            OR (t.reference_id IS NULL AND t.category IN ('sales_payment', 'receivable_payment')
                AND t.reference = (SELECT o.order_no FROM public.orders o WHERE o.id = _order AND o.tenant_id = _tenant))
            OR (t.category = 'credit_initial' AND t.reference_id IN (SELECT id FROM contracts))
            OR (t.category = 'credit_payment' AND t.reference_id IN (
                  SELECT p.id FROM public.credit_payments p WHERE p.credit_id IN (SELECT id FROM contracts))))
  ), linked AS (
    SELECT id FROM receipts
    UNION SELECT r.id FROM public.cash_transactions r WHERE r.tenant_id = _tenant AND r.reversal_of IN (SELECT id FROM receipts)
  )
  SELECT round(coalesce(sum(l.credit - l.debit), 0), 2)
    FROM public.journal_lines l
    JOIN public.journal_entries e ON e.id = l.entry_id
    JOIN public.chart_of_accounts a ON a.id = l.account_id AND a.tenant_id = _tenant AND a.code = '2300'
   WHERE e.tenant_id = _tenant AND e.posted
     AND ((e.source_type IN ('cash_transaction', 'cash_transaction_adjustment') AND e.source_id IN (SELECT id FROM linked))
          OR (e.source_type IN ('sales_order_delivery', 'sales_order_cancellation',
                                'credit_advance_transfer', 'credit_advance_transfer_reversal') AND e.source_id = _order))
$$;

-- Moves what the delivered order still holds in 2300 to 1200. Returns the entry, or NULL when nothing is left
-- (or both the delivery date and today are in locked periods).
CREATE OR REPLACE FUNCTION private.transfer_order_advance(_tenant uuid, _order uuid, _date date)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  amount numeric := private.order_advance_balance(_tenant, _order);
  posting_date date := coalesce(_date, (now() AT TIME ZONE 'Asia/Baku')::date);
  order_no text;
BEGIN
  IF amount <= 0.005 THEN RETURN NULL; END IF;
  IF private.accounting_date_locked(_tenant, posting_date) THEN
    posting_date := (now() AT TIME ZONE 'Asia/Baku')::date;
    IF private.accounting_date_locked(_tenant, posting_date) THEN RETURN NULL; END IF;
  END IF;
  SELECT o.order_no INTO order_no FROM public.orders o WHERE o.id = _order;
  RETURN private.post_ledger_lines(_tenant, posting_date, order_no,
    'Təhvildən əvvəlki ödənişlərin avansdan debitora köçürülməsi', 'credit_advance_transfer', _order,
    jsonb_build_array(
      jsonb_build_object('account_id', private.ledger_account(_tenant, '2300'), 'debit', amount, 'credit', 0, 'memo', 'Avansın bağlanması'),
      jsonb_build_object('account_id', private.ledger_account(_tenant, '1200'), 'debit', 0, 'credit', amount, 'memo', 'Ödənilmiş debitor')));
END;
$$;

-- Delivery: move the remaining advance. Cancellation of a delivery: put the transferred amount back in 2300
-- (it becomes refundable again, like the payments the delivery entry itself moved).
CREATE OR REPLACE FUNCTION private.order_advance_on_accounting_event()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  delivery_date date;
  transferred numeric;
  order_no text;
BEGIN
  IF NEW.event_type = 'delivery' THEN
    SELECT e.entry_date INTO delivery_date FROM public.journal_entries e WHERE e.id = NEW.journal_entry_id;
    PERFORM private.transfer_order_advance(NEW.tenant_id, NEW.order_id, delivery_date);
  ELSIF NEW.event_type = 'cancellation' THEN
    SELECT round(coalesce(sum(CASE WHEN e.source_type = 'credit_advance_transfer' THEN l.debit ELSE -l.credit END), 0), 2)
      INTO transferred
      FROM public.journal_lines l
      JOIN public.journal_entries e ON e.id = l.entry_id
      JOIN public.chart_of_accounts a ON a.id = l.account_id AND a.code = '2300'
     WHERE e.tenant_id = NEW.tenant_id AND e.posted AND e.source_id = NEW.order_id
       AND e.source_type IN ('credit_advance_transfer', 'credit_advance_transfer_reversal');
    IF transferred > 0.005 THEN
      SELECT o.order_no INTO order_no FROM public.orders o WHERE o.id = NEW.order_id;
      PERFORM private.post_ledger_lines(NEW.tenant_id, (now() AT TIME ZONE 'Asia/Baku')::date, order_no,
        'Təhvilin ləğvi: avansın bərpası', 'credit_advance_transfer_reversal', NEW.order_id,
        jsonb_build_array(
          jsonb_build_object('account_id', private.ledger_account(NEW.tenant_id, '1200'), 'debit', transferred, 'credit', 0, 'memo', 'Debitorun bərpası'),
          jsonb_build_object('account_id', private.ledger_account(NEW.tenant_id, '2300'), 'debit', 0, 'credit', transferred, 'memo', 'Geri ödəniləcək məbləğ')));
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_order_advance_on_accounting_event ON public.order_accounting_events;
CREATE TRIGGER trg_order_advance_on_accounting_event
  AFTER INSERT ON public.order_accounting_events
  FOR EACH ROW EXECUTE FUNCTION private.order_advance_on_accounting_event();

-- Daily check: the existing four checks plus "advances".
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
  RETURN checks;
END;
$$;

REVOKE ALL ON FUNCTION private.order_advance_balance(uuid, uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION private.transfer_order_advance(uuid, uuid, date) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION private.order_advance_on_accounting_event() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION private.ledger_reconciliation(uuid) FROM PUBLIC, anon, authenticated;

-- History: delivered, not cancelled orders that still hold an advance get the transfer once.
DO $$
DECLARE
  item record;
  moved integer := 0;
BEGIN
  FOR item IN
    SELECT ev.tenant_id, ev.order_id, je.entry_date
      FROM public.order_accounting_events ev
      LEFT JOIN public.journal_entries je ON je.id = ev.journal_entry_id
     WHERE ev.event_type = 'delivery'
       AND NOT EXISTS (SELECT 1 FROM public.order_accounting_events c WHERE c.order_id = ev.order_id AND c.event_type = 'cancellation')
     ORDER BY ev.created_at
  LOOP
    IF private.transfer_order_advance(item.tenant_id, item.order_id, item.entry_date) IS NOT NULL THEN
      moved := moved + 1;
    END IF;
  END LOOP;
  RAISE NOTICE 'credit advance transfer: % orders moved from 2300 to 1200', moved;
END;
$$;
