-- One calendar for every screen.
--
-- 1. The database ran on UTC, so the 28 functions that use current_date / now()::date / created_at::date
--    (overdue, due today, period filters, report ranges) counted a different "today" than the app between
--    00:00 and 04:00 Baku time. The database default time zone is now Asia/Baku (new sessions).
-- 2. Satış paneli (sales_dashboard) dated sales by created_at::date in UTC while İdarəetmə paneli and
--    Hesabatlar use the sale's own order_date; a backdated sale or one entered after 20:00 landed in another
--    day or month. It now uses order_date (quotes keep their created date).
-- 3. "Açıq sifariş" was draft/pending/confirmed/processing here, everything not delivered or cancelled on the
--    dashboard; both now mean "not delivered and not cancelled" (shipped orders are still open).

DO $$
BEGIN
  EXECUTE format('ALTER DATABASE %I SET timezone TO %L', current_database(), 'Asia/Baku');
EXCEPTION WHEN insufficient_privilege OR feature_not_supported THEN
  RAISE NOTICE 'could not set the database time zone; functions keep the server default';
END;
$$;

CREATE OR REPLACE FUNCTION public.sales_dashboard(_tenant uuid, _from date, _to date)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE result JSONB;
BEGIN
  IF NOT public.is_tenant_member(_tenant, auth.uid()) THEN RAISE EXCEPTION 'forbidden'; END IF;
  SELECT jsonb_build_object(
    'revenue', COALESCE((SELECT SUM(total) FROM public.orders WHERE tenant_id = _tenant AND order_date BETWEEN _from AND _to AND status <> 'cancelled'), 0),
    'orders_count', COALESCE((SELECT COUNT(*) FROM public.orders WHERE tenant_id = _tenant AND order_date BETWEEN _from AND _to), 0),
    'open_orders', COALESCE((SELECT COUNT(*) FROM public.orders WHERE tenant_id = _tenant AND status::TEXT NOT IN ('delivered','cancelled')), 0),
    'avg_ticket', COALESCE((SELECT AVG(total) FROM public.orders WHERE tenant_id = _tenant AND order_date BETWEEN _from AND _to AND status <> 'cancelled'), 0),
    'quotes_open', COALESCE((SELECT COUNT(*) FROM public.quotes WHERE tenant_id = _tenant AND status IN ('draft','sent')), 0),
    'quotes_won_amount', COALESCE((SELECT SUM(total) FROM public.quotes WHERE tenant_id = _tenant AND status = 'accepted' AND created_at::DATE BETWEEN _from AND _to), 0),
    'daily', COALESCE((
      SELECT jsonb_agg(row_to_json(d) ORDER BY d.day)
      FROM (
        SELECT order_date AS day, SUM(total) AS amount, COUNT(*) AS cnt
        FROM public.orders
        WHERE tenant_id = _tenant AND order_date BETWEEN _from AND _to AND status <> 'cancelled'
        GROUP BY order_date
      ) d
    ), '[]'::jsonb),
    'status_breakdown', COALESCE((
      SELECT jsonb_object_agg(status, cnt) FROM (
        SELECT status::TEXT AS status, COUNT(*) AS cnt FROM public.orders WHERE tenant_id = _tenant AND order_date BETWEEN _from AND _to GROUP BY status
      ) s
    ), '{}'::jsonb),
    'top_customers', COALESCE((
      SELECT jsonb_agg(row_to_json(t)) FROM (
        SELECT c.id, c.name, SUM(o.total) AS amount, COUNT(o.id) AS orders_count
        FROM public.orders o JOIN public.customers c ON c.id = o.customer_id
        WHERE o.tenant_id = _tenant AND o.order_date BETWEEN _from AND _to AND o.status <> 'cancelled'
        GROUP BY c.id, c.name ORDER BY amount DESC LIMIT 5
      ) t
    ), '[]'::jsonb),
    'top_products', COALESCE((
      SELECT jsonb_agg(row_to_json(p)) FROM (
        SELECT pr.id, pr.name, SUM(oi.qty) AS qty, SUM(oi.line_total) AS amount
        FROM public.order_items oi
        JOIN public.orders o ON o.id = oi.order_id
        JOIN public.products pr ON pr.id = oi.product_id
        WHERE o.tenant_id = _tenant AND o.order_date BETWEEN _from AND _to AND o.status <> 'cancelled'
        GROUP BY pr.id, pr.name ORDER BY amount DESC NULLS LAST LIMIT 5
      ) p
    ), '[]'::jsonb)
  ) INTO result;
  RETURN result;
END $function$;
