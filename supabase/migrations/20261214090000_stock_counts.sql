-- Stocktake (inventarizasiya) document.
--
-- A count difference could only be entered one product at a time (Anbar → Düzəliş, post_manual_stock_movement
-- 'adjust'), with no record of the count itself. A stock count now:
--
--   start_stock_count        opens a draft for one warehouse and copies its book quantities (on hand ≠ 0)
--   save_stock_count_line    stores the counted quantity of a product (NULL clears it); a product that is not
--                            on the list yet is added with its current book quantity
--   post_stock_count         compares each counted quantity with the book quantity at that moment and posts the
--                            difference as a 'manual_adjustment' movement that points at the count, so the
--                            existing ledger trigger books it like a manual count correction:
--                              surplus  -> Dr 2050 / Cr 4900 Sayım artıqlığı (at the average cost, or the
--                                          product's cost price when the balance has none)
--                              shortage -> Dr 6300 Sayım əskikliyi / Cr 2050 (FIFO layers, then average cost)
--                            Products that were not counted are left alone. The count is final once posted.
--   cancel_stock_count       drops a draft
--
-- One open draft per warehouse. Reading needs warehouse view; every change needs warehouse edit and goes through
-- these commands (no direct writes).

CREATE TABLE IF NOT EXISTS public.stock_counts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  count_no text NOT NULL,
  warehouse_id uuid NOT NULL REFERENCES public.warehouses(id) ON DELETE RESTRICT,
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'posted', 'cancelled')),
  note text,
  created_by uuid REFERENCES auth.users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  posted_by uuid REFERENCES auth.users(id),
  posted_at timestamptz,
  UNIQUE (tenant_id, count_no)
);
CREATE UNIQUE INDEX IF NOT EXISTS stock_counts_one_draft_per_warehouse
  ON public.stock_counts (warehouse_id) WHERE status = 'draft';
CREATE INDEX IF NOT EXISTS stock_counts_tenant_idx ON public.stock_counts (tenant_id, created_at DESC);

CREATE TABLE IF NOT EXISTS public.stock_count_lines (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  count_id uuid NOT NULL REFERENCES public.stock_counts(id) ON DELETE CASCADE,
  tenant_id uuid NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  product_id uuid NOT NULL REFERENCES public.products(id) ON DELETE RESTRICT,
  system_qty numeric(14,3) NOT NULL DEFAULT 0,
  counted_qty numeric(14,3) CHECK (counted_qty >= 0),
  book_qty numeric(14,3),
  difference numeric(14,3),
  unit_cost numeric(14,6),
  movement_id uuid REFERENCES public.stock_movements(id) ON DELETE RESTRICT,
  UNIQUE (count_id, product_id)
);
CREATE INDEX IF NOT EXISTS stock_count_lines_tenant_idx ON public.stock_count_lines (tenant_id);

ALTER TABLE public.stock_counts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.stock_count_lines ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS stock_counts_read ON public.stock_counts;
CREATE POLICY stock_counts_read ON public.stock_counts FOR SELECT TO authenticated
  USING (public.is_tenant_member(tenant_id, auth.uid()) AND coalesce(private.has_module_access(tenant_id, 'warehouse', 'view'), false));
DROP POLICY IF EXISTS stock_count_lines_read ON public.stock_count_lines;
CREATE POLICY stock_count_lines_read ON public.stock_count_lines FOR SELECT TO authenticated
  USING (public.is_tenant_member(tenant_id, auth.uid()) AND coalesce(private.has_module_access(tenant_id, 'warehouse', 'view'), false));
REVOKE ALL ON public.stock_counts, public.stock_count_lines FROM anon, authenticated;
GRANT SELECT ON public.stock_counts, public.stock_count_lines TO authenticated;
GRANT ALL ON public.stock_counts, public.stock_count_lines TO service_role;

CREATE OR REPLACE FUNCTION private.assert_stock_count_editor(_tenant_id uuid)
RETURNS void
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF auth.uid() IS NULL OR NOT coalesce(private.has_module_access(_tenant_id, 'warehouse', 'edit'), false) THEN
    RAISE EXCEPTION 'permission_denied';
  END IF;
END;
$$;

CREATE OR REPLACE FUNCTION public.start_stock_count(_tenant_id uuid, _warehouse_id uuid, _note text DEFAULT NULL)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  count_id uuid;
  next_no integer;
