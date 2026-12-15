-- Sales numbering from the database, and a Satış paneli that counts like its revenue.
--
-- 1. The next sale number (SF-n) and credit contract number (İN-n) were worked out in the browser from the
--    sales it had loaded (the newest 200), so two people saving at once, or a long history, could produce a
--    number already taken; the database then refused the sale with a raw duplicate-key error. next_sales_numbers
--    reads the highest numbers in use. The browser asks for them just before saving and, if someone else took the
--    number in that moment, asks again once.
-- 2. sales_dashboard counted cancelled sales in "Sifariş sayı" while its revenue and average left them out.
-- 3. Revenue, the average sale and the daily line added AZN, USD and EUR totals into one ₼ figure. They are now
--    AZN figures, and revenue_by_currency lists every currency's own total for the page to show beside them.

CREATE OR REPLACE FUNCTION public.next_sales_numbers(_tenant_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  last_order integer;
  last_contract integer;
BEGIN
  IF auth.uid() IS NULL OR NOT coalesce(private.has_module_access(_tenant_id, 'sales', 'view'), false) THEN
    RAISE EXCEPTION 'permission_denied' USING ERRCODE = '42501';
  END IF;
  SELECT max((substring(order_no FROM '^SF-([0-9]+)$'))::integer) INTO last_order
    FROM public.orders WHERE tenant_id = _tenant_id AND order_no ~ '^SF-[0-9]+$';
  SELECT max((substring(contract_no FROM '^İN-([0-9]+)$'))::integer) INTO last_contract
    FROM public.credit_contracts WHERE tenant_id = _tenant_id AND contract_no ~ '^İN-[0-9]+$';
  RETURN jsonb_build_object(
    'order_no', 'SF-' || (greatest(coalesce(last_order, 1000), 1000) + 1),
    'contract_no', 'İN-' || (greatest(coalesce(last_contract, 1000), 1000) + 1));
END;
$$;
REVOKE ALL ON FUNCTION public.next_sales_numbers(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.next_sales_numbers(uuid) TO authenticated, service_role;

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
    'revenue', COALESCE((SELECT SUM(total) FROM public.orders WHERE tenant_id = _tenant AND order_date BETWEEN _from AND _to AND status <> 'cancelled' AND COALESCE(currency, 'AZN') = 'AZN'), 0),
    'revenue_by_currency', COALESCE((
      SELECT jsonb_agg(jsonb_build_object('currency', c.currency, 'amount', c.amount, 'count', c.cnt) ORDER BY c.currency <> 'AZN', c.currency)
      FROM (
        SELECT COALESCE(currency, 'AZN') AS currency, SUM(total) AS amount, COUNT(*) AS cnt
        FROM public.orders WHERE tenant_id = _tenant AND order_date BETWEEN _from AND _to AND status <> 'cancelled'
        GROUP BY COALESCE(currency, 'AZN')
      ) c
    ), '[]'::jsonb),
    'orders_count', COALESCE((SELECT COUNT(*) FROM public.orders WHERE tenant_id = _tenant AND order_date BETWEEN _from AND _to AND status <> 'cancelled'), 0),
    'cancelled_count', COALESCE((SELECT COUNT(*) FROM public.orders WHERE tenant_id = _tenant AND order_date BETWEEN _from AND _to AND status = 'cancelled'), 0),
    'open_orders', COALESCE((SELECT COUNT(*) FROM public.orders WHERE tenant_id = _tenant AND status::TEXT NOT IN ('delivered','cancelled')), 0),
    'avg_ticket', COALESCE((SELECT AVG(total) FROM public.orders WHERE tenant_id = _tenant AND order_date BETWEEN _from AND _to AND status <> 'cancelled' AND COALESCE(currency, 'AZN') = 'AZN'), 0),
    'quotes_open', COALESCE((SELECT COUNT(*) FROM public.quotes WHERE tenant_id = _tenant AND status IN ('draft','sent')), 0),
    'quotes_won_amount', COALESCE((SELECT SUM(total) FROM public.quotes WHERE tenant_id = _tenant AND status = 'accepted' AND created_at::DATE BETWEEN _from AND _to), 0),
    'daily', COALESCE((
      SELECT jsonb_agg(row_to_json(d) ORDER BY d.day)
      FROM (
        SELECT order_date AS day, SUM(total) AS amount, COUNT(*) AS cnt
        FROM public.orders
        WHERE tenant_id = _tenant AND order_date BETWEEN _from AND _to AND status <> 'cancelled' AND COALESCE(currency, 'AZN') = 'AZN'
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
        WHERE o.tenant_id = _tenant AND o.order_date BETWEEN _from AND _to AND o.status <> 'cancelled' AND COALESCE(o.currency, 'AZN') = 'AZN'
        GROUP BY c.id, c.name ORDER BY amount DESC LIMIT 5
      ) t
    ), '[]'::jsonb),
    'top_products', COALESCE((
      SELECT jsonb_agg(row_to_json(p)) FROM (
        SELECT pr.id, pr.name, SUM(oi.qty) AS qty, SUM(oi.line_total) AS amount
        FROM public.order_items oi
        JOIN public.orders o ON o.id = oi.order_id
        JOIN public.products pr ON pr.id = oi.product_id
        WHERE o.tenant_id = _tenant AND o.order_date BETWEEN _from AND _to AND o.status <> 'cancelled' AND COALESCE(o.currency, 'AZN') = 'AZN'
        GROUP BY pr.id, pr.name ORDER BY amount DESC NULLS LAST LIMIT 5
      ) p
    ), '[]'::jsonb)
  ) INTO result;
  RETURN result;
END $function$;

NOTIFY pgrst, 'reload schema';
