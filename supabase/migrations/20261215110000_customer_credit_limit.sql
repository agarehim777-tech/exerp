-- Customer credit limit.
--
-- The "Kredit limiti" field of the new-customer form was never stored (customers had no such column), so every
-- customer showed a 0 limit and nothing compared a sale with it. Now the limit is a column on customers and
-- customer_credit_exposure returns the customer's open amount, built from documents:
--   * non-cancelled sales without a credit contract: total − paid_amount;
--   * credit contracts that are not closed or cancelled: unpaid principal of instalments that are not waived.
-- The sales form shows a warning when a sale would take the customer over the limit; it does not block the
-- sale (selling on credit before delivery is an intended way of working). A limit of 0 means "no limit".

ALTER TABLE public.customers
  ADD COLUMN IF NOT EXISTS credit_limit numeric(14,2) NOT NULL DEFAULT 0;
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'customers_credit_limit_nonnegative') THEN
    ALTER TABLE public.customers ADD CONSTRAINT customers_credit_limit_nonnegative CHECK (credit_limit >= 0);
  END IF;
END $$;

CREATE OR REPLACE FUNCTION public.customer_credit_exposure(_tenant_id uuid, _customer_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO ''
AS $$
DECLARE
  v_limit numeric;
  v_orders numeric;
  v_credits numeric;
BEGIN
  IF auth.uid() IS NULL OR NOT (coalesce(private.has_module_access(_tenant_id, 'sales', 'view'), false)
                                OR coalesce(private.has_module_access(_tenant_id, 'crm', 'view'), false)) THEN
    RAISE EXCEPTION 'permission_denied';
  END IF;
  SELECT c.credit_limit INTO v_limit FROM public.customers c WHERE c.id = _customer_id AND c.tenant_id = _tenant_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'customer_not_found'; END IF;

  SELECT coalesce(sum(greatest(0, coalesce(o.total, 0) - coalesce(o.paid_amount, 0))), 0) INTO v_orders
    FROM public.orders o
   WHERE o.tenant_id = _tenant_id AND o.customer_id = _customer_id
     AND o.status::text <> 'cancelled'
     AND NOT EXISTS (SELECT 1 FROM public.credit_contracts cc WHERE cc.order_id = o.id);

  SELECT coalesce(sum(greatest(0, coalesce(i.principal_due, 0) - coalesce(i.principal_paid, 0))), 0) INTO v_credits
    FROM public.credit_installments i
    JOIN public.credit_contracts cc ON cc.id = i.credit_id
   WHERE cc.tenant_id = _tenant_id AND cc.customer_id = _customer_id
     AND cc.status NOT IN ('closed', 'cancelled', 'draft') AND i.status <> 'waived';

  RETURN jsonb_build_object(
    'credit_limit', round(coalesce(v_limit, 0), 2),
    'exposure', round(v_orders + v_credits, 2),
    'available', CASE WHEN coalesce(v_limit, 0) > 0 THEN round(v_limit - v_orders - v_credits, 2) END);
END;
$$;
REVOKE ALL ON FUNCTION public.customer_credit_exposure(uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.customer_credit_exposure(uuid, uuid) TO authenticated, service_role;

NOTIFY pgrst, 'reload schema';
