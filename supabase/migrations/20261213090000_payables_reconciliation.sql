-- The daily ledger check compares 2200 Təchizatçı borcları with what is owed to suppliers.
--
-- 2200 was never checked. The check "payables" now compares the 2200 credit balance with the documents that
-- move it:
--
--   + shipment receipts               landed value of each receipt (receive_landed_cost_shipment: Dr 2050 / Cr 2200)
--   + vendor invoice VAT postings     recoverable VAT of a paid vendor invoice (Dr VAT account / Cr 2200)
--   − vendor invoice payments         pay_vendor_invoice_atomic (Dr 2200 / Cr cash)
--   − shipment cost payments          pay_shipment_cost (Dr 2200 / Cr cash), less the reversed ones
--
-- A difference points to a posting that is missing, doubled or not reversed, or to a manual journal entry on
-- 2200. Read only; nothing is posted.
--
-- Reversing the cash line of a vendor invoice payment put the money back in the till but posted nothing (the
-- payment's journal is written by pay_vendor_invoice_atomic, not by the cash ledger trigger), so the cash check
-- would break and the invoice stayed paid. A paid vendor invoice cannot be reopened (paid_invoice_is_immutable),
-- so that cash line can no longer be reversed, changed or deleted (vendor_invoice_cash_is_immutable).

CREATE OR REPLACE FUNCTION private.payables_register(_tenant uuid)
RETURNS numeric
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT round(
      coalesce((SELECT sum(x.amount) FROM (
                  SELECT round(sum(l.landed_total), 2) AS amount
                    FROM public.procurement_receipts r JOIN public.procurement_receipt_lines l ON l.receipt_id = r.id
                   WHERE r.tenant_id = _tenant
                   GROUP BY r.id) x), 0)
    + coalesce((SELECT sum(round(p.tax_amount, 2)) FROM public.vendor_invoice_tax_postings p
                 WHERE p.tenant_id = _tenant), 0)
    - coalesce((SELECT sum(round(p.amount, 2)) FROM public.vendor_invoice_payments p
                 WHERE p.tenant_id = _tenant), 0)
    - coalesce((SELECT sum(round(t.amount, 2)) FROM public.cash_transactions t
                 WHERE t.tenant_id = _tenant AND t.category = 'shipment_cost_payment' AND t.reversal_of IS NULL), 0)
    + coalesce((SELECT sum(round(r.amount, 2)) FROM public.cash_transactions r
                  JOIN public.cash_transactions o ON o.id = r.reversal_of
                 WHERE r.tenant_id = _tenant AND o.category = 'shipment_cost_payment'), 0), 2)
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
  delivered_advances numeric;
  receivables numeric;
  receivable_accounts uuid[];
  payables numeric;
  payable_accounts uuid[];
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
  RETURN checks;
END;
$$;

CREATE OR REPLACE FUNCTION private.guard_vendor_invoice_cash()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF OLD.category = 'vendor_invoice_payment' THEN RAISE EXCEPTION 'vendor_invoice_cash_is_immutable'; END IF;
    RETURN OLD;
  END IF;
  IF TG_OP = 'UPDATE' AND OLD.category = 'vendor_invoice_payment' AND (
       NEW.tenant_id IS DISTINCT FROM OLD.tenant_id OR NEW.account_id IS DISTINCT FROM OLD.account_id
    OR NEW.direction IS DISTINCT FROM OLD.direction OR NEW.amount IS DISTINCT FROM OLD.amount
    OR NEW.currency IS DISTINCT FROM OLD.currency OR NEW.category IS DISTINCT FROM OLD.category
    OR NEW.reference_type IS DISTINCT FROM OLD.reference_type OR NEW.reference_id IS DISTINCT FROM OLD.reference_id
    OR NEW.reversal_of IS DISTINCT FROM OLD.reversal_of) THEN
    RAISE EXCEPTION 'vendor_invoice_cash_is_immutable';
  END IF;
  IF NEW.reversal_of IS NOT NULL AND NEW.reversal_of IS DISTINCT FROM (CASE WHEN TG_OP = 'UPDATE' THEN OLD.reversal_of END)
     AND EXISTS (SELECT 1 FROM public.cash_transactions o
                  WHERE o.id = NEW.reversal_of AND o.category = 'vendor_invoice_payment') THEN
    RAISE EXCEPTION 'vendor_invoice_cash_is_immutable';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_guard_vendor_invoice_cash ON public.cash_transactions;
CREATE TRIGGER trg_guard_vendor_invoice_cash BEFORE INSERT OR UPDATE OR DELETE ON public.cash_transactions
  FOR EACH ROW EXECUTE FUNCTION private.guard_vendor_invoice_cash();

REVOKE ALL ON FUNCTION private.payables_register(uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION private.ledger_reconciliation(uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION private.guard_vendor_invoice_cash() FROM PUBLIC, anon, authenticated;