BEGIN
  PERFORM private.assert_stock_count_editor(_tenant_id);
  IF NOT EXISTS (SELECT 1 FROM public.warehouses WHERE id = _warehouse_id AND tenant_id = _tenant_id AND is_active) THEN
    RAISE EXCEPTION 'invalid_stock_scope';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtext('stock_count:' || _tenant_id::text));
  IF EXISTS (SELECT 1 FROM public.stock_counts WHERE warehouse_id = _warehouse_id AND status = 'draft') THEN
    RAISE EXCEPTION 'stock_count_open';
  END IF;
  SELECT count(*) + 1 INTO next_no FROM public.stock_counts WHERE tenant_id = _tenant_id;
  INSERT INTO public.stock_counts (tenant_id, count_no, warehouse_id, note, created_by)
    VALUES (_tenant_id, 'SAY-' || lpad(next_no::text, 4, '0'), _warehouse_id, nullif(trim(coalesce(_note, '')), ''), auth.uid())
    RETURNING id INTO count_id;
  INSERT INTO public.stock_count_lines (count_id, tenant_id, product_id, system_qty)
    SELECT count_id, _tenant_id, b.product_id, b.on_hand
      FROM public.stock_balances b
     WHERE b.tenant_id = _tenant_id AND b.warehouse_id = _warehouse_id AND coalesce(b.on_hand, 0) <> 0;
  INSERT INTO public.audit_events (id, tenant_id, actor_id, module, action, detail, payload)
    VALUES (gen_random_uuid()::text, _tenant_id, auth.uid(), 'warehouse', 'stock_count_started', 'Anbar sayımı açıldı',
      jsonb_build_object('count_id', count_id, 'warehouse_id', _warehouse_id));
  RETURN count_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.save_stock_count_line(_tenant_id uuid, _count_id uuid, _product_id uuid, _counted_qty numeric)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  sc public.stock_counts%rowtype;
  book numeric;
BEGIN
  PERFORM private.assert_stock_count_editor(_tenant_id);
  IF _counted_qty IS NOT NULL AND (_counted_qty < 0 OR _counted_qty::text IN ('NaN', 'Infinity')) THEN
    RAISE EXCEPTION 'invalid_stock_quantity';
  END IF;
  SELECT * INTO sc FROM public.stock_counts WHERE id = _count_id AND tenant_id = _tenant_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'stock_count_not_found'; END IF;
  IF sc.status <> 'draft' THEN RAISE EXCEPTION 'stock_count_closed'; END IF;
  PERFORM private.assert_stock_scope(_tenant_id, sc.warehouse_id, _product_id);
  UPDATE public.stock_count_lines SET counted_qty = _counted_qty WHERE count_id = sc.id AND product_id = _product_id;
  IF NOT FOUND THEN
    SELECT on_hand INTO book FROM public.stock_balances
     WHERE tenant_id = _tenant_id AND warehouse_id = sc.warehouse_id AND product_id = _product_id;
    INSERT INTO public.stock_count_lines (count_id, tenant_id, product_id, system_qty, counted_qty)
      VALUES (sc.id, _tenant_id, _product_id, coalesce(book, 0), _counted_qty);
  END IF;
END;
$$;

