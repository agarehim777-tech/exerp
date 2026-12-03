-- Customers: deleting one with history, and the FİN kept in two places.
--
-- 1. "Sil" on a customer ran DELETE FROM customers. Sales, invoices, quotes, deals and cash lines point at the
--    customer with ON DELETE SET NULL, so they stayed and became "Naməlum müştəri"; CRM activities, tasks,
--    documents and service cases were deleted with the customer (CASCADE); a customer with a credit could not
--    be deleted at all. remove_customer archives a customer with any history (archived_at) and deletes only
--    an unused one. Archived customers leave the lists and pickers; their history keeps them.
-- 2. The CRM kept the FİN inside a JSON note (notes = '__crm_meta__:{"fin_code":...}') while the opening-balance
--    import, Borclar and the risk register read customers.fin. Existing FİNs move into customers.fin; the app
--    now writes and reads that column.

ALTER TABLE public.customers ADD COLUMN IF NOT EXISTS archived_at timestamptz;

CREATE OR REPLACE FUNCTION private.crm_meta(_notes text)
RETURNS jsonb
LANGUAGE plpgsql
IMMUTABLE
SET search_path = ''
AS $$
BEGIN
  IF _notes IS NULL OR left(_notes, 13) <> '__crm_meta__:' THEN RETURN NULL; END IF;
  RETURN substr(_notes, 14)::jsonb;
EXCEPTION WHEN others THEN
  RETURN NULL;
END;
$$;

UPDATE public.customers
   SET fin = upper(btrim(private.crm_meta(notes)->>'fin_code'))
 WHERE coalesce(btrim(fin), '') = ''
   AND coalesce(btrim(private.crm_meta(notes)->>'fin_code'), '') <> '';

CREATE OR REPLACE FUNCTION public.remove_customer(_customer_id uuid)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  target public.customers%rowtype;
BEGIN
  SELECT * INTO target FROM public.customers WHERE id = _customer_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'customer_not_found'; END IF;
  IF auth.uid() IS NULL OR NOT private.has_module_access(target.tenant_id, 'crm', 'edit') THEN
    RAISE EXCEPTION 'permission_denied';
  END IF;

  IF EXISTS (SELECT 1 FROM public.orders WHERE customer_id = target.id)
     OR EXISTS (SELECT 1 FROM public.credit_contracts WHERE customer_id = target.id)
     OR EXISTS (SELECT 1 FROM public.sales_invoices WHERE customer_id = target.id)
     OR EXISTS (SELECT 1 FROM public.quotes WHERE customer_id = target.id)
     OR EXISTS (SELECT 1 FROM public.cash_transactions WHERE customer_id = target.id)
     OR EXISTS (SELECT 1 FROM public.crm_deals WHERE customer_id = target.id)
     OR EXISTS (SELECT 1 FROM public.crm_activities WHERE customer_id = target.id)
     OR EXISTS (SELECT 1 FROM public.crm_tasks WHERE customer_id = target.id)
     OR EXISTS (SELECT 1 FROM public.customer_documents WHERE customer_id = target.id)
     OR EXISTS (SELECT 1 FROM public.customer_service_cases WHERE customer_id = target.id) THEN
    UPDATE public.customers SET archived_at = coalesce(archived_at, now()) WHERE id = target.id;
    RETURN 'archived';
  END IF;

  DELETE FROM public.customers WHERE id = target.id;
  RETURN 'deleted';
END;
$$;

REVOKE ALL ON FUNCTION public.remove_customer(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.remove_customer(uuid) TO authenticated;
