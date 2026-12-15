// @vitest-environment node
import { afterAll, beforeAll, expect, it } from 'vitest';
import { replayMigrations } from './support/migrationReplay.js';

// 20261205100000: sale and contract numbers come from the database; Satış paneli counts like its revenue and keeps
// currencies apart.
const TENANT = '00000000-0000-4000-8000-0000000000a1';
const OTHER = '00000000-0000-4000-8000-0000000000a2';
const ADMIN = '00000000-0000-4000-8000-0000000000a3';
const STRANGER = '00000000-0000-4000-8000-0000000000a4';
const CUSTOMER = '00000000-0000-4000-8000-0000000000a5';

let db;
let skipped;
const one = async (sql, params) => (await db.query(sql, params)).rows[0];
const seed = (sql) => db.exec(`SET session_replication_role = replica; ${sql}; SET session_replication_role = origin;`);
const as = async (user, fn) => {
  await db.query(`SELECT set_config('request.jwt.claim.sub', $1, false)`, [user]);
  await db.exec('SET ROLE authenticated');
  try { return await fn(); } finally { await db.exec('RESET ROLE'); }
};
const order = (no, total, status, currency = 'AZN', tenant = TENANT) => `INSERT INTO public.orders (id, tenant_id, order_no, status, total, currency, customer_id, order_date, created_by)
  VALUES (gen_random_uuid(), '${tenant}', '${no}', '${status}', ${total}, '${currency}', ${tenant === TENANT ? `'${CUSTOMER}'` : 'NULL'}, current_date, '${ADMIN}')`;

beforeAll(async () => {
  ({ db, skipped } = await replayMigrations());
  await seed(`INSERT INTO auth.users (id, email) VALUES ('${ADMIN}', 'numbers@example.test'), ('${STRANGER}', 'stranger@example.test');
    INSERT INTO public.tenants (id, name, slug, created_by) VALUES ('${TENANT}', 'Satış', 'satis-n', '${ADMIN}'), ('${OTHER}', 'Başqa', 'basqa-n', '${STRANGER}');
    INSERT INTO public.tenant_members (tenant_id, user_id, role) VALUES ('${TENANT}', '${ADMIN}', 'admin'), ('${OTHER}', '${STRANGER}', 'admin');
    INSERT INTO public.customers (id, tenant_id, name, created_by) VALUES ('${CUSTOMER}', '${TENANT}', 'Müştəri', '${ADMIN}');
    ${order('SF-1009', 100, 'confirmed')}; ${order('SF-1012', 300, 'cancelled')}; ${order('SF-998', 50, 'delivered')}; ${order('X-5000', 10, 'confirmed')};
    ${order('SF-1013', 200, 'confirmed', 'USD')}; ${order('SF-9999', 1, 'confirmed', 'AZN', OTHER)};
    INSERT INTO public.credit_contracts (id, tenant_id, contract_no, principal, term_months, status, created_by)
      VALUES (gen_random_uuid(), '${TENANT}', 'İN-1007', 800, 12, 'active', '${ADMIN}'), (gen_random_uuid(), '${TENANT}', 'IN-5000', 1, 12, 'active', '${ADMIN}')`);
}, 600000);
afterAll(async () => { await db?.close(); });

it('applies on the replayed repo schema', () => {
  expect(skipped).toEqual([]);
});

it('gives the next sale and contract numbers from every sale of the company', async () => {
  const numbers = await as(ADMIN, async () => (await one('SELECT public.next_sales_numbers($1) AS n', [TENANT])).n);
  expect(numbers).toEqual({ order_no: 'SF-1014', contract_no: 'İN-1008' });
  const fresh = await as(STRANGER, async () => (await one('SELECT public.next_sales_numbers($1) AS n', [OTHER])).n);
  expect(fresh).toEqual({ order_no: 'SF-10000', contract_no: 'İN-1001' });
  await expect(as(STRANGER, () => db.query('SELECT public.next_sales_numbers($1)', [TENANT]))).rejects.toThrow(/permission_denied/);
});

it('counts sales like the revenue and keeps currencies apart', async () => {
  const data = await as(ADMIN, async () => (await one(`SELECT public.sales_dashboard($1, current_date - 30, current_date) AS d`, [TENANT])).d);
  expect(Number(data.revenue)).toBe(160);
  expect(Number(data.avg_ticket)).toBeCloseTo(160 / 3, 2);
  expect(data.orders_count).toBe(4);
  expect(data.cancelled_count).toBe(1);
  expect(data.revenue_by_currency.map((row) => [row.currency, Number(row.amount), row.count])).toEqual([['AZN', 160, 3], ['USD', 200, 1]]);
  expect(data.daily.reduce((sum, row) => sum + Number(row.amount), 0)).toBe(160);
});
