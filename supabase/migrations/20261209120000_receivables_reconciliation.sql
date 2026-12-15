-- The daily ledger check compares 1200 Debitor borcları with what customers owe.
--
-- 1200 was never checked: the receivables report and the balance sheet could drift apart unnoticed (the
-- credit instalments paid before delivery stayed in 2300 and inflated 1200 until 20261209100000). The check
-- "receivables" now compares the 1200 balance with the documents that put debt there:
--
--   delivered, not cancelled orders  delivery amount − receipts for the order (sales payments, credit down
--                                    payments, credit instalments without their penalty part), reversed
--                                    receipts left out
--   credits without a sale order     open principal (principal_due − principal_paid) of instalments that are
--                                    not waived, on credits that are not closed or cancelled (a restructured
--                                    credit is closed; its replacement carries the balance)
--   sales invoices without an order  total − paid_amount of posted, not cancelled invoices (an invoice linked
--                                    to an order is settled through the order)
--
-- Manual journal entries cannot use 1200, so any difference points to a document whose posting is missing,
-- doubled or not reversed. Read only; nothing is posted.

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
    SELECT t.id, round(t.amount, 2) AS amount FROM public.cash_transactions t JOIN delivered d
        ON t.reference_id = d.order_id OR (t.reference_id IS NULL AND t.reference = d.order_no)
     WHERE t.tenant_id = _tenant AND t.reversal_of IS NULL AND t.direction::text = 'in'
       AND t.category IN ('sales_payment', 'receivable_payment')
    UNION ALL
    SELECT t.id, round(t.amount, 2) FROM public.cash_transactions t JOIN contracts c ON t.reference_id = c.id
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
                   AND s.status::text <> 'cancelled'), 0), 2)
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
  RETURN checks;
END;
$$;

REVOKE ALL ON FUNCTION private.receivables_register(uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION private.ledger_reconciliation(uuid) FROM PUBLIC, anon, authenticated;
