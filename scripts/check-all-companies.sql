-- Run in a read-only transaction. Tenant IDs and documents never enter the job log.
WITH sales AS (
  SELECT tenant_id,id,order_no,status::text AS status FROM orders
), reserved AS (
  SELECT tenant_id,warehouse_id,product_id,sum(quantity) AS qty
  FROM stock_reservations WHERE status='active' GROUP BY 1,2,3
), events AS (
  SELECT tenant_id,order_id,bool_or(event_type='delivery') AS delivered,
    bool_or(event_type='cancellation') AS reversed
  FROM order_accounting_events GROUP BY 1,2
), receipts AS (
  SELECT x.tenant_id,x.category,x.reference_type,x.reference_id,
         coalesce(direct.id,contract.order_id,paid.order_id,legacy.id) AS order_id
  FROM cash_transactions x
  LEFT JOIN sales direct ON direct.tenant_id=x.tenant_id AND direct.id=x.reference_id
  LEFT JOIN credit_contracts contract ON contract.tenant_id=x.tenant_id AND contract.id=x.reference_id
  LEFT JOIN credit_payments p ON p.tenant_id=x.tenant_id AND p.id=x.reference_id
  LEFT JOIN credit_contracts paid ON paid.tenant_id=p.tenant_id AND paid.id=p.credit_id
  LEFT JOIN sales legacy ON legacy.tenant_id=x.tenant_id AND x.reference_id IS NULL AND legacy.order_no=x.reference
  WHERE x.reversal_of IS NULL AND (x.direction='in' OR x.category='sales_payment' OR x.reference_type IN ('sales_order','sales_payment'))
    AND NOT EXISTS (SELECT 1 FROM cash_transactions r WHERE r.tenant_id=x.tenant_id AND r.reversal_of=x.id)
), problems AS (
  SELECT 'credit' kind,c.tenant_id FROM credit_contracts c
  LEFT JOIN sales o ON o.tenant_id=c.tenant_id AND o.id=c.order_id
  WHERE c.order_id IS NOT NULL AND (o.id IS NULL OR (o.status='cancelled' AND c.status::text NOT IN ('closed','cancelled')))
  UNION ALL
  SELECT 'reservation',r.tenant_id FROM stock_reservations r
  LEFT JOIN sales o ON o.tenant_id=r.tenant_id AND o.id=r.order_id
  WHERE r.status='active' AND (o.id IS NULL OR o.status='cancelled')
  UNION ALL
  SELECT 'stock',tenant_id FROM reserved FULL JOIN stock_balances USING (tenant_id,warehouse_id,product_id)
  WHERE coalesce(qty,0)<>coalesce(stock_balances.reserved,0)
  UNION ALL
  SELECT 'invoice',i.tenant_id FROM sales_invoices i
  LEFT JOIN sales o ON o.tenant_id=i.tenant_id AND o.id=i.order_id
  WHERE i.order_id IS NOT NULL AND (o.id IS NULL OR (o.status='cancelled' AND i.status::text<>'cancelled'))
  UNION ALL
  SELECT 'delivery',d.tenant_id FROM deliveries d
  LEFT JOIN sales o ON o.tenant_id=d.tenant_id AND o.id=d.order_id
  WHERE o.id IS NULL OR (o.status='cancelled' AND d.status::text<>'cancelled')
  UNION ALL
  SELECT 'journal',o.tenant_id FROM sales o
  LEFT JOIN events e ON e.tenant_id=o.tenant_id AND e.order_id=o.id
  WHERE (o.status='delivered' AND e.delivered IS NOT TRUE)
     OR (o.status='cancelled' AND e.delivered AND e.reversed IS NOT TRUE)
  UNION ALL
  SELECT 'cash',x.tenant_id FROM receipts x
  LEFT JOIN sales o ON o.tenant_id=x.tenant_id AND o.id=x.order_id
  WHERE o.status='cancelled' OR (o.id IS NULL AND (x.category='sales_payment' OR x.reference_type IN ('sales_order','sales_payment')))
)
SELECT kind,count(DISTINCT tenant_id) AS affected_companies,count(*) AS issues
FROM problems GROUP BY kind ORDER BY kind;
