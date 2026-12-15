// @vitest-environment node
import { afterAll, beforeAll, expect, it } from 'vitest';
import { replayMigrations } from './support/migrationReplay.js';

// 20261219090000: at the end of a finished month a foreign-currency cash account is revalued at that month's
// rate; the difference goes to 4950 (gain) or 6950 (loss) and the nightly cash check still matches.
// (20261221090000 adds the receivables count to what run_fx_revaluation returns.)
const FILE = '20261219090000_fx_revaluation.sql';
const TENANT = '00000000-0000-4000-8000-0000000006a1';
const ADMIN = '00000000-0000-4000-8000-0000000006a2';
const USD = '00000000-0000-4000-8000-0000000006a3';
const USD2 = '00000000-0000-4000-8000-0000000006a4';

let db;
let skipped;
const one = async (sql, params) => (await db.query(sql, params)).rows[0];
const seed = (sql) => db.exec(`SET session_replication_role = replica; ${sql}; SET session_replication_role = origin;`);
const check = async (key) => (await one('SELECT private.ledger_reconciliation($1) AS r', [TENANT])).r.find((c) => c.key === key);
const account = (id, code, createdAt, opening) => db.query(`INSERT INTO public.cash_accounts (id, tenant_id, code, name, currency, type, opening_balance, is_active, created_at)
  VALUES ($1, $2, $3, $3, 'USD', 'cash', $4, true, $5)`, [id, TENANT, code, opening, createdAt]);
const line = (accountId, direction, amount, day) => db.query(`INSERT INTO public.cash_transactions (tenant_id, account_id, direction, amount, currency, category, occurred_at, created_by)
  VALUES ($1, $2, $3, $4, 'USD', 'other', ($5::date + time '12:00') AT TIME ZONE 'Asia/Baku', $6)`, [TENANT, accountId, direction, amount, day, ADMIN]);
const rate = (day, value) => db.query(`INSERT INTO public.exchange_rates (tenant_id, currency_code, rate_date, rate) VALUES ($1, 'USD', $2, $3)`, [TENANT, day, value]);
const preview = async (period) => (await db.query(`SELECT cash_account_id, foreign_balance::float8 AS f, rate::float8 AS r, book_value::float8 AS b,
    difference::float8 AS d, done, later_done FROM public.fx_revaluation_preview($1, $2) ORDER BY account_name`, [TENANT, period])).rows;
const run = async (period) => (await one('SELECT public.run_fx_revaluation($1, $2) AS r', [TENANT, period])).r;
const posted = async () => (await db.query(`SELECT a.code, sum(l.debit)::float8 AS d, sum(l.credit)::float8 AS c
    FROM public.journal_lines l JOIN public.journal_entries e ON e.id = l.entry_id JOIN public.chart_of_accounts a ON a.id = l.account_id
   WHERE e.tenant_id = $1 AND e.source_type = 'fx_revaluation' GROUP BY a.code ORDER BY a.code`, [TENANT])).rows;

beforeAll(async () => {
  ({ db, skipped } = await replayMigrations());
  await seed(`
    INSERT INTO auth.users (id, email) VALUES ('${ADMIN}', 'fxr@example.test');
    INSERT INTO public.tenants (id, name, slug, created_by) VALUES ('${TENANT}', 'Məzənnə', 'mezenne', '${ADMIN}');
    INSERT INTO public.tenant_members (tenant_id, user_id, role) VALUES ('${TENANT}', '${ADMIN}', 'admin')`);
  await db.query(`SELECT set_config('request.jwt.claim.sub', $1, false)`, [ADMIN]);
}, 600000);
afterAll(async () => { await db?.close(); });

it('applies on the replayed repo schema', () => {
  expect(skipped.map((row) => row.file)).not.toContain(FILE);
});

