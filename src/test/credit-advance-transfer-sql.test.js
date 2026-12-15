// @vitest-environment node
import { afterAll, beforeAll, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { replayMigrations } from './support/migrationReplay.js';

// 20261209100000: credit instalments paid before delivery were credited to 2300 and never left it, because the
// delivery posting moves only orders.paid_amount (which instalments do not change) from 2300 to 1200. The order
// keeps nothing in 2300 once delivered, a cancelled delivery puts it back, history is moved once, and the daily
// check reports any advance left on a delivered order.
const TENANT = '00000000-0000-4000-8000-0000000000c1';
const ADMIN = '00000000-0000-4000-8000-0000000000c2';
const CASH = '00000000-0000-4000-8000-0000000000c3';
const CUSTOMER = '00000000-0000-4000-8000-0000000000c4';

let db;
let skipped;
const one = async (sql, params) => (await db.query(sql, params)).rows[0];
const seed = (sql) => db.exec(`SET session_replication_role = replica; ${sql}; SET session_replication_role = origin;`);

const linesFor = async (orderId, sourceType) => (await db.query(`
  SELECT a.code, l.debit::float8 AS d, l.credit::float8 AS c, e.entry_date::text AS day FROM public.journal_lines l
    JOIN public.journal_entries e ON e.id = l.entry_id JOIN public.chart_of_accounts a ON a.id = l.account_id
   WHERE e.source_id = $1 AND e.source_type = $2 AND e.posted ORDER BY a.code`, [orderId, sourceType]))
  .rows.map((r) => `${r.code}:${r.d}/${r.c}`);
const accountBalance = async (code) => Number((await one(`SELECT coalesce(sum(l.debit - l.credit), 0)::float8 AS b
  FROM public.journal_lines l JOIN public.journal_entries e ON e.id = l.entry_id
  JOIN public.chart_of_accounts a ON a.id = l.account_id WHERE e.tenant_id = $1 AND e.posted AND a.code = $2`, [TENANT, code])).b);
const advancesCheck = async () => (await one('SELECT private.ledger_reconciliation($1) AS r', [TENANT])).r
  .find((check) => check.key === 'advances');

async function cash(category, referenceId, amount, reference = null) {
  return (await one(`INSERT INTO public.cash_transactions (tenant_id, account_id, direction, amount, currency, category,
      reference_id, reference, created_by) VALUES ($1, $2, 'in', $3, 'AZN', $4, $5, $6, $7) RETURNING id`,
  [TENANT, CASH, amount, category, referenceId, reference, ADMIN])).id;
}

// An order of 300 on credit: 50 down payment (a sales payment, so orders.paid_amount = 50) and an instalment of
// 100 (principal) + 5 (penalty), both before delivery.
async function creditOrder(orderNo) {
  const order = crypto.randomUUID();
  const credit = crypto.randomUUID();
  const payment = crypto.randomUUID();
  await seed(`
    INSERT INTO public.orders (id, tenant_id, order_no, status, total, subtotal, paid_amount, customer_id, created_by)
      VALUES ('${order}', '${TENANT}', '${orderNo}', 'confirmed', 300, 300, 50, '${CUSTOMER}', '${ADMIN}');
    INSERT INTO public.credit_contracts (id, tenant_id, customer_id, order_id, contract_no, principal, initial_payment, term_months, start_date, status, created_by)
      VALUES ('${credit}', '${TENANT}', '${CUSTOMER}', '${order}', 'KR-${orderNo}', 250, 50, 3, current_date - 30, 'active', '${ADMIN}');
    INSERT INTO public.credit_payments (id, tenant_id, credit_id, receipt_no, amount, principal_amount, penalty_amount, unallocated_amount, paid_at, created_by)
      VALUES ('${payment}', '${TENANT}', '${credit}', 'QB-${orderNo}', 105, 100, 5, 0, now(), '${ADMIN}')`);
  await cash('sales_payment', order, 50, orderNo);
  await cash('credit_payment', payment, 105);
  return order;
}

// The delivery entry exactly as process_sales_order_status writes it (2300 closed only for orders.paid_amount).
async function postDelivery(order, orderNo, entryDate, { triggers = true } = {}) {
  const entry = (await one(`SELECT private.post_ledger_lines($1, $2::date, $3, 'Satış və maya uçotu', 'sales_order_delivery', $4,
    jsonb_build_array(
      jsonb_build_object('account_id', private.ledger_account($1, '1200'), 'debit', 300, 'credit', 0),
      jsonb_build_object('account_id', private.ledger_account($1, '4000'), 'debit', 0, 'credit', 300),
      jsonb_build_object('account_id', private.ledger_account($1, '2300'), 'debit', 50, 'credit', 0),
      jsonb_build_object('account_id', private.ledger_account($1, '1200'), 'debit', 0, 'credit', 50))) AS id`,
  [TENANT, entryDate, orderNo, order])).id;
  const event = `INSERT INTO public.order_accounting_events (tenant_id, order_id, event_type, journal_entry_id, amount, cogs, created_by)
    VALUES ('${TENANT}', '${order}', 'delivery', '${entry}', 300, 0, '${ADMIN}')`;
  if (triggers) await db.exec(event); else await seed(event);
}

beforeAll(async () => {
  ({ db, skipped } = await replayMigrations());
  await seed(`
    INSERT INTO auth.users (id, email) VALUES ('${ADMIN}', 'advance@example.test');
    INSERT INTO public.tenants (id, name, slug, created_by) VALUES ('${TENANT}', 'Avans', 'avans', '${ADMIN}');
    INSERT INTO public.tenant_members (tenant_id, user_id, role) VALUES ('${TENANT}', '${ADMIN}', 'admin');
    INSERT INTO public.customers (id, tenant_id, name, created_by) VALUES ('${CUSTOMER}', '${TENANT}', 'Müştəri', '${ADMIN}');
    INSERT INTO public.chart_of_accounts (tenant_id, code, name, type) VALUES ('${TENANT}', '4000', 'Satış gəliri', 'revenue')`);
  await db.query(`SELECT set_config('request.jwt.claim.sub', $1, false)`, [ADMIN]);
  await db.query(`INSERT INTO public.cash_accounts (id, tenant_id, code, name, currency, type, opening_balance, is_active)
    VALUES ($1, $2, 'K', 'Kassa', 'AZN', 'cash', 0, true)`, [CASH, TENANT]);
}, 600000);
afterAll(async () => { await db?.close(); });

it('applies on the replayed repo schema', () => {
  expect(skipped).toEqual([]);
});

it('moves an instalment paid before delivery from 2300 to 1200 when the order is delivered', async () => {
  const order = await creditOrder('SF-AV1');
  expect(await accountBalance('2300')).toBe(-150);
  await postDelivery(order, 'SF-AV1', new Date().toISOString().slice(0, 10));
  expect(await linesFor(order, 'credit_advance_transfer')).toEqual(['1200:0/100', '2300:100/0']);
  expect(await accountBalance('2300')).toBe(0);
  // 300 sold − 50 down payment − 100 principal paid = 150 still owed.
  expect(await accountBalance('1200')).toBe(150);
  expect(await advancesCheck()).toMatchObject({ register: 0, ledger: 0, ok: true });
});

it('puts the transferred amount back in 2300 when the delivery is cancelled', async () => {
  const order = (await one(`SELECT id FROM public.orders WHERE order_no = 'SF-AV1'`)).id;
  const delivery = (await one(`SELECT journal_entry_id AS id FROM public.order_accounting_events WHERE order_id = $1 AND event_type = 'delivery'`, [order])).id;
  const entry = (await one(`SELECT private.post_ledger_lines($1, current_date, 'SF-AV1-L', 'Satışın ləğvi', 'sales_order_cancellation', $2,
    (SELECT jsonb_agg(jsonb_build_object('account_id', account_id, 'debit', credit, 'credit', debit)) FROM public.journal_lines WHERE entry_id = $3)) AS id`,
  [TENANT, order, delivery])).id;
  await db.query(`INSERT INTO public.order_accounting_events (tenant_id, order_id, event_type, journal_entry_id, amount, cogs, created_by)
    VALUES ($1, $2, 'cancellation', $3, 300, 0, $4)`, [TENANT, order, entry, ADMIN]);
  expect(await linesFor(order, 'credit_advance_transfer_reversal')).toEqual(['1200:100/0', '2300:0/100']);
  // Everything the customer paid (50 + 100) is refundable again; the sale left 1200 entirely.
  expect(await accountBalance('2300')).toBe(-150);
  expect(await accountBalance('1200')).toBe(0);
  expect(await advancesCheck()).toMatchObject({ ledger: 0, ok: true });
});

it('reports an advance left on a delivered order and moves history once, outside locked periods', async () => {
  const open = await creditOrder('SF-AV2');
  const locked = await creditOrder('SF-AV3');
  await postDelivery(open, 'SF-AV2', '2026-11-20', { triggers: false });
  await postDelivery(locked, 'SF-AV3', '2026-06-15', { triggers: false });
  // June was closed after that delivery was posted.
  await seed(`INSERT INTO public.accounting_period_locks (tenant_id, period_start, period_end, status, locked_by)
    VALUES ('${TENANT}', '2026-06-01', '2026-06-30', 'locked', '${ADMIN}')`);
  expect(await advancesCheck()).toMatchObject({ register: 0, ledger: 200, difference: -200, ok: false });

  const sql = readFileSync('supabase/migrations/20261209100000_credit_advances_to_receivables.sql', 'utf8');
  const backfill = sql.slice(sql.lastIndexOf('DO $$'));
  await db.exec(backfill);
  await db.exec(backfill);
  const days = async (order) => (await db.query(`SELECT entry_date::text AS d FROM public.journal_entries
    WHERE source_id = $1 AND source_type = 'credit_advance_transfer'`, [order])).rows.map((r) => r.d);
  expect(await days(open)).toEqual(['2026-11-20']);
  const [lockedDay] = await days(locked);
  expect(lockedDay).not.toMatch(/^2026-06/);
  expect(await advancesCheck()).toMatchObject({ ledger: 0, ok: true });
  const totals = await one(`SELECT sum(l.debit)::float8 d, sum(l.credit)::float8 c FROM public.journal_lines l
    JOIN public.journal_entries e ON e.id = l.entry_id WHERE e.tenant_id = $1 AND e.posted`, [TENANT]);
  expect(totals.d).toBeCloseTo(totals.c, 2);
});

it('keeps the new helpers out of client reach', async () => {
  const granted = await one(`SELECT has_function_privilege('authenticated', 'private.transfer_order_advance(uuid, uuid, date)', 'EXECUTE') AS t,
    has_function_privilege('authenticated', 'private.order_advance_balance(uuid, uuid)', 'EXECUTE') AS b`);
  expect(granted).toEqual({ t: false, b: false });
});
