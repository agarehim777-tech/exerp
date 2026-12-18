-- Compare the archive snapshot with its restore, not with a later production state.
-- Commutative checksums avoid building large JSON arrays. Keep the manifest encrypted.
SELECT 'auth.users', count(*), sum(hashtextextended(id::text,0)) FROM auth.users
UNION ALL SELECT 'auth.identities',count(*),sum(hashtextextended(row(user_id,provider,provider_id)::text,0)) FROM auth.identities
UNION ALL SELECT 'tenants',count(*),sum(hashtextextended(to_jsonb(r)::text,0)) FROM public.tenants r
UNION ALL SELECT 'tenant_members',count(*),sum(hashtextextended(to_jsonb(r)::text,0)) FROM public.tenant_members r
UNION ALL SELECT 'customers',count(*),sum(hashtextextended(to_jsonb(r)::text,0)) FROM public.customers r
UNION ALL SELECT 'products',count(*),sum(hashtextextended(to_jsonb(r)::text,0)) FROM public.products r
UNION ALL SELECT 'orders',count(*),sum(hashtextextended(to_jsonb(r)::text,0)) FROM public.orders r
UNION ALL SELECT 'credit_contracts',count(*),sum(hashtextextended(to_jsonb(r)::text,0)) FROM public.credit_contracts r
UNION ALL SELECT 'credit_payments',count(*),sum(hashtextextended(to_jsonb(r)::text,0)) FROM public.credit_payments r
UNION ALL SELECT 'cash_transactions',count(*),sum(hashtextextended(to_jsonb(r)::text,0)) FROM public.cash_transactions r
UNION ALL SELECT 'stock_balances',count(*),sum(hashtextextended(to_jsonb(r)::text,0)) FROM public.stock_balances r
UNION ALL SELECT 'stock_reservations',count(*),sum(hashtextextended(to_jsonb(r)::text,0)) FROM public.stock_reservations r
UNION ALL SELECT 'sales_invoices',count(*),sum(hashtextextended(to_jsonb(r)::text,0)) FROM public.sales_invoices r
UNION ALL SELECT 'deliveries',count(*),sum(hashtextextended(to_jsonb(r)::text,0)) FROM public.deliveries r
UNION ALL SELECT 'order_accounting_events',count(*),sum(hashtextextended(to_jsonb(r)::text,0)) FROM public.order_accounting_events r
ORDER BY 1;
