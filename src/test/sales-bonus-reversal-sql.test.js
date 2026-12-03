// @vitest-environment node
import { afterAll, beforeAll, expect, it } from 'vitest';
import { replayMigrations } from './support/migrationReplay.js';

// A seller bonus follows its payment: reversing the payment (reverse_cash_transaction) reverses the bonus
// (20261203100000), cancelling the sale reverses all of its bonuses, and a bonus already paid out stays.
const TENANT = '00000000-0000-4000-8000-0000000000d1';
const ADMIN = '00000000-0000-4000-8000-0000000000d2';
const ACCOUNT = '00000000-0000-4000-8000-0000000000d3';
const CUSTOMER = '00000000-0000-4000-8000-0000000000d4';

let db;
let skipped;
const one = async (sql, params) => (await db.query(sql, params)).rows[0];
const seed = (sql) => db.exec(`SET session_replication_role = replica; ${sql}; SET session_replication_role = origin;`);

async function saleWithPayment(orderNo, amount) {
  const order = crypto.randomUUID();
  await seed(`
    INSERT INTO public.orders (id, tenant_id, order_no, status, total, customer_id, created_by)
      VALUES ('${order}', '${TENANT}', '${orderNo}', 'confirmed', ${amount}, '${CUSTOMER}', '${ADMIN}');
    INSERT INTO public.order_bonus_assignments (tenant_id, order_id, seller_name, rate, position, effective_from)
      VALUES ('${TENANT}', '${order}', 'Əliyeva Gülüstan', 2, 1, '2026-01-01')`);
  const payment = await one(`INSERT INTO public.cash_transactions (tenant_id, account_id, direction, amount, currency, category,
      reference, customer_id, occurred_at, created_by)
    VALUES ($1, $2, 'in', $3, 'AZN', 'sales_payment', $4, $5, '2026-12-01', $6) RETURNING id`,
  [TENANT, ACCOUNT, amount, orderNo, CUSTOMER, ADMIN]);
  return { order, payment: payment.id };
}
const bonusOf = (payment) => one('SELECT status, bonus_amount::float8 AS amount, reversed_at IS NOT NULL AS dated FROM public.sales_bonus_entries WHERE cash_transaction_id = $1', [payment]);

beforeAll(async () => {
  ({ db, skipped } = await replayMigrations());
  await seed(`
    INSERT INTO auth.users (id, email) VALUES ('${ADMIN}', 'bonus@example.test');
    INSERT INTO public.tenants (id, name, slug, created_by) VALUES ('${TENANT}', 'Bonus', 'bonus', '${ADMIN}');
    INSERT INTO public.tenant_members (tenant_id, user_id, role) VALUES ('${TENANT}', '${ADMIN}', 'admin');
    INSERT INTO public.customers (id, tenant_id, name, created_by) VALUES ('${CUSTOMER}', '${TENANT}', 'Müştəri', '${ADMIN}');
    INSERT INTO public.cash_accounts (id, tenant_id, code, name, currency, opening_balance, is_active)
      VALUES ('${ACCOUNT}', '${TENANT}', 'K1', 'Kassa', 'AZN', 1000, true)`);
  await db.query(`SELECT set_config('request.jwt.claim.sub', $1, false)`, [ADMIN]);
}, 600000);
afterAll(async () => { await db?.close(); });

it('applies on the replayed repo schema', () => {
  expect(skipped).toEqual([]);
});

it('reverses the bonus of a payment when the payment is reversed', async () => {
  const { payment } = await saleWithPayment('SF-B1', 500);
  expect(await bonusOf(payment)).toEqual({ status: 'accrued', amount: 10, dated: false });
  await db.query('SELECT public.reverse_cash_transaction($1, $2, $3)', [TENANT, payment, 'Səhv ödəniş']);
  expect(await bonusOf(payment)).toEqual({ status: 'reversed', amount: 10, dated: true });
});

it('keeps a bonus already paid out to the seller', async () => {
  const { payment } = await saleWithPayment('SF-B2', 300);
  await seed(`UPDATE public.sales_bonus_entries SET status = 'paid' WHERE cash_transaction_id = '${payment}'`);
  await db.query('SELECT public.reverse_cash_transaction($1, $2, $3)', [TENANT, payment, 'Səhv ödəniş']);
  expect((await bonusOf(payment)).status).toBe('paid');
});

it('leaves bonuses of untouched payments accrued', async () => {
  const { payment } = await saleWithPayment('SF-B3', 200);
  await saleWithPayment('SF-B4', 100).then(({ payment: other }) =>
    db.query('SELECT public.reverse_cash_transaction($1, $2, $3)', [TENANT, other, 'Səhv ödəniş']));
  expect((await bonusOf(payment)).status).toBe('accrued');
});
