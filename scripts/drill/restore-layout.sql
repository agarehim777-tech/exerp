-- Minimal receiving tables: no Supabase roles, triggers or production code in
-- the disposable instance. Enum values serialize as strings in the fingerprint.
SELECT 'CREATE SCHEMA auth;';
SELECT format('CREATE TABLE %I.%I (%s);',n.nspname,c.relname,
  string_agg(format('%I %s',a.attname,CASE WHEN t.typtype='e' THEN 'text'
    WHEN t.typnamespace='pg_catalog'::regnamespace THEN format_type(a.atttypid,a.atttypmod)
    ELSE 'text' END),', ' ORDER BY a.attnum))
FROM pg_attribute a
JOIN pg_class c ON c.oid=a.attrelid
JOIN pg_namespace n ON n.oid=c.relnamespace
JOIN pg_type t ON t.oid=a.atttypid
WHERE a.attnum>0 AND NOT a.attisdropped AND a.attgenerated=''
  AND ((n.nspname='auth' AND c.relname IN ('users','identities'))
    OR (n.nspname='public' AND c.relname IN ('tenants','tenant_members','customers','products',
      'orders','credit_contracts','credit_payments','cash_transactions','stock_balances',
      'stock_reservations','sales_invoices','deliveries','order_accounting_events')))
GROUP BY n.nspname,c.relname ORDER BY 1;
