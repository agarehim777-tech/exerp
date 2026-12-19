-- Reduced relational fixture for the backup pipeline and reporting workload only.
CREATE SCHEMA auth;
CREATE SCHEMA private;
CREATE SCHEMA storage;
CREATE TABLE storage.buckets(id text, public boolean);
CREATE TABLE storage.objects(bucket_id text,name text,metadata jsonb);
CREATE TABLE auth.users(id int PRIMARY KEY);
CREATE TABLE auth.identities(user_id int REFERENCES auth.users,provider text,provider_id text);
CREATE TABLE tenants(id int PRIMARY KEY);
CREATE TABLE tenant_members(tenant_id int,user_id int);
CREATE TABLE products(tenant_id int,id int PRIMARY KEY);
CREATE TABLE customers(tenant_id int,id int PRIMARY KEY);
CREATE TABLE orders(tenant_id int,id int PRIMARY KEY,order_no text,status text,customer_id int);
CREATE TABLE credit_contracts(tenant_id int,id int PRIMARY KEY,order_id int,status text);
CREATE TABLE credit_payments(tenant_id int,id int PRIMARY KEY,credit_id int);
CREATE TABLE cash_transactions(tenant_id int,id int PRIMARY KEY,reference_id int,reference_type text,
  reference text,category text,direction text,reversal_of int,amount numeric(16,2));
CREATE TABLE stock_balances(tenant_id int,warehouse_id int,product_id int,reserved numeric);
CREATE TABLE stock_reservations(tenant_id int,warehouse_id int,product_id int,order_id int,quantity numeric,status text);
CREATE TABLE deliveries(tenant_id int,order_id int,status text);
CREATE TABLE sales_invoices(tenant_id int,order_id int,status text);
CREATE TABLE order_accounting_events(tenant_id int,order_id int,event_type text);
INSERT INTO tenants SELECT generate_series(1,10);
INSERT INTO auth.users SELECT generate_series(1,40);
INSERT INTO auth.identities SELECT id,'email',id::text FROM auth.users;
INSERT INTO tenant_members SELECT 1+(id-1)%10,id FROM auth.users;
INSERT INTO customers SELECT 1+(i-1)%10,i FROM generate_series(1,10000) i;
INSERT INTO products SELECT 1+(i-1)%10,i FROM generate_series(1,5000) i;
INSERT INTO orders SELECT 1+(i-1)%10,i,'SF-'||((i-1)/10), 'open',1+(i-1)%10000 FROM generate_series(1,50000) i;
INSERT INTO credit_contracts SELECT tenant_id,id+50000,id,'active' FROM orders WHERE id<=10000;
INSERT INTO cash_transactions SELECT tenant_id,id+offset_id,id,'sales_order',order_no,'sales_payment','in',NULL,10.25
  FROM orders CROSS JOIN (VALUES (100000),(150000)) offsets(offset_id);
INSERT INTO stock_balances SELECT tenant_id,1,id,1 FROM products;
INSERT INTO stock_reservations SELECT tenant_id,1,id,id,1,'active' FROM products;
CREATE INDEX ON orders(tenant_id,customer_id);
CREATE INDEX ON cash_transactions(tenant_id,reference_id);
CREATE INDEX ON credit_contracts(tenant_id,order_id);
-- API roles and privileges as production has them, so the drill proves they survive a restore.
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN CREATE ROLE anon NOLOGIN; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN CREATE ROLE authenticated NOLOGIN; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN CREATE ROLE service_role NOLOGIN; END IF;
END $$;
GRANT USAGE ON SCHEMA public TO anon, authenticated, service_role;
GRANT SELECT ON orders TO authenticated;
GRANT SELECT (id, tenant_id) ON customers TO anon;
CREATE FUNCTION private.drill_secret() RETURNS int LANGUAGE sql AS 'SELECT 1';
REVOKE EXECUTE ON FUNCTION private.drill_secret() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION private.drill_secret() TO service_role;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT ON TABLES TO service_role;
ANALYZE;