it('revalues USD cash at the month-end rate and posts the gain to 4950', async () => {
  // 100 USD opening and 50 USD in during September, both at 1.7 (no rate yet): 255 ₼ in the ledger.
  await account(USD, 'U', '2026-09-01T08:00:00Z', 100);
  await line(USD, 'in', 50, '2026-09-10');
  await rate('2026-09-30', 1.75);
  expect(await preview('2026-09')).toEqual([{ cash_account_id: USD, f: 150, r: 1.75, b: 255, d: 7.5, done: false, later_done: false }]);

  expect(await run('2026-09')).toEqual({ period: '2026-09', accounts: 1, receivables: 0, gain: 7.5, loss: 0 });
  expect(await posted()).toEqual([{ code: '1000', d: 7.5, c: 0 }, { code: '4950', d: 0, c: 7.5 }]);
  expect(await one(`SELECT e.entry_date::text AS d FROM public.journal_entries e WHERE e.tenant_id = $1 AND e.source_type = 'fx_revaluation'`, [TENANT]))
    .toEqual({ d: '2026-09-30' });
  expect(await check('cash')).toMatchObject({ ok: true });
  // Once per month: a second run posts nothing and the preview shows what was posted.
  expect(await run('2026-09')).toMatchObject({ accounts: 0 });
  expect((await preview('2026-09'))[0]).toMatchObject({ d: 7.5, done: true });
});

it('counts earlier revaluations, so the next month posts only the new difference (a loss to 6950)', async () => {
  // 20 USD out on 5 October at the 30 September rate 1.75 (35 ₼); the October rate falls to 1.70.
  await line(USD, 'out', 20, '2026-10-05');
  await rate('2026-10-31', 1.7);
  expect(await preview('2026-10')).toEqual([{ cash_account_id: USD, f: 130, r: 1.7, b: 227.5, d: -6.5, done: false, later_done: false }]);
  expect(await run('2026-10')).toEqual({ period: '2026-10', accounts: 1, receivables: 0, gain: 0, loss: 6.5 });
  expect(await posted()).toEqual([{ code: '1000', d: 7.5, c: 6.5 }, { code: '4950', d: 0, c: 7.5 }, { code: '6950', d: 6.5, c: 0 }]);
  expect(await check('cash')).toMatchObject({ ok: true });
  // 130 USD × 1.70 = 221 ₼ is what the account now stands at in the ledger.
  expect(await one(`SELECT book_value::float8 AS b FROM private.fx_cash_position($1, '2026-10-31')`, [USD])).toEqual({ b: 221 });
});

it('refuses an unfinished month, a bad period and a month before one already revalued', async () => {
  const now = await one(`SELECT to_char(now() AT TIME ZONE 'Asia/Baku', 'YYYY-MM') AS p`);
  await expect(run(now.p)).rejects.toThrow(/fx_revaluation_period_not_ended/);
  await expect(run('2026-13')).rejects.toThrow(/fx_revaluation_period_invalid/);
  // A second account revalued for October cannot then be revalued for September.
  await account(USD2, 'U2', '2026-08-01T08:00:00Z', 10);
  await run('2026-10');
  expect((await preview('2026-09')).find((r) => r.cash_account_id === USD2)).toMatchObject({ done: false, later_done: true });
  await expect(run('2026-09')).rejects.toThrow(/fx_revaluation_out_of_order/);
  await expect(run('2026-08')).rejects.toThrow(/fx_revaluation_out_of_order/);
  expect(await check('cash')).toMatchObject({ ok: true });
});

it('needs accounting access', async () => {
  const OTHER = '00000000-0000-4000-8000-0000000006a9';
  await seed(`INSERT INTO auth.users (id, email) VALUES ('${OTHER}', 'fxr-other@example.test')`);
  await db.query(`SELECT set_config('request.jwt.claim.sub', $1, false)`, [OTHER]);
  try {
    await expect(run('2026-10')).rejects.toThrow(/permission_denied/);
    await expect(preview('2026-10')).rejects.toThrow(/permission_denied/);
  } finally {
    await db.query(`SELECT set_config('request.jwt.claim.sub', $1, false)`, [ADMIN]);
  }
});
