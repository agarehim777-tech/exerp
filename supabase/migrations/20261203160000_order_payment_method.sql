-- Sales remember how they are paid. orders had no payment method, so every sale without a credit showed as
-- "Nağd" whether it was paid in cash, by card or by bank transfer, and the sale form offered only Nağd/Kredit.
--
-- orders.payment_method: cash | card | transfer | credit.
--   * credit is set by the credit contract itself (a sale with a credit contract is a credit sale);
--   * the sale form sets cash / card / transfer (set_sales_order_payment_method);
--   * a sale without a method takes it from its first payment: a bank account means transfer, a cash desk cash.
-- Existing sales are filled the same way.

ALTER TABLE public.orders ADD COLUMN IF NOT EXISTS payment_method text;
DO $$
BEGIN
  ALTER TABLE public.orders ADD CONSTRAINT orders_payment_method_check
    CHECK (payment_method IS NULL OR payment_method IN ('cash', 'card', 'transfer', 'credit'));
EXCEPTION WHEN duplicate_object THEN NULL;
END;
$$;

UPDATE public.orders o SET payment_method = 'credit'
 WHERE o.payment_method IS NULL AND EXISTS (SELECT 1 FROM public.credit_contracts c WHERE c.order_id = o.id);

UPDATE public.orders o SET payment_method = first_payment.method
  FROM (
    SELECT DISTINCT ON (t.reference_id) t.reference_id AS order_id,
           CASE WHEN a.type = 'bank' THEN 'transfer' ELSE 'cash' END AS method
      FROM public.cash_transactions t JOIN public.cash_accounts a ON a.id = t.account_id
     WHERE t.category IN ('sales_payment', 'receivable_payment') AND t.direction = 'in' AND t.reference_id IS NOT NULL
     ORDER BY t.reference_id, t.created_at, t.id
  ) first_payment
 WHERE o.id = first_payment.order_id AND o.payment_method IS NULL;

CREATE OR REPLACE FUNCTION private.mark_credit_sale()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF NEW.order_id IS NOT NULL THEN
    UPDATE public.orders SET payment_method = 'credit' WHERE id = NEW.order_id AND payment_method IS DISTINCT FROM 'credit';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_mark_credit_sale ON public.credit_contracts;
CREATE TRIGGER trg_mark_credit_sale
  AFTER INSERT ON public.credit_contracts
  FOR EACH ROW EXECUTE FUNCTION private.mark_credit_sale();

CREATE OR REPLACE FUNCTION private.payment_method_from_first_payment()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  UPDATE public.orders o
     SET payment_method = CASE WHEN a.type = 'bank' THEN 'transfer' ELSE 'cash' END
    FROM public.cash_accounts a
   WHERE a.id = NEW.account_id AND o.id = NEW.reference_id AND o.tenant_id = NEW.tenant_id AND o.payment_method IS NULL;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_payment_method_from_first_payment ON public.cash_transactions;
CREATE TRIGGER trg_payment_method_from_first_payment
  AFTER INSERT ON public.cash_transactions
  FOR EACH ROW WHEN (NEW.category IN ('sales_payment', 'receivable_payment') AND NEW.direction = 'in' AND NEW.reference_id IS NOT NULL)
  EXECUTE FUNCTION private.payment_method_from_first_payment();

-- The sale form's choice for a sale without a credit. A credit sale stays a credit sale.
CREATE OR REPLACE FUNCTION public.set_sales_order_payment_method(_tenant_id uuid, _order_id uuid, _method text)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE target public.orders%rowtype;
BEGIN
  IF auth.uid() IS NULL OR NOT private.has_module_access(_tenant_id, 'sales', 'edit') THEN RAISE EXCEPTION 'permission_denied'; END IF;
  IF _method NOT IN ('cash', 'card', 'transfer') THEN RAISE EXCEPTION 'invalid_payment_method'; END IF;
  SELECT * INTO target FROM public.orders WHERE id = _order_id AND tenant_id = _tenant_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'order_not_found'; END IF;
  IF target.payment_method = 'credit'
     OR EXISTS (SELECT 1 FROM public.credit_contracts c WHERE c.order_id = target.id AND c.status <> 'cancelled') THEN
    RAISE EXCEPTION 'credit_sale_payment_method_fixed';
  END IF;
  UPDATE public.orders SET payment_method = _method WHERE id = target.id;
  RETURN _method;
END;
$$;

REVOKE ALL ON FUNCTION public.set_sales_order_payment_method(uuid, uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_sales_order_payment_method(uuid, uuid, text) TO authenticated;
REVOKE ALL ON FUNCTION private.mark_credit_sale() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION private.payment_method_from_first_payment() FROM PUBLIC, anon, authenticated;
