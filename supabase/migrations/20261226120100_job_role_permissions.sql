-- What each job role may see and change. Owner, admin, member and viewer keep their rows.
-- A module without a row is closed for the role, both in the menu and in the server commands.
WITH granted(role, can_edit, modules) AS (VALUES
  ('seller', true, ARRAY['sales','crm','contracts','messages','notifications','support']),
  ('seller', false, ARRAY['dashboard','credits','receivables','invoices','deliveries','warehouse','help']),
  ('cashier', true, ARRAY['finance','credits','receivables','invoices','messages','notifications','support']),
  ('cashier', false, ARRAY['dashboard','sales','crm','help']),
  ('storekeeper', true, ARRAY['warehouse','deliveries','messages','notifications','support']),
  ('storekeeper', false, ARRAY['sales','procurement','vendors','production','help']),
  ('accountant', true, ARRAY['accounting','finance','invoices','tax','credits','receivables','vendors','procurement',
    'hr','kpi','reports','messages','notifications','support']),
  ('accountant', false, ARRAY['dashboard','sales','crm','contracts','warehouse','deliveries','production','projects','help'])
)
INSERT INTO public.role_permissions(role, module, can_view, can_edit)
SELECT g.role::public.app_role, m.module, true, g.can_edit FROM granted g CROSS JOIN LATERAL unnest(g.modules) AS m(module)
ON CONFLICT (role, module) DO NOTHING;

-- Companies where the caller's role may view at least one of the modules. It reads the role only: a module that is
-- switched off for the company hides its screens, but its rows are still needed by the other modules.
CREATE FUNCTION private.role_view_tenant_ids(_modules text[])
RETURNS SETOF uuid LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT DISTINCT tm.tenant_id FROM public.tenant_members tm
  JOIN public.role_permissions rp ON rp.role = tm.role AND rp.can_view AND rp.module = ANY(_modules)
  WHERE tm.user_id = auth.uid();
