-- The payables check (20261213090000) counted every shipment receipt as owed to the supplier.
--
-- The live tenant's first purchasing receipts were made before purchasing posted to the ledger: they have no
-- journal entry, never credited 2200, and their stock reached 2050 through the one-time inventory alignment
-- against 3000 (20261204100000). The check therefore showed them as a 2200 difference that no posting can
-- explain.
--
-- A receipt now counts only when its 'procurement_receipt' journal entry is posted. receive_landed_cost_shipment
-- writes that entry in the same transaction as the receipt, so a new receipt without one cannot occur; vendor
-- invoice payments and VAT postings already carry a required journal entry. Read only; nothing is posted.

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
                     AND EXISTS (SELECT 1 FROM public.journal_entries j
                                  WHERE j.tenant_id = _tenant AND j.source_type = 'procurement_receipt'
                                    AND j.source_id = r.id AND j.posted)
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

REVOKE ALL ON FUNCTION private.payables_register(uuid) FROM PUBLIC, anon, authenticated;
