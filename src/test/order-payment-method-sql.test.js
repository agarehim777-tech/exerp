// @vitest-environment node
import { afterAll, beforeAll, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { replayMigrations } from './support/migrationReplay.js';
import { dbOrderToLegacy } from '../shared/adapters/erpShape.js';

// 20261203160000: a sale remembers how it is paid (every sale without a credit read as "Nağd").
const TENANT = '00000000-0000-4000-8000-0000000000d7';
const ADMIN = '00000000-0000-4000-8000-0000000000d8';
const VIEWER = '00000000-0000-4000-8000-0000000000d9';
const CASH = '00000000-0000-4000-8000-0000000000da';
const BANK = '00000000-0000-4000-8000-0000000000db';
const CUSTOMER = '00000000-0000-4000-8000-0000000000dc';

let db;
let skipped;
const one = async (sql, params) => (await db.query(sql, params)).rows[0];
const seed = (sql) => db.exec(`SET session_replication_role = replica; ${sql}; SET session_replication_role = origin;`);
const methodOf = async (id) => { await db.exec('RESET ROLE'); return (await one('SELECT payment_method FROM public.orders WHERE id = $1', [id])).payment_method; };
async function order(status = 'confirmed') {
  const id = crypto.randomUUID();
  await seed(`INSERT INTO public.orders (id, tenant_id, order_no, status, total, customer_id, created_by)
    VALUES ('${id}', '${TENANT}', 'SF-${id.slice(0, 6)}', '${status}', 100, '${CUSTOMER}', '${ADMIN}')`);
  return id;
}
const pay = (orderId, account) => db.query(`INSERT INTO public.cash_transactions (tenant_id, account_id, direction, amount, currency, category,
  reference_type, reference_id, created_by) VALUES ($1, $2, 'in', 40, 'AZN', 'sales_payment', 'sales_order', $3, $4)`, [TENANT, account, orderId, ADMIN]);

beforeAll(async () => {
  ({ db, skipped } = await replayMigrations());
  await seed(`
    INSERT INTO auth.users (id, email) VALUES ('${ADMIN}', 'pm-admin@example.test'), ('${VIEWER}', 'pm-viewer@example.test');
    INSERT INTO public.tenants (id, name, slug, created_by) VALUES ('${TENANT}', 'Ödəniş', 'odenis', '${ADMIN}');
    INSERT INTO public.tenant_members (tenant_id, user_id, role) VALUES ('${TENANT}', '${ADMIN}', 'admin'), ('${TENANT}', '${VIEWER}', 'viewer');
    INSERT INTO public.customers (id, tenant_id, name, created_by) VALUES ('${CUSTOMER}', '${TENANT}', 'Müştəri', '${ADMIN}');
    INSERT INTO public.cash_accounts (id, tenant_id, code, name, currency, type, opening_balance, is_active)
      VALUES ('${CASH}', '${TENANT}', 'K', 'Kassa', 'AZN', 'cash', 0, true), ('${BANK}', '${TENANT}', 'B', 'Bank', 'AZN', 'bank', 0, true)`);
  await db.query(`SELECT set_config('request.jwt.claim.sub', $1, false)`, [ADMIN]);
}, 600000);
afterAll(async () => { await db?.close(); });

it('applies on the replayed repo schema', () => {
  expect(skipped).toEqual([]);
});

it('takes the method from the first payment when the sale has none', async () => {
  const byBank = await order();
  await pay(byBank, BANK);
  await pay(byBank, CASH);
  expect(await methodOf(byBank)).toBe('transfer');
  const byCash = await order();
  await pay(byCash, CASH);
  expect(await methodOf(byCash)).toBe('cash');
});

it('marks a sale with a credit contract as a credit sale', async () => {
  const sale = await order();
  await db.query(`INSERT INTO public.credit_contracts (tenant_id, customer_id, order_id, contract_no, principal, initial_payment, term_months, status, created_by)
    VALUES ($1, $2, $3, 'KR-PM', 100, 0, 3, 'draft', $4)`, [TENANT, CUSTOMER, sale, ADMIN]);
  expect(await methodOf(sale)).toBe('credit');
});

it('stores the form choice, keeps a credit sale a credit sale, and needs sales edit', async () => {
  const sale = await order();
  await db.query('SELECT public.set_sales_order_payment_method($1, $2, $3)', [TENANT, sale, 'card']);
  expect(await methodOf(sale)).toBe('card');
  await pay(sale, CASH);
  expect(await methodOf(sale)).toBe('card');
  const credit = await order();
  await seed(`UPDATE public.orders SET payment_method = 'credit' WHERE id = '${credit}'`);
  await expect(db.query('SELECT public.set_sales_order_payment_method($1, $2, $3)', [TENANT, credit, 'cash'])).rejects.toThrow('credit_sale_payment_method_fixed');
  await expect(db.query('SELECT public.set_sales_order_payment_method($1, $2, $3)', [TENANT, sale, 'barter'])).rejects.toThrow('invalid_payment_method');
  await db.query(`SELECT set_config('request.jwt.claim.sub', $1, false)`, [VIEWER]);
  await db.exec('SET ROLE authenticated');
  await expect(db.query('SELECT public.set_sales_order_payment_method($1, $2, $3)', [TENANT, sale, 'cash'])).rejects.toThrow('permission_denied');
  await db.exec('RESET ROLE');
  await db.query(`SELECT set_config('request.jwt.claim.sub', $1, false)`, [ADMIN]);
});

it('fills existing sales, cancelled ones included', async () => {
  const cancelled = await order('cancelled');
  const paid = await order();
  await seed(`INSERT INTO public.cash_transactions (tenant_id, account_id, direction, amount, currency, category, reference_type, reference_id, created_by)
      VALUES ('${TENANT}', '${BANK}', 'in', 10, 'AZN', 'sales_payment', 'sales_order', '${cancelled}', '${ADMIN}'),
             ('${TENANT}', '${CASH}', 'in', 10, 'AZN', 'sales_payment', 'sales_order', '${paid}', '${ADMIN}')`);
  const sql = readFileSync('supabase/migrations/20261203160000_order_payment_method.sql', 'utf8');
  await db.exec(sql.slice(sql.indexOf("UPDATE public.orders o SET payment_method = 'credit'"), sql.indexOf('CREATE OR REPLACE FUNCTION private.mark_credit_sale')));
  expect(await methodOf(cancelled)).toBe('transfer');
  expect(await methodOf(paid)).toBe('cash');
});

it('shows the stored method instead of always "Nağd"', () => {
  expect(dbOrderToLegacy({ id: 'o', status: 'confirmed', total: 1, payment_method: 'card' }).paymentMethod).toBe('Kart');
  expect(dbOrderToLegacy({ id: 'o', status: 'confirmed', total: 1, payment_method: 'transfer' }).paymentMethod).toBe('Köçürmə');
  expect(dbOrderToLegacy({ id: 'o', status: 'confirmed', total: 1 }).paymentMethod).toBe('Nağd');
  const form = readFileSync('src/modules/sales/components/SalesOrderModal.jsx', 'utf8');
  expect(form).toContain('<option>Kart</option>');
  expect(form).toContain('<option>Köçürmə</option>');
  expect(readFileSync('src/shared/hooks/useOrders.js', 'utf8')).toContain("supabase.rpc('set_sales_order_payment_method'");
});
