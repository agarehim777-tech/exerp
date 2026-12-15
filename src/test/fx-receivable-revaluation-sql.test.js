// @vitest-environment node
import { afterAll, beforeAll, expect, it } from 'vitest';
import { replayMigrations } from './support/migrationReplay.js';

// 20261221090000: at the end of a finished month what a customer still owes on a USD sale is revalued at that
// month's rate; the difference goes to 1200 against 4950 (gain) or 6950 (loss), and the nightly receivables
// check still matches.
const FILE = '20261221090000_fx_receivable_revaluation.sql';
const TENANT = '00000000-0000-4000-8000-0000000007b1';
const ADMIN = '00000000-0000-4000-8000-0000000007b2';
const USD = '00000000-0000-4000-8000-0000000007b3';
const CUSTOMER = '00000000-0000-4000-8000-0000000007b4';

let db;
let skipped;
const one = async (sql, params) => (await db.query(sql, params)).rows[0];
const seed = (sql) => db.exec(`SET session_replication_role = replica; ${sql}; SET session_replication_role = origin;`);
const check = async (key) => (await one('SELECT private.ledger_reconciliation($1) AS r', [TENANT])).r.find((c) => c.key === key);
const rate = (day, value) => db.query(`INSERT INTO public.exchange_rates (tenant_id, currency_code, rate_date, rate) VALUES ($1, 'USD', $2, $3)`, [TENANT, day, value]);
const sale = async (no, currency, total, day) => {
  const row = await one(`INSERT INTO public.orders (tenant_id, order_no, status, total, subtotal, vat_total, paid_amount, currency, customer_id, order_date, created_by)
    VALUES ($1, $2, 'confirmed', $3, $3, 0, 0, $4, $5, $6, $7) RETURNING id`, [TENANT, no, total, currency, CUSTOMER, day, ADMIN]);
  await db.query(`SELECT public.process_sales_order_status($1, 'delivered')`, [row.id]);
  return row.id;
};
const receipt = (orderId, amount, day) => db.query(`INSERT INTO public.cash_transactions (tenant_id, account_id, direction, amount, currency, category, reference_id, occurred_at, created_by)
  VALUES ($1, $2, 'in', $3, 'USD', 'sales_payment', $4, ($5::date + time '12:00') AT TIME ZONE 'Asia/Baku', $6)`, [TENANT, USD, amount, orderId, day, ADMIN]);
const preview = async (period) => (await db.query(`SELECT order_no AS n, foreign_balance::float8 AS f, rate::float8 AS r, book_value::float8 AS b,
    difference::float8 AS d, done, later_done FROM public.fx_receivable_revaluation_preview($1, $2) ORDER BY order_no`, [TENANT, period])).rows;
const run = async (period) => (await one('SELECT public.run_fx_revaluation($1, $2) AS r', [TENANT, period])).r;
const posted = async () => (await db.query(`SELECT a.code, sum(l.debit)::float8 AS d, sum(l.credit)::float8 AS c
    FROM public.journal_lines l JOIN public.journal_entries e ON e.id = l.entry_id JOIN public.chart_of_accounts a ON a.id = l.account_id
   WHERE e.tenant_id = $1 AND e.source_type = 'fx_receivable_revaluation' GROUP BY a.code ORDER BY a.code`, [TENANT])).rows;

beforeAll(async () => {
  ({ db, skipped } = await replayMigrations());
  await seed(`
    INSERT INTO auth.users (id, email) VALUES ('${ADMIN}', 'fxar@example.test');
    INSERT INTO public.tenants (id, name, slug, created_by) VALUES ('${TENANT}', 'Debitor', 'debitor', '${ADMIN}');
    INSERT INTO public.tenant_members (tenant_id, user_id, role) VALUES ('${TENANT}', '${ADMIN}', 'admin');
    INSERT INTO public.customers (id, tenant_id, name, created_by) VALUES ('${CUSTOMER}', '${TENANT}', 'Müştəri', '${ADMIN}');
    INSERT INTO public.chart_of_accounts (tenant_id, code, name, type) VALUES ('${TENANT}', '4000', 'Satış gəliri', 'revenue')`);
  await db.query(`SELECT set_config('request.jwt.claim.sub', $1, false)`, [ADMIN]);
  await db.query('SELECT public.ensure_inventory_accounts($1)', [TENANT]);
  // Opened today, so the cash revaluation of the months below does not cover it.
  await db.query(`INSERT INTO public.cash_accounts (id, tenant_id, code, name, currency, type, opening_balance, is_active)
    VALUES ($1, $2, 'U', 'Dollar kassası', 'USD', 'cash', 0, true)`, [USD, TENANT]);
}, 600000);
afterAll(async () => { await db?.close(); });

