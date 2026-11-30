-- Writes need edit on the owning module.
--
-- These tables let every member of a company insert, update and delete rows (their write policies only
-- checked membership): suppliers, purchase orders, goods receipts, supplier invoices and payments, procurement
-- shipments and costs, customers and CRM records, quotes, products, expense categories, sales shipments and
-- credit collection events. A RESTRICTIVE policy per write command now also requires edit on one of the
-- owning modules (private.has_module_access, which honours the role table and the company's enabled modules).
-- Restrictive policies are ANDed with the existing ones, so their extra checks (tag and customer in the same
-- company, PO line matches the receipt, ...) stay, and reading is unchanged: modules read each other's data
-- (sales reads customers and products). Server commands are SECURITY DEFINER and are not affected; no
-- invoker-rights function writes these tables.
-- Modules follow the app's permissions: a purchase order uses vendors.po (module vendors) and receipts use
-- procurement, so both count for procurement records; customers are created from CRM and from a sale.

CREATE OR REPLACE FUNCTION private.can_edit_any_module(_tenant uuid, _modules text[])
RETURNS boolean
LANGUAGE sql
STABLE
SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1 FROM unnest(_modules) AS m(module)
    WHERE coalesce(private.has_module_access(_tenant, m.module, 'edit'), false)
  );
$$;
REVOKE ALL ON FUNCTION private.can_edit_any_module(uuid, text[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.can_edit_any_module(uuid, text[]) TO authenticated, service_role;

DO $$
DECLARE
  spec record;
  cond text;
  cmd text;
BEGIN
  FOR spec IN SELECT * FROM (VALUES
    -- table, modules, parent table (for line tables without tenant_id), parent key column
    ('vendors',                       ARRAY['vendors','procurement'],           NULL, NULL),
    ('purchase_orders',               ARRAY['procurement','vendors'],           NULL, NULL),
    ('purchase_order_lines',          ARRAY['procurement','vendors'],           'purchase_orders', 'po_id'),
    ('goods_receipts',                ARRAY['procurement','vendors'],           NULL, NULL),
    ('goods_receipt_lines',           ARRAY['procurement','vendors'],           'goods_receipts', 'grn_id'),
    ('vendor_invoices',               ARRAY['procurement','vendors'],           NULL, NULL),
    ('vendor_invoice_lines',          ARRAY['procurement','vendors'],           'vendor_invoices', 'invoice_id'),
    ('po_payments',                   ARRAY['procurement','vendors','finance'], NULL, NULL),
    ('procurement_shipments',         ARRAY['procurement','vendors'],           NULL, NULL),
    ('procurement_shipment_lines',    ARRAY['procurement','vendors'],           NULL, NULL),
    ('procurement_shipment_costs',    ARRAY['procurement','vendors'],           NULL, NULL),
    ('procurement_cost_allocations',  ARRAY['procurement','vendors'],           NULL, NULL),
    ('procurement_landed_cost_lines', ARRAY['procurement','vendors'],           NULL, NULL),
    ('procurement_receipts',          ARRAY['procurement','vendors'],           NULL, NULL),
    ('procurement_receipt_lines',     ARRAY['procurement','vendors'],           'procurement_receipts', 'receipt_id'),
    ('customers',                     ARRAY['crm','sales'],                     NULL, NULL),
    ('customer_level_settings',       ARRAY['crm','sales'],                     NULL, NULL),
    ('crm_activities',                ARRAY['crm','sales'],                     NULL, NULL),
    ('crm_tasks',                     ARRAY['crm','sales'],                     NULL, NULL),
    ('crm_customer_tags',             ARRAY['crm','sales'],                     NULL, NULL),
    ('quotes',                        ARRAY['crm','sales'],                     NULL, NULL),
    ('quote_items',                   ARRAY['crm','sales'],                     'quotes', 'quote_id'),
    ('products',                      ARRAY['warehouse','procurement','production'], NULL, NULL),
    ('expense_categories',            ARRAY['finance'],                         NULL, NULL),
    ('sales_shipments',               ARRAY['sales','deliveries','warehouse'],  NULL, NULL),
    ('sales_shipment_items',          ARRAY['sales','deliveries','warehouse'],  'sales_shipments', 'shipment_id'),
    ('credit_collection_events',      ARRAY['credits'],                         NULL, NULL)
  ) AS t(tbl, modules, parent, parent_key)
  LOOP
    IF to_regclass('public.' || spec.tbl) IS NULL THEN CONTINUE; END IF;
    cond := CASE WHEN spec.parent IS NULL
      THEN format('private.can_edit_any_module(tenant_id, %L::text[])', spec.modules)
      ELSE format('EXISTS (SELECT 1 FROM public.%I p WHERE p.id = %I AND private.can_edit_any_module(p.tenant_id, %L::text[]))',
        spec.parent, spec.parent_key, spec.modules)
    END;
    FOREACH cmd IN ARRAY ARRAY['insert', 'update', 'delete'] LOOP
      EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', spec.tbl || '_module_' || cmd, spec.tbl);
      EXECUTE format('CREATE POLICY %I ON public.%I AS RESTRICTIVE FOR %s TO authenticated %s',
        spec.tbl || '_module_' || cmd, spec.tbl, upper(cmd),
        CASE cmd
          WHEN 'insert' THEN format('WITH CHECK (%s)', cond)
          WHEN 'update' THEN format('USING (%s) WITH CHECK (%s)', cond, cond)
          ELSE format('USING (%s)', cond)
        END);
    END LOOP;
  END LOOP;
END $$;