CREATE OR REPLACE FUNCTION public.post_stock_count(_tenant_id uuid, _count_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  sc public.stock_counts%rowtype;
  line public.stock_count_lines%rowtype;
  balance public.stock_balances%rowtype;
  book numeric;
  diff numeric;
  unit numeric;
  total numeric;
  movement uuid;
  note text;
  counted integer := 0;
  changed integer := 0;
  surplus numeric := 0;
  shortage numeric := 0;
  result jsonb;
BEGIN
  PERFORM private.assert_stock_count_editor(_tenant_id);
  SELECT * INTO sc FROM public.stock_counts WHERE id = _count_id AND tenant_id = _tenant_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'stock_count_not_found'; END IF;
  IF sc.status <> 'draft' THEN RAISE EXCEPTION 'stock_count_closed'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.warehouses WHERE id = sc.warehouse_id AND tenant_id = _tenant_id AND is_active) THEN
    RAISE EXCEPTION 'invalid_stock_scope';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.stock_count_lines WHERE count_id = sc.id AND counted_qty IS NOT NULL) THEN
    RAISE EXCEPTION 'stock_count_empty';
  END IF;
  PERFORM private.assert_open_accounting_period(_tenant_id, current_date);
  note := 'Sayım ' || sc.count_no;

  FOR line IN SELECT * FROM public.stock_count_lines
               WHERE count_id = sc.id AND counted_qty IS NOT NULL ORDER BY product_id FOR UPDATE LOOP
    counted := counted + 1;
    SELECT * INTO balance FROM public.stock_balances
     WHERE tenant_id = _tenant_id AND warehouse_id = sc.warehouse_id AND product_id = line.product_id FOR UPDATE;
    book := coalesce(balance.on_hand, 0);
    diff := line.counted_qty - book;
    movement := NULL;
    unit := NULL;
    IF diff > 0 THEN
      SELECT coalesce(nullif(balance.avg_cost, 0), nullif(p.cost_price, 0), 0) INTO unit
        FROM public.products p WHERE p.id = line.product_id;
      INSERT INTO public.stock_movements (tenant_id, warehouse_id, product_id, movement_type, quantity, unit_cost,
          reference_type, reference_id, note, created_by)
        VALUES (_tenant_id, sc.warehouse_id, line.product_id, 'adjustment', diff, unit, 'manual_adjustment', sc.id, note, auth.uid())
        RETURNING id INTO movement;
      -- 'adjustment' rows are not blended by the movement trigger, so the balance blends the cost itself.
      PERFORM private.raise_stock_balance(_tenant_id, sc.warehouse_id, line.product_id, diff, unit, true);
      INSERT INTO public.inventory_cost_layers (tenant_id, warehouse_id, product_id, source_movement_id, source_type, source_id,
          original_qty, remaining_qty, unit_cost)
        VALUES (_tenant_id, sc.warehouse_id, line.product_id, movement, 'manual_adjustment', sc.id, diff, diff, unit);
      surplus := surplus + round(diff * round(unit, 2), 2);
      changed := changed + 1;
    ELSIF diff < 0 THEN
      total := private.take_stock_out(_tenant_id, sc.warehouse_id, line.product_id, -diff);
      unit := round(total / -diff, 6);
      INSERT INTO public.stock_movements (tenant_id, warehouse_id, product_id, movement_type, quantity, unit_cost,
          reference_type, reference_id, note, created_by)
        VALUES (_tenant_id, sc.warehouse_id, line.product_id, 'adjustment', diff, unit, 'manual_adjustment', sc.id, note, auth.uid())
        RETURNING id INTO movement;
      shortage := shortage + round(-diff * round(unit, 2), 2);
      changed := changed + 1;
    END IF;
    UPDATE public.stock_count_lines SET book_qty = book, difference = diff, unit_cost = unit, movement_id = movement
     WHERE id = line.id;
  END LOOP;

  UPDATE public.stock_counts SET status = 'posted', posted_by = auth.uid(), posted_at = now() WHERE id = sc.id;
  result := jsonb_build_object('count_id', sc.id, 'counted', counted, 'changed', changed,
    'surplus_value', round(surplus, 2), 'shortage_value', round(shortage, 2));
  INSERT INTO public.audit_events (id, tenant_id, actor_id, module, action, detail, payload)
    VALUES (gen_random_uuid()::text, _tenant_id, auth.uid(), 'warehouse', 'stock_count_posted', sc.count_no || ' təsdiqləndi', result);
  RETURN result;
END;
$$;

CREATE OR REPLACE FUNCTION public.cancel_stock_count(_tenant_id uuid, _count_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE sc public.stock_counts%rowtype;
BEGIN
  PERFORM private.assert_stock_count_editor(_tenant_id);
  SELECT * INTO sc FROM public.stock_counts WHERE id = _count_id AND tenant_id = _tenant_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'stock_count_not_found'; END IF;
  IF sc.status <> 'draft' THEN RAISE EXCEPTION 'stock_count_closed'; END IF;
  UPDATE public.stock_counts SET status = 'cancelled' WHERE id = sc.id;
  INSERT INTO public.audit_events (id, tenant_id, actor_id, module, action, detail, payload)
    VALUES (gen_random_uuid()::text, _tenant_id, auth.uid(), 'warehouse', 'stock_count_cancelled', sc.count_no || ' ləğv edildi',
      jsonb_build_object('count_id', sc.id));
END;
$$;

REVOKE ALL ON FUNCTION private.assert_stock_count_editor(uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.start_stock_count(uuid, uuid, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.save_stock_count_line(uuid, uuid, uuid, numeric) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.post_stock_count(uuid, uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.cancel_stock_count(uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.start_stock_count(uuid, uuid, text) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.save_stock_count_line(uuid, uuid, uuid, numeric) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.post_stock_count(uuid, uuid) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.cancel_stock_count(uuid, uuid) TO authenticated, service_role;

NOTIFY pgrst, 'reload schema';
