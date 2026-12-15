// @vitest-environment node
import { afterAll, beforeAll, expect, it } from 'vitest';
import { replayMigrations } from './support/migrationReplay.js';

// 20261209130000: reversing (or editing) a payment taken before delivery, after the sale was delivered, debited
// 2300 again although the delivery had moved that money to 1200: 2300 went negative and 1200 did not show the debt.
const FILE = '20261209130000_reversal_after_delivery.sql';
const TENANT = '00000000-0000-4000-8000-0000000002b1';
const ADMIN = '00000000-0000-4000-8000-0000000002b2';
const CASH = '00000000-0000-4000-8000-0000000002b3';
const CUSTOMER = '00000000-0000-4000-8000-0000000002b4';

let db;
let skipped;
const one = async (sql, params) => (await db.query(sql, params)).rows[0];
const seed = (sql) => db.exec(`SET session_replication_role = replica; ${sql}; SET session_replication_role = origin;`);
const check = async (key) => (await one('SELECT private.ledger_reconciliation($1) AS r', [TENANT])).r.find((c) => c.key === key);
const cash = async (orderId, amount, { direction = 'in', reversalOf = null } = {}) =>
  (await one(`INSERT INTO public.cash_transactions (tenant_id, account_id, direction, amount, currency, category,
      reference_id, reversal_of, created_by) VALUES ($1, $2, $3, $4, 'AZN', 'sales_payment', $5, $6, $7) RETURNING id`,
  [TENANT, CASH, direction, amount, orderId, reversalOf, ADMIN])).id;
// Net debit − credit per account of the entries posted for one cash transaction (and its edits).
const net = async (txId) => Object.fromEntries((await db.query(`
  SELECT a.code, sum(l.debit - l.credit)::float8 AS n FROM public.journal_lines l
    JOIN public.journal_entries e ON e.id = l.entry_id JOIN public.chart_of_accounts a ON a.id = l.account_id
   WHERE e.source_id = $1 AND e.posted GROUP BY a.code HAVING sum(l.debit - l.credit) <> 0 ORDER BY a.code`, [txId]))
  .rows.map((r) => [r.code, r.n]));

async function order(no) {
  const id = crypto.randomUUID();
  await seed(`INSERT INTO public.orders (id, tenant_id, order_no, status, total, subtotal, paid_amount, customer_id, created_by)
    VALUES ('${id}', '${TENANT}', '${no}', 'confirmed', 300, 300, 100, '${CUSTOMER}', '${ADMIN}')`);
  return id;
}
// The delivery entry as process_sales_order_status writes it: 1200 for the total, the 100 paid moved from 2300.
async function deliver(id, no) {
  const entry = (await one(`SELECT private.post_ledger_lines($1, current_date, $3, 'Satış', 'sales_order_delivery', $2,
    jsonb_build_array(
      jsonb_build_object('account_id', private.ledger_account($1, '1200'), 'debit', 300, 'credit', 0),
      jsonb_build_object('account_id', private.ledger_account($1, '4000'), 'debit', 0, 'credit', 300),
      jsonb_build_object('account_id', private.ledger_account($1, '2300'), 'debit', 100, 'credit', 0),
      jsonb_build_object('account_id', private.ledger_account($1, '1200'), 'debit', 0, 'credit', 100))) AS id`, [TENANT, id, no])).id;
  await db.query(`INSERT INTO public.order_accounting_events (tenant_id, order_id, event_type, journal_entry_id, amount, cogs, created_by)
    VALUES ($1, $2, 'delivery', $3, 300, 0, $4)`, [TENANT, id, entry, ADMIN]);
}

