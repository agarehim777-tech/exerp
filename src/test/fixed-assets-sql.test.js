// @vitest-environment node
import { afterAll, beforeAll, expect, it } from 'vitest';
import { replayMigrations } from './support/migrationReplay.js';

// 20261216090000: a fixed asset register with straight-line depreciation, disposal and the 1600 − 1690 check.
const FILE = '20261216090000_fixed_assets.sql';
const TENANT = '00000000-0000-4000-8000-0000000004a1';
const ADMIN = '00000000-0000-4000-8000-0000000004a2';
const VIEWER = '00000000-0000-4000-8000-0000000004a3';
const CASH = '00000000-0000-4000-8000-0000000004a4';

let db;
let skipped;
const one = async (sql, params) => (await db.query(sql, params)).rows[0];
const seed = (sql) => db.exec(`SET session_replication_role = replica; ${sql}; SET session_replication_role = origin;`);
const as = async (user, fn) => {
  await db.query(`SELECT set_config('request.jwt.claim.sub', $1, false)`, [user]);
  await db.exec('SET ROLE authenticated');
  try { return await fn(); } finally { await db.exec('RESET ROLE'); }
};
const rpc = (sql, params, user = ADMIN) => as(user, async () => (await one(`SELECT ${sql} AS r`, params)).r);
const register = (name, acquired, cost, life, account = CASH, opening = 0) =>
  rpc('public.register_fixed_asset($1, $2, $3, $4::date, $5, 0, $6, $7, $8)', [TENANT, name, 'equipment', acquired, cost, life, account, opening]);
const balances = async () => Object.fromEntries((await db.query(`
  SELECT a.code, round(sum(l.debit - l.credit), 2)::float8 AS b FROM public.journal_lines l
    JOIN public.journal_entries e ON e.id = l.entry_id JOIN public.chart_of_accounts a ON a.id = l.account_id
   WHERE e.tenant_id = $1 AND e.posted AND a.code IN ('1600', '1690', '6400', '3000', '4900', '6900') GROUP BY a.code`, [TENANT])).rows
  .map((row) => [row.code, row.b]));
const cash = async () => Number((await one(`SELECT 5000 + coalesce(sum(CASE WHEN direction::text = 'in' THEN amount ELSE -amount END), 0) AS s
  FROM public.cash_transactions WHERE tenant_id = $1 AND account_id = $2`, [TENANT, CASH])).s);
const check = async () => (await one(`SELECT c AS r FROM jsonb_array_elements(private.ledger_reconciliation($1)) c
  WHERE c->>'key' = 'fixed_assets'`, [TENANT])).r;
const register_rows = () => as(ADMIN, async () => (await db.query('SELECT * FROM public.fixed_asset_register($1)', [TENANT])).rows);

let first;
let existing;

beforeAll(async () => {
  ({ db, skipped } = await replayMigrations());
  await seed(`INSERT INTO auth.users (id, email) VALUES ('${ADMIN}', 'fa@example.test'), ('${VIEWER}', 'faviewer@example.test');
    INSERT INTO public.tenants (id, name, slug, created_by) VALUES ('${TENANT}', 'ƏV', 'ev', '${ADMIN}');
    INSERT INTO public.tenant_members (tenant_id, user_id, role) VALUES ('${TENANT}', '${ADMIN}', 'admin'), ('${TENANT}', '${VIEWER}', 'viewer')`);
  await db.query(`SELECT set_config('request.jwt.claim.sub', $1, false)`, [ADMIN]);
  await db.query(`INSERT INTO public.cash_accounts (id, tenant_id, code, name, currency, type, opening_balance, is_active)
    VALUES ($1, $2, 'K', 'Kassa', 'AZN', 'cash', 5000, true)`, [CASH, TENANT]);
}, 600000);
afterAll(async () => { await db?.close(); });

it('applies on the replayed repo schema', () => {
  expect(skipped.map((row) => row.file)).not.toContain(FILE);
});

it('buys an asset from a cash account into 1600 and refuses what it cannot', async () => {
  await expect(register('Server', '2026-06-15', 9000, 12)).rejects.toThrow(/insufficient_funds/);
  await expect(rpc('public.register_fixed_asset($1, $2, $3, $4::date, $5, 0, $6, $7, 0)',
    [TENANT, 'Server', 'equipment', '2026-06-15', 1200, 12, CASH], VIEWER)).rejects.toThrow(/permission_denied/);
  await expect(register('Server', '2026-06-15', 1200, 12, CASH, 100)).rejects.toThrow(/fixed_asset_opening_only_existing/);
  first = await register('Server', '2026-06-15', 1200, 12);
  expect(first.asset_no).toBe('ƏV-0001');
  expect(await cash()).toBe(3800);
  // 3000 holds the cash account's opening balance (5000).
  expect(await balances()).toEqual({ '1600': 1200, '3000': -5000 });
  expect((await check()).ok).toBe(true);
});

