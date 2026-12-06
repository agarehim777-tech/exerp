-- Hesabatlar: "Əməliyyat xərci" and the net result counted draft and pending expenses nobody had approved yet,
-- while the ledger (Mühasibat, Maliyyə hesabatları) books an expense only once it is approved or paid. The total now
-- takes approved, paid and refund-pending expenses (the money has left until the refund is done); the ones still
-- waiting for approval come back separately as pending_expense. The rest of report_totals is unchanged from
-- 20261123100000.

CREATE OR REPLACE FUNCTION public.report_totals(_tenant_id uuid, _from date DEFAULT NULL, _to date DEFAULT NULL,
  _warehouse_id uuid DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO ''
AS $$
DECLARE result jsonb;
BEGIN
  IF auth.uid() IS NULL OR NOT coalesce(private.has_module_access(_tenant_id,'reports','view'),false) THEN
    RAISE EXCEPTION 'permission_denied';
  END IF;

  WITH scope AS (
    SELECT o.id, o.total, o.customer_id,
           EXISTS(SELECT 1 FROM public.order_accounting_events e WHERE e.order_id=o.id AND e.event_type='delivery') delivered
      FROM public.orders o
     WHERE o.tenant_id=_tenant_id AND o.status::text<>'cancelled'
       AND (_from IS NULL OR o.order_date>=_from) AND (_to IS NULL OR o.order_date<=_to)
       AND (_warehouse_id IS NULL OR coalesce(
             (SELECT d.warehouse_id FROM public.deliveries d WHERE d.order_id=o.id AND d.status::text<>'cancelled' ORDER BY d.created_at, d.id LIMIT 1),
             (SELECT r.warehouse_id FROM public.stock_reservations r WHERE r.order_id=o.id ORDER BY r.created_at, r.id LIMIT 1)
           )=_warehouse_id)
  ), delivered AS (
    -- Whole company: the cost booked at delivery. One warehouse: what that warehouse booked for the order.
    SELECT CASE WHEN _warehouse_id IS NULL THEN
        coalesce((SELECT sum(e.cogs) FROM scope s JOIN public.order_accounting_events e
                   ON e.order_id=s.id AND e.tenant_id=_tenant_id AND e.event_type='delivery'),0)
      ELSE
        coalesce((SELECT sum(a.total_cost) FROM scope s JOIN public.sales_cost_allocations a
                   ON a.order_id=s.id AND a.tenant_id=_tenant_id
                  WHERE s.delivered AND a.reversed_at IS NULL AND a.warehouse_id=_warehouse_id),0)
      END cost
  ), estimated AS (
    SELECT coalesce(sum(i.qty * coalesce(nullif(p.cost_price,0), (
             SELECT sum(b.on_hand*b.avg_cost)/nullif(sum(b.on_hand),0)
               FROM public.stock_balances b WHERE b.tenant_id=_tenant_id AND b.product_id=i.product_id AND b.on_hand>0
                AND (_warehouse_id IS NULL OR b.warehouse_id=_warehouse_id)
           ), 0)),0) cost
      FROM scope s
      JOIN public.order_items i ON i.order_id=s.id AND i.tenant_id=_tenant_id
      LEFT JOIN public.products p ON p.id=i.product_id AND p.tenant_id=_tenant_id
     WHERE NOT s.delivered
  ), production AS (
    SELECT coalesce(sum(b.total_cost),0) cost, count(*) n FROM public.production_batches b
     WHERE b.tenant_id=_tenant_id AND b.reversed_at IS NULL AND (_warehouse_id IS NULL OR b.warehouse_id=_warehouse_id)
       AND (_from IS NULL OR b.completed_at::date>=_from) AND (_to IS NULL OR b.completed_at::date<=_to)
  )
  SELECT jsonb_build_object(
    'revenue', coalesce((SELECT sum(total) FROM scope),0),
    'order_count', (SELECT count(*) FROM scope),
    'active_customers', (SELECT count(DISTINCT customer_id) FROM scope),
    'operating_expense', coalesce((SELECT sum(e.amount) FROM public.expenses e WHERE e.tenant_id=_tenant_id
        AND e.status IN ('approved','paid','refund_pending')
        AND (_from IS NULL OR e.expense_date>=_from) AND (_to IS NULL OR e.expense_date<=_to)),0),
    'pending_expense', coalesce((SELECT sum(e.amount) FROM public.expenses e WHERE e.tenant_id=_tenant_id
        AND e.status IN ('draft','pending')
        AND (_from IS NULL OR e.expense_date>=_from) AND (_to IS NULL OR e.expense_date<=_to)),0),
    'production_cost', production.cost,
    'production_count', production.n,
    'sales_cost', round(delivered.cost + estimated.cost, 2),
    'sales_cost_estimated', round(estimated.cost, 2),
    'warehouse_id', _warehouse_id
  ) INTO result FROM delivered, estimated, production;
  RETURN result;
END $$;
REVOKE ALL ON FUNCTION public.report_totals(uuid,date,date,uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.report_totals(uuid,date,date,uuid) TO authenticated;

-- The monthly trend's expense line takes the same expenses as the total.
CREATE OR REPLACE FUNCTION public.report_monthly_trend(_tenant_id uuid, _anchor date DEFAULT current_date, _months integer DEFAULT 6)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO ''
AS $$
DECLARE start_month date; result jsonb;
BEGIN
  IF auth.uid() IS NULL OR NOT coalesce(private.has_module_access(_tenant_id,'reports','view'),false) THEN
    RAISE EXCEPTION 'permission_denied';
  END IF;
  start_month := (date_trunc('month', coalesce(_anchor,current_date)) - make_interval(months => greatest(1,least(_months,24)) - 1))::date;
  SELECT coalesce(jsonb_agg(jsonb_build_object('month', to_char(m,'YYYY-MM-DD'), 'revenue', rev, 'expense', exp) ORDER BY m),'[]'::jsonb)
  INTO result
  FROM (
    SELECT m::date m,
      coalesce((SELECT sum(o.total) FROM public.orders o WHERE o.tenant_id=_tenant_id AND o.status::text<>'cancelled'
        AND o.order_date >= m AND o.order_date < m + interval '1 month'),0) rev,
      coalesce((SELECT sum(e.amount) FROM public.expenses e WHERE e.tenant_id=_tenant_id AND e.status IN ('approved','paid','refund_pending')
        AND e.expense_date >= m AND e.expense_date < m + interval '1 month'),0) exp
    FROM generate_series(start_month, date_trunc('month', coalesce(_anchor,current_date)), interval '1 month') m
  ) t;
  RETURN result;
END $$;
REVOKE ALL ON FUNCTION public.report_monthly_trend(uuid,date,integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.report_monthly_trend(uuid,date,integer) TO authenticated;

NOTIFY pgrst, 'reload schema';