beforeAll(async () => {
  ({ db, skipped } = await replayMigrations());
  await seed(`
    INSERT INTO auth.users (id, email) VALUES ('${ADMIN}', 'reversal@example.test');
    INSERT INTO public.tenants (id, name, slug, created_by) VALUES ('${TENANT}', 'Ləğv', 'legv', '${ADMIN}');
    INSERT INTO public.tenant_members (tenant_id, user_id, role) VALUES ('${TENANT}', '${ADMIN}', 'admin');
    INSERT INTO public.customers (id, tenant_id, name, created_by) VALUES ('${CUSTOMER}', '${TENANT}', 'Müştəri', '${ADMIN}');
    INSERT INTO public.chart_of_accounts (tenant_id, code, name, type) VALUES ('${TENANT}', '4000', 'Satış gəliri', 'revenue')`);
  await db.query(`SELECT set_config('request.jwt.claim.sub', $1, false)`, [ADMIN]);
  await db.query(`INSERT INTO public.cash_accounts (id, tenant_id, code, name, currency, type, opening_balance, is_active)
    VALUES ($1, $2, 'K', 'Kassa', 'AZN', 'cash', 0, true)`, [CASH, TENANT]);
}, 600000);
afterAll(async () => { await db?.close(); });

it('applies on the replayed repo schema', () => {
  expect(skipped.map((row) => row.file)).not.toContain(FILE);
});

it('still reverses a payment through 2300 before delivery', async () => {
  const id = await order('SF-R1');
  const paid = await cash(id, 100);
  const back = await cash(id, 100, { direction: 'out', reversalOf: paid });
  expect(await net(paid)).toEqual({ 1000: 100, 2300: -100 });
  expect(await net(back)).toEqual({ 1000: -100, 2300: 100 });
});

it('reverses a payment taken before delivery through 1200 after delivery', async () => {
  const id = await order('SF-R2');
  const paid = await cash(id, 100);
  await deliver(id, 'SF-R2');
  const back = await cash(id, 100, { direction: 'out', reversalOf: paid });
  expect(await net(back)).toEqual({ 1000: -100, 1200: 100 });
  // The order now owes the full 300 again and nothing is left in 2300 for it.
  await seed(`UPDATE public.orders SET paid_amount = 0 WHERE id = '${id}'`);
  expect(await check('advances')).toMatchObject({ ok: true });
  expect(await check('receivables')).toMatchObject({ ok: true });
  expect(await check('balance')).toMatchObject({ ok: true });
});

it('posts an edit after delivery to 1200 as well', async () => {
  const id = await order('SF-R3');
  const paid = await cash(id, 100);
  await deliver(id, 'SF-R3');
  await db.query(`UPDATE public.cash_transactions SET amount = 70 WHERE id = $1`, [paid]);
  // 100 received before delivery (2300, moved to 1200 by the delivery), then corrected to 70 after it.
  expect(await net(paid)).toEqual({ 1000: 70, 1200: 30, 2300: -100 });
  expect(await check('advances')).toMatchObject({ ok: true });
  expect(await check('receivables')).toMatchObject({ ok: true });
});

it('keeps the refund in 2300 once the delivery is cancelled', async () => {
  const id = await order('SF-R4');
  const paid = await cash(id, 100);
  await deliver(id, 'SF-R4');
  // The cancellation as process_sales_order_status writes it: the 100 paid goes back to 2300 as refundable.
  const entry = (await one(`SELECT private.post_ledger_lines($1, current_date, 'SF-R4-L', 'Ləğv', 'sales_order_cancellation', $2,
    jsonb_build_array(
      jsonb_build_object('account_id', private.ledger_account($1, '4000'), 'debit', 300, 'credit', 0),
      jsonb_build_object('account_id', private.ledger_account($1, '1200'), 'debit', 0, 'credit', 200),
      jsonb_build_object('account_id', private.ledger_account($1, '2300'), 'debit', 0, 'credit', 100))) AS id`, [TENANT, id])).id;
  await db.query(`INSERT INTO public.order_accounting_events (tenant_id, order_id, event_type, journal_entry_id, amount, cogs, created_by)
    VALUES ($1, $2, 'cancellation', $3, 300, 0, $4)`, [TENANT, id, entry, ADMIN]);
  const back = await cash(id, 100, { direction: 'out', reversalOf: paid });
  expect(await net(back)).toEqual({ 1000: -100, 2300: 100 });
});

it('keeps the new helpers out of client reach', async () => {
  const granted = await one(`SELECT has_function_privilege('authenticated', 'private.receipt_account_now(public.cash_transactions, uuid, timestamptz)', 'EXECUTE') AS a,
    has_function_privilege('authenticated', 'private.cash_receipt_order(public.cash_transactions)', 'EXECUTE') AS b`);
  expect(granted).toEqual({ a: false, b: false });
});