it('posts monthly straight-line depreciation once per month from the month after purchase', async () => {
  await expect(rpc('public.run_fixed_asset_depreciation($1, $2)', [TENANT, new Date().toISOString().slice(0, 7)]))
    .rejects.toThrow(/depreciation_period_not_ended/);
  expect(await rpc('public.run_fixed_asset_depreciation($1, $2)', [TENANT, '2026-09'])).toEqual({ period: '2026-09', assets: 1, amount: 300 });
  expect(await rpc('public.run_fixed_asset_depreciation($1, $2)', [TENANT, '2026-09'])).toEqual({ period: '2026-09', assets: 0, amount: 0 });
  expect(await balances()).toEqual({ '1600': 1200, '1690': -300, '6400': 300, '3000': -5000 });
  const [row] = await register_rows();
  expect(row).toMatchObject({ asset_no: 'ƏV-0001', status: 'active', depreciation_count: 3 });
  expect(Number(row.book_value)).toBe(900);
  expect((await check()).ok).toBe(true);
});

it('brings in an asset already owned and stops depreciating when its value is used up', async () => {
  existing = await register('Masa', '2026-01-10', 600, 6, null, 200);
  expect(await cash()).toBe(3800);
  expect(await balances()).toMatchObject({ '1600': 1800, '1690': -500, '3000': -5400 });
  expect(await rpc('public.run_fixed_asset_depreciation($1, $2)', [TENANT, '2026-09'])).toMatchObject({ assets: 1, amount: 400 });
  const rows = await register_rows();
  expect(Number(rows.find((r) => r.asset_no === 'ƏV-0002').book_value)).toBe(0);
  expect((await check()).ok).toBe(true);
});

it('sells an asset: depreciation up to the month before, the price in cash, the gain in 4900', async () => {
  const result = await rpc('public.dispose_fixed_asset($1, $2, $3::date, $4, $5)', [TENANT, first.id, '2026-11-20', 1000, CASH]);
  expect(result).toMatchObject({ book_value: 800, sale_amount: 1000, result: 200 });
  expect(await cash()).toBe(4800);
  const b = await balances();
  expect(b['1600']).toBe(600);
  expect(b['1690']).toBe(-600);
  expect(b['4900']).toBe(-200);
  expect(b['6400']).toBe(800);
  expect((await check()).ok).toBe(true);
  await expect(rpc('public.dispose_fixed_asset($1, $2, $3::date, 0, NULL)', [TENANT, first.id, '2026-11-21'])).rejects.toThrow(/fixed_asset_not_active/);
});

it('writes off an asset with no sale price as a loss of its book value', async () => {
  const chair = await register('Stul', '2026-08-01', 240, 24);
  await rpc('public.run_fixed_asset_depreciation($1, $2)', [TENANT, '2026-10']);
  expect(await rpc('public.dispose_fixed_asset($1, $2, $3::date, 0, NULL)', [TENANT, chair.id, '2026-11-05'])).toMatchObject({ book_value: 220, result: -220 });
  expect((await balances())['6900']).toBe(220);
  expect((await check()).ok).toBe(true);
});

it('cancels a registration made by mistake while nothing is depreciated', async () => {
  const wrong = await register('Səhv', '2026-12-01', 500, 10);
  expect(await cash()).toBe(4060);
  await expect(rpc('public.cancel_fixed_asset($1, $2)', [TENANT, existing.id])).rejects.toThrow(/fixed_asset_has_depreciation/);
  await rpc('public.cancel_fixed_asset($1, $2)', [TENANT, wrong.id]);
  expect(await cash()).toBe(4560);
  expect((await register_rows()).find((r) => r.asset_no === wrong.asset_no).status).toBe('cancelled');
  expect((await check()).ok).toBe(true);
});

it('keeps fixed asset cash lines and accounts out of hand edits', async () => {
  await expect(as(ADMIN, () => one(`SELECT public.post_manual_cash_transaction($1, 'X-1', $2, 'out', 10, 'fixed_asset_purchase')`, [TENANT, CASH])))
    .rejects.toThrow(/cash_category_reserved/);
  await expect(db.query(`DELETE FROM public.cash_transactions WHERE category = 'fixed_asset_purchase'`)).rejects.toThrow(/fixed_asset_cash_is_immutable/);
  await expect(db.query(`UPDATE public.cash_transactions SET amount = 1 WHERE category = 'fixed_asset_sale'`)).rejects.toThrow(/fixed_asset_cash_is_immutable/);
  await expect(db.query(`INSERT INTO public.cash_transactions (tenant_id, transaction_no, account_id, direction, amount, currency, category)
    VALUES ($1, 'X-2', $2, 'out', 5, 'AZN', 'fixed_asset_purchase')`, [TENANT, CASH])).rejects.toThrow(/fixed_asset_cash_is_immutable/);
  expect((await one(`SELECT private.is_control_account($1, private.ledger_account($1, '1690')) AS r`, [TENANT])).r).toBe(true);
  await expect(as(VIEWER, () => db.query('SELECT * FROM public.fixed_assets'))).rejects.toThrow(/permission denied/);
});
