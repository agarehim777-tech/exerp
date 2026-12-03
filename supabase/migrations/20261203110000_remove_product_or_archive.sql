-- Deleting a product from the catalog. The app sent DELETE FROM products; for any product with stock history
-- the foreign keys refused it, the page still said "silindi" and the product came back on the next load.
-- remove_product decides on the server:
--   * stock on hand, reserved or in problem stock -> refused ('product_has_stock'), nothing changes;
--   * used by sales, invoices, quotes, stock or production history -> archived (is_active = false), so the
--     history keeps its product while lists and pickers no longer show it;
--   * never used -> deleted.

CREATE OR REPLACE FUNCTION public.remove_product(_product_id uuid)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  target public.products%rowtype;
BEGIN
  SELECT * INTO target FROM public.products WHERE id = _product_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'product_not_found'; END IF;
  IF auth.uid() IS NULL OR NOT private.has_module_access(target.tenant_id, 'warehouse', 'edit') THEN
    RAISE EXCEPTION 'permission_denied';
  END IF;

  IF EXISTS (SELECT 1 FROM public.stock_balances
              WHERE tenant_id = target.tenant_id AND product_id = target.id
                AND (on_hand <> 0 OR reserved <> 0 OR coalesce(problem_qty, 0) <> 0))
     OR EXISTS (SELECT 1 FROM public.stock_reservations
                 WHERE tenant_id = target.tenant_id AND product_id = target.id AND status = 'active') THEN
    RAISE EXCEPTION 'product_has_stock';
  END IF;

  -- Sales documents point at the product with ON DELETE SET NULL; deleting would cut them loose.
  IF EXISTS (SELECT 1 FROM public.order_items WHERE product_id = target.id)
     OR EXISTS (SELECT 1 FROM public.sales_invoice_lines WHERE product_id = target.id)
     OR EXISTS (SELECT 1 FROM public.quote_items WHERE product_id = target.id)
     OR EXISTS (SELECT 1 FROM public.customer_service_cases WHERE product_id = target.id) THEN
    UPDATE public.products SET is_active = false WHERE id = target.id;
    RETURN 'archived';
  END IF;

  BEGIN
    DELETE FROM public.products WHERE id = target.id;
    RETURN 'deleted';
  EXCEPTION WHEN foreign_key_violation OR restrict_violation THEN
    -- Stock balances and movements, cost layers, receipts, production or deliveries still reference it
    -- (ON DELETE RESTRICT raises restrict_violation, NO ACTION foreign_key_violation).
    UPDATE public.products SET is_active = false WHERE id = target.id;
    RETURN 'archived';
  END;
END;
$$;

REVOKE ALL ON FUNCTION public.remove_product(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.remove_product(uuid) TO authenticated;