$$;
REVOKE ALL ON FUNCTION private.role_view_tenant_ids(text[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.role_view_tenant_ids(text[]) TO authenticated, service_role;

-- Company membership alone was enough to read salaries, cash and the ledger through the API. Restrictive policies
-- are added to the existing ones, so nobody gains access. The subquery runs once per query, not once per row.
CREATE POLICY employees_role_view ON public.employees AS RESTRICTIVE FOR SELECT TO authenticated
  USING (user_id = (SELECT auth.uid()) OR tenant_id IN (SELECT private.role_view_tenant_ids(ARRAY['hr'])));
CREATE POLICY employee_events_role_view ON public.employee_events AS RESTRICTIVE FOR SELECT TO authenticated
  USING (tenant_id IN (SELECT private.role_view_tenant_ids(ARRAY['hr'])));
-- Retired table that still holds old employee and finance records; the app does not read it.
CREATE POLICY tenant_collection_records_admin_view ON public.tenant_collection_records AS RESTRICTIVE FOR SELECT TO authenticated
  USING (tenant_id IN (SELECT private.admin_tenant_ids()));
CREATE POLICY journal_entries_role_view ON public.journal_entries AS RESTRICTIVE FOR SELECT TO authenticated
  USING (tenant_id IN (SELECT private.role_view_tenant_ids(ARRAY['accounting','reports'])));
CREATE POLICY journal_lines_role_view ON public.journal_lines AS RESTRICTIVE FOR SELECT TO authenticated
  USING (EXISTS (SELECT 1 FROM public.journal_entries e WHERE e.id = journal_lines.entry_id
    AND e.tenant_id IN (SELECT private.role_view_tenant_ids(ARRAY['accounting','reports']))));
CREATE POLICY expenses_role_view ON public.expenses AS RESTRICTIVE FOR SELECT TO authenticated
  USING (tenant_id IN (SELECT private.role_view_tenant_ids(ARRAY['finance','accounting','reports'])));
-- Sales screens show a customer's own payments; other cash movements need the cash module.
CREATE POLICY cash_transactions_role_view ON public.cash_transactions AS RESTRICTIVE FOR SELECT TO authenticated
  USING (tenant_id IN (SELECT private.role_view_tenant_ids(ARRAY['finance','accounting','reports']))
    OR (customer_id IS NOT NULL AND tenant_id IN (SELECT private.role_view_tenant_ids(ARRAY['sales','crm','credits']))));
-- Audit details of payroll, KPI and cash commands name people and amounts.
CREATE POLICY audit_events_role_view ON public.audit_events AS RESTRICTIVE FOR SELECT TO authenticated
  USING (actor_id = (SELECT auth.uid())
    OR CASE
      WHEN lower(module) IN ('hr','kpi') THEN tenant_id IN (SELECT private.role_view_tenant_ids(ARRAY['hr']))
      WHEN lower(module) IN ('finance','accounting') THEN tenant_id IN (SELECT private.role_view_tenant_ids(ARRAY['finance','accounting']))
      ELSE true
    END);

-- Names without salaries or contacts, for seller lists and for showing who did something.
CREATE FUNCTION public.employee_directory(_tenant_id uuid)
RETURNS TABLE (id uuid, record_key text, user_id uuid, full_name text, "position" text, department text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT e.id, e.record_key, e.user_id, e.full_name, e.position, e.department FROM public.employees e
  WHERE e.tenant_id = _tenant_id AND public.is_tenant_member(_tenant_id, auth.uid())
  ORDER BY e.full_name, e.id;
$$;
REVOKE ALL ON FUNCTION public.employee_directory(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.employee_directory(uuid) TO authenticated;

-- Commands whose check was too wide or tied to the old roles. Each one keeps its body; only the check changes, and
-- the migration stops if the expected text is not there.
DO $$
DECLARE
  item record;
  definition text;
BEGIN
  FOR item IN SELECT * FROM (VALUES
    -- Any company member could record a payment for an order.
    ('public.register_order_payment(uuid,numeric,uuid)',
      'NOT public.is_tenant_member(target.tenant_id, auth.uid())',
      'NOT coalesce(private.can_edit_any_module(target.tenant_id, ARRAY[''sales'',''finance'',''credits'',''invoices'']), false)'),
    -- The ledger totals follow the same rule as the ledger rows.
    ('public.trial_balance(uuid,date,date)',
      'public.is_tenant_member(_tenant, auth.uid())',
      '_tenant IN (SELECT private.role_view_tenant_ids(ARRAY[''accounting'',''reports'']))'),
    -- Selling on credit includes the initial payment and the start of the credit; later payments stay with credits.
    ('public.start_credit_contract(uuid,uuid,date)',
      'private.has_module_access(_tenant_id,''credits'',''edit'')',
      'coalesce(private.can_edit_any_module(_tenant_id, ARRAY[''credits'',''sales'']), false)'),
    ('public.post_credit_initial_payment(uuid,uuid,numeric,uuid,text)',
      'private.has_module_access(_tenant_id, ''credits'', ''edit'')',
      'coalesce(private.can_edit_any_module(_tenant_id, ARRAY[''credits'',''sales'']), false)'),
    ('public.post_credit_initial_payment(uuid,uuid,numeric,text,uuid,text)',
      'private.has_module_access(_tenant_id,''credits'',''edit'')',
      'private.can_edit_any_module(_tenant_id, ARRAY[''credits'',''sales''])'),
    -- A cashier (finance and invoices) collects an order's full debt without being able to change the sale.
    ('public.settle_receivable_atomic(uuid,text,jsonb)',
      'private.has_module_access(_tenant_id,''sales'',''edit'')',
      'private.can_edit_any_module(_tenant_id, ARRAY[''sales'',''invoices''])')
  ) AS v(signature, old_check, new_check) LOOP
    SELECT pg_get_functiondef(item.signature::regprocedure) INTO definition;
    IF position(item.old_check IN definition) = 0 THEN
      RAISE EXCEPTION '% does not contain the expected permission check', item.signature;
    END IF;
    EXECUTE replace(definition, item.old_check, item.new_check);
  END LOOP;
END $$;

-- An individual support restriction applies to every role except owner and admin.
CREATE OR REPLACE FUNCTION private.support_access_allows(_tenant_id uuid, _action text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT NOT EXISTS (
    SELECT 1 FROM private.support_access_restrictions r
    JOIN public.tenant_members m USING (tenant_id, user_id)
    WHERE r.tenant_id = _tenant_id AND r.user_id = auth.uid()
      AND m.role NOT IN ('owner', 'admin')
      AND (r.access_level = 'denied' OR _action = 'edit')
  );
$$;
DO $$
DECLARE
  item text;
  definition text;
BEGIN
  FOREACH item IN ARRAY ARRAY['public.list_support_access_restrictions(uuid)', 'public.set_support_access_restriction(uuid,uuid,text)'] LOOP
    SELECT pg_get_functiondef(item::regprocedure) INTO definition;
    IF position('m.role IN (''member'', ''viewer'')' IN definition) = 0 THEN
      RAISE EXCEPTION '% does not contain the expected role check', item;
    END IF;
    EXECUTE replace(definition, 'm.role IN (''member'', ''viewer'')', 'm.role NOT IN (''owner'', ''admin'')');
  END LOOP;
END $$;

NOTIFY pgrst, 'reload schema';