it('applies on the replayed repo schema', () => {
  expect(skipped.map((row) => row.file)).not.toContain(FILE);
});

it('revalues what is owed on a USD sale each month and takes it back out once paid', async () => {
  // 100 USD sold and delivered on 10 September at 1.70: 170 ₼ in 1200. An AZN sale is never listed.
  const usd = await sale('SF-R1', 'USD', 100, '2026-09-10');
  await sale('SF-A1', 'AZN', 50, '2026-09-11');
  await rate('2026-09-30', 1.75);
  expect(await preview('2026-09')).toEqual([{ n: 'SF-R1', f: 100, r: 1.75, b: 170, d: 5, done: false, later_done: false }]);
  expect(await run('2026-09')).toEqual({ period: '2026-09', accounts: 0, receivables: 1, gain: 5, loss: 0 });
  expect(await posted()).toEqual([{ code: '1200', d: 5, c: 0 }, { code: '4950', d: 0, c: 5 }]);
  expect(await one(`SELECT e.entry_date::text AS d FROM public.journal_entries e WHERE e.tenant_id = $1 AND e.source_type = 'fx_receivable_revaluation'`, [TENANT]))
    .toEqual({ d: '2026-09-30' });
  expect(await check('receivables')).toMatchObject({ register: 225, ledger: 225, ok: true });
  expect(await run('2026-09')).toMatchObject({ receivables: 0 });
  expect((await preview('2026-09'))[0]).toMatchObject({ d: 5, done: true });

  // 40 USD paid on 5 October at the sale's rate (68 ₼): 60 USD owed, 107 ₼ in 1200, worth 108 ₼ at 1.80.
  await receipt(usd, 40, '2026-10-05');
  await rate('2026-10-31', 1.8);
  expect(await preview('2026-10')).toEqual([{ n: 'SF-R1', f: 60, r: 1.8, b: 107, d: 1, done: false, later_done: false }]);
  expect(await run('2026-10')).toMatchObject({ receivables: 1, gain: 1, loss: 0 });
  expect(await check('receivables')).toMatchObject({ ok: true });

  // Paid off on 3 November: nothing is owed, so the 6 ₼ revalued so far comes back out as a loss.
  await receipt(usd, 60, '2026-11-03');
  await rate('2026-11-30', 1.7);
  expect(await preview('2026-11')).toEqual([{ n: 'SF-R1', f: 0, r: 1.7, b: 6, d: -6, done: false, later_done: false }]);
  expect(await run('2026-11')).toMatchObject({ receivables: 1, gain: 0, loss: 6 });
  expect(await posted()).toEqual([{ code: '1200', d: 6, c: 6 }, { code: '4950', d: 0, c: 6 }, { code: '6950', d: 6, c: 0 }]);
  expect(await check('receivables')).toMatchObject({ register: 50, ledger: 50, ok: true });
  expect(await one(`SELECT foreign_balance::float8 AS f, book_value::float8 AS b FROM private.fx_order_position($1, '2026-11-30')`, [usd]))
    .toEqual({ f: 0, b: 0 });
  // A month with nothing owed and nothing revalued lists nothing.
  await rate('2026-08-31', 1.7);
  expect(await preview('2026-08')).toEqual([]);
});

it('refuses a sale\'s month before one already revalued and keeps the check green', async () => {
  // Sold on 20 August at 1.70 and first revalued for October (+10 ₼ at 1.80).
  await sale('SF-R2', 'USD', 100, '2026-08-20');
  expect((await preview('2026-10')).find((r) => r.n === 'SF-R2')).toMatchObject({ f: 100, b: 170, d: 10, done: false });
  expect(await run('2026-10')).toMatchObject({ receivables: 1, gain: 10 });
  expect((await preview('2026-09')).find((r) => r.n === 'SF-R2')).toMatchObject({ done: false, later_done: true });
  await expect(run('2026-09')).rejects.toThrow(/fx_revaluation_out_of_order/);
  await expect(run('2026-08')).rejects.toThrow(/fx_revaluation_out_of_order/);
  expect(await check('receivables')).toMatchObject({ ok: true });
  expect(await check('balance')).toMatchObject({ ok: true });
});
