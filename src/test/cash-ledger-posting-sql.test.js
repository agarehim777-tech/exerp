// @vitest-environment node
import { afterAll, beforeAll, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { replayMigrations } from './support/migrationReplay.js';

// 20261203140000: cash operations post to the general ledger (they never did, so the P&L missed every expense
// paid from Kassa and balance-sheet cash never matched the Kassa page). Each case checks the accounts used,
// that every entry balances, that writers which post on their own are not posted twice, and the backfill.
const TENANT = '00000000-0000-4000-8000-0000000000b1';
const ADMIN = '00000000-0000-4000-8000-0000000000b2';
const CASH = '00000000-0000-4000-8000-0000000000b3';
const BANK = '00000000-0000-4000-8000-0000000000b4';
const CUSTOMER = '00000000-0000-4000-8000-0000000000b5';

let db;
let skipped;
const one = async (sql, params) => (await db.query(sql, params)).rows[0];
const seed = (sql) => db.exec(`SET session_replication_role = replica; ${sql}; SET session_replication_role = origin;`);

// Lines of the entries posted for one source, as "code:debit/credit" sorted for stable comparison.
const linesFor = async (sourceId, sourceTypes = ['cash_transaction']) => (await db.query(`
  SELECT a.code, l.debit::float8 AS d, l.credit::float8 AS c FROM public.journal_lines l
    JOIN public.journal_entries e ON e.id = l.entry_id JOIN public.chart_of_accounts a ON a.id = l.account_id
   WHERE e.source_id = $1 AND e.source_type = ANY($2) AND e.posted ORDER BY a.code, l.debit, l.credit`, [sourceId, sourceTypes]))
  .rows.map((r) => `${r.code}:${r.d}/${r.c}`);

async function cash(values) {
  const v = { account: CASH, direction: 'in', amount: 100, category: 'other', ...values };
  return (await one(`INSERT INTO public.cash_transactions (tenant_id, account_id, direction, amount, currency, category,
      reference_type, reference_id, reference, reversal_of, occurred_at, created_by)
    VALUES ($1, $2, $3, $4, 'AZN', $5, $6, $7, $8, $9, coalesce($10::timestamptz, now()), $11) RETURNING id`,
  [TENANT, v.account, v.direction, v.amount, v.category, v.referenceType || null, v.referenceId || null, v.reference || null,
    v.reversalOf || null, v.occurredAt || null, ADMIN])).id;
}

beforeAll(async () => {
  ({ db, skipped } = await replayMigrations());
  await seed(`
    INSERT INTO auth.users (id, email) VALUES ('${ADMIN}', 'gl@example.test');
    INSERT INTO public.tenants (id, name, slug, created_by) VALUES ('${TENANT}', 'Jurnal', 'jurnal', '${ADMIN}');
    INSERT INTO public.tenant_members (tenant_id, user_id, role) VALUES ('${TENANT}', '${ADMIN}', 'admin');
    INSERT INTO public.customers (id, tenant_id, name, created_by) VALUES ('${CUSTOMER}', '${TENANT}', 'Müştəri', '${ADMIN}')`);
  await db.query(`SELECT set_config('request.jwt.claim.sub', $1, false)`, [ADMIN]);
  await db.query(`INSERT INTO public.cash_accounts (id, tenant_id, code, name, currency, type, opening_balance, is_active)
    VALUES ($1, $3, 'K1', 'Kassa', 'AZN', 'cash', 500, true), ($2, $3, 'B1', 'Bank', 'AZN', 'bank', 1000, true)`, [CASH, BANK, TENANT]);
}, 600000);
afterAll(async () => { await db?.close(); });

it('applies on the replayed repo schema', () => {
  expect(skipped).toEqual([]);
});

it('posts a cash account opening balance against capital', async () => {
  expect(await linesFor(CASH, ['cash_opening_balance'])).toEqual(['1000:500/0', '3000:0/500']);
  await db.query('UPDATE public.cash_accounts SET opening_balance = 450 WHERE id = $1', [CASH]);
  const all = (await db.query(`SELECT a.code, sum(l.debit - l.credit)::float8 AS net FROM public.journal_lines l
    JOIN public.journal_entries e ON e.id = l.entry_id JOIN public.chart_of_accounts a ON a.id = l.account_id
    WHERE e.source_id = $1 GROUP BY a.code ORDER BY a.code`, [CASH])).rows;
  expect(all).toEqual([{ code: '1000', net: 450 }, { code: '3000', net: -450 }]);
});

it('posts a cash expense to the expense account by category', async () => {
  const general = await db.query('SELECT public.create_cash_expense_atomic($1, $2, $3::jsonb) AS r', [TENANT, 'gl-exp-1',
    JSON.stringify({ account_id: CASH, amount: 40, expense_date: '2026-12-01', category: 'digər', description: 'Su' })]);
  expect(await linesFor(general.rows[0].r.transaction_id)).toEqual(['1000:0/40', '6000:40/0']);
  const salary = await db.query('SELECT public.create_cash_expense_atomic($1, $2, $3::jsonb) AS r', [TENANT, 'gl-exp-2',
    JSON.stringify({ account_id: BANK, amount: 300, expense_date: '2026-12-01', category: 'əmək haqqı', description: 'Maaş' })]);
  expect(await linesFor(salary.rows[0].r.transaction_id)).toEqual(['1010:0/300', '6100:300/0']);
});

it('credits customer advances before delivery and receivables after it', async () => {
  const order = crypto.randomUUID();
  await seed(`INSERT INTO public.orders (id, tenant_id, order_no, status, total, customer_id, created_by)
    VALUES ('${order}', '${TENANT}', 'SF-GL1', 'confirmed', 300, '${CUSTOMER}', '${ADMIN}')`);
  const before = await cash({ category: 'sales_payment', referenceType: 'sales_order', referenceId: order, amount: 100 });
  expect(await linesFor(before)).toEqual(['1000:100/0', '2300:0/100']);
  await seed(`INSERT INTO public.order_accounting_events (tenant_id, order_id, event_type, journal_entry_id, amount, created_by, created_at)
    VALUES ('${TENANT}', '${order}', 'delivery', gen_random_uuid(), 300, '${ADMIN}', now() - interval '1 second')`);
  const after = await cash({ category: 'sales_payment', referenceType: 'sales_order', referenceId: order, amount: 200 });
  expect(await linesFor(after)).toEqual(['1000:200/0', '1200:0/200']);
});

it('splits a credit instalment payment into principal and penalty', async () => {
  const credit = crypto.randomUUID();
  const payment = crypto.randomUUID();
  await seed(`
    INSERT INTO public.credit_contracts (id, tenant_id, customer_id, contract_no, principal, initial_payment, term_months, start_date, status, created_by)
      VALUES ('${credit}', '${TENANT}', '${CUSTOMER}', 'KR-GL', 600, 0, 3, current_date - 60, 'active', '${ADMIN}');
    INSERT INTO public.credit_payments (id, tenant_id, credit_id, receipt_no, amount, principal_amount, penalty_amount, unallocated_amount, paid_at, created_by)
      VALUES ('${payment}', '${TENANT}', '${credit}', 'QB-1', 105, 100, 5, 0, now(), '${ADMIN}')`);
  const tx = await cash({ category: 'credit_payment', referenceType: 'credit_payment', referenceId: payment, amount: 105 });
  expect(await linesFor(tx)).toEqual(['1000:105/0', '1200:0/100', '4100:0/5']);
});

it('mirrors a reversal and nets a transfer pair to the two cash accounts', async () => {
  const income = await cash({ amount: 70, category: 'xidmət' });
  expect(await linesFor(income)).toEqual(['1000:70/0', '4900:0/70']);
  const { id } = await one('SELECT public.reverse_cash_transaction($1, $2, $3) AS id', [TENANT, income, 'Səhv daxil edilib']);
  expect(await linesFor(id)).toEqual(['1000:0/70', '4900:70/0']);
  const out = await cash({ account: CASH, direction: 'out', amount: 50, category: 'internal_transfer' });
  const into = await cash({ account: BANK, direction: 'in', amount: 50, category: 'internal_transfer' });
  expect([...await linesFor(out), ...await linesFor(into)].sort()).toEqual(['1000:0/50', '1010:50/0', '1090:0/50', '1090:50/0']);
});

it('posts the difference when an operation is edited', async () => {
  const tx = await cash({ direction: 'out', amount: 30, category: 'nəqliyyat' });
  await db.query('UPDATE public.cash_transactions SET amount = 45 WHERE id = $1', [tx]);
  const net = (await db.query(`SELECT a.code, sum(l.debit - l.credit)::float8 AS net FROM public.journal_lines l
    JOIN public.journal_entries e ON e.id = l.entry_id JOIN public.chart_of_accounts a ON a.id = l.account_id
    WHERE e.source_id = $1 GROUP BY a.code ORDER BY a.code`, [tx])).rows;
  expect(net).toEqual([{ code: '1000', net: -45 }, { code: '6900', net: 45 }]);
});

it('leaves operations whose writer already posts to that writer', async () => {
  // Invoice payments are guarded against direct inserts; seed them and ask the line builder what it would post.
  const tx = crypto.randomUUID();
  const reversal = crypto.randomUUID();
  const refund = crypto.randomUUID();
  await seed(`INSERT INTO public.cash_transactions (id, tenant_id, account_id, direction, amount, currency, category, reversal_of, created_by)
    VALUES ('${tx}', '${TENANT}', '${CASH}', 'in', 80, 'AZN', 'invoice_payment', NULL, '${ADMIN}'),
           ('${reversal}', '${TENANT}', '${CASH}', 'out', 80, 'AZN', 'transaction_reversal', '${tx}', '${ADMIN}'),
           ('${refund}', '${TENANT}', '${CASH}', 'out', 80, 'AZN', 'sales_refund', NULL, '${ADMIN}')`);
  const counts = (await db.query(`SELECT t.id, (SELECT count(*)::int FROM private.cash_gl_lines(t)) n FROM public.cash_transactions t
    WHERE t.id = ANY($1) ORDER BY t.id`, [[tx, reversal, refund]])).rows.map((r) => r.n);
  expect(counts).toEqual([0, 0, 0]);
});

it('brings an opening-balance credit into receivables but not a restructured one', async () => {
  const opening = crypto.randomUUID();
  const restructured = crypto.randomUUID();
  await seed(`INSERT INTO public.credit_contracts (id, tenant_id, customer_id, contract_no, principal, initial_payment, term_months, start_date, status, collection_stage, created_by)
    VALUES ('${opening}', '${TENANT}', '${CUSTOMER}', 'A-1', 300, 0, 2, current_date, 'active', 'current', '${ADMIN}'),
           ('${restructured}', '${TENANT}', '${CUSTOMER}', 'A-1-R', 100, 0, 1, current_date, 'active', 'restructured', '${ADMIN}')`);
  const inst = (credit, no, due, paid = 0) => db.query(`INSERT INTO public.credit_installments (tenant_id, credit_id, installment_no, due_date, principal_due, principal_paid, status)
    VALUES ($1, $2, $3, current_date + 30, $4, $5, 'pending') RETURNING id`, [TENANT, credit, no, due, paid]).then((r) => r.rows[0].id);
  const first = await inst(opening, 1, 150, 50);
  await inst(opening, 2, 150);
  const moved = await inst(restructured, 1, 100);
  expect(await linesFor(first, ['opening_credit_installment'])).toEqual(['1200:100/0', '3000:0/100']);
  expect(await linesFor(moved, ['opening_credit_installment'])).toEqual([]);
});

it('posts manual stock write-offs at cost', async () => {
  const warehouse = crypto.randomUUID();
  const product = crypto.randomUUID();
  await seed(`INSERT INTO public.warehouses (id, tenant_id, code, name, is_active, created_by) VALUES ('${warehouse}', '${TENANT}', 'W', 'Anbar', true, '${ADMIN}');
    INSERT INTO public.products (id, tenant_id, sku, name, created_by) VALUES ('${product}', '${TENANT}', 'K-GL', 'Un', '${ADMIN}');
    INSERT INTO public.stock_balances (tenant_id, warehouse_id, product_id, on_hand, reserved, problem_qty, avg_cost) VALUES ('${TENANT}', '${warehouse}', '${product}', 10, 0, 0, 4)`);
  await db.query('SELECT public.post_manual_stock_movement($1, $2, $3, $4, 3, $5)', [TENANT, warehouse, product, 'out', 4]).catch(async () => {
    await db.query(`INSERT INTO public.stock_movements (tenant_id, warehouse_id, product_id, movement_type, quantity, unit_cost, reference_type, note, created_by)
      VALUES ($1, $2, $3, 'write_off', -3, 4, 'manual_write_off', 'Xarab', $4)`, [TENANT, warehouse, product, ADMIN]);
  });
  const row = await one(`SELECT e.id FROM public.journal_entries e WHERE e.tenant_id = $1 AND e.source_type = 'stock_write_off' ORDER BY e.created_at DESC LIMIT 1`, [TENANT]);
  const lines = (await db.query(`SELECT a.code, l.debit::float8 d, l.credit::float8 c FROM public.journal_lines l JOIN public.chart_of_accounts a ON a.id = l.account_id
    WHERE l.entry_id = $1 ORDER BY a.code`, [row.id])).rows.map((r) => `${r.code}:${r.d}/${r.c}`);
  expect(lines).toEqual(['2050:0/12', '6300:12/0']);
});

it('backfills history once, skips locked periods, and the whole ledger stays balanced', async () => {
  const old = crypto.randomUUID();
  const locked = crypto.randomUUID();
  await seed(`INSERT INTO public.cash_transactions (id, tenant_id, account_id, direction, amount, currency, category, occurred_at, created_by, created_at)
    VALUES ('${old}', '${TENANT}', '${CASH}', 'out', 25, 'AZN', 'expense', '2026-11-20', '${ADMIN}', '2026-11-20'),
           ('${locked}', '${TENANT}', '${CASH}', 'out', 15, 'AZN', 'expense', '2026-06-10', '${ADMIN}', '2026-06-10');
    INSERT INTO public.accounting_period_locks (tenant_id, period_start, period_end, status, locked_by)
      VALUES ('${TENANT}', '2026-06-01', '2026-06-30', 'locked', '${ADMIN}')`);
  const sql = readFileSync('supabase/migrations/20261203140000_cash_ledger_posting.sql', 'utf8');
  const backfill = sql.slice(sql.indexOf('DO $$'));
  await db.exec(backfill);
  await db.exec(backfill);
  expect(await linesFor(old)).toEqual(['1000:0/25', '6000:25/0']);
  expect(await linesFor(locked)).toEqual([]);
  const totals = await one(`SELECT sum(l.debit)::float8 d, sum(l.credit)::float8 c FROM public.journal_lines l
    JOIN public.journal_entries e ON e.id = l.entry_id WHERE e.tenant_id = $1 AND e.posted`, [TENANT]);
  expect(totals.d).toBeCloseTo(totals.c, 2);
});
