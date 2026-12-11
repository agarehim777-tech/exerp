// @vitest-environment node
import { afterAll, beforeAll, expect, it } from 'vitest';
import { replayMigrations } from './support/migrationReplay.js';

// 20261211090000: pay_vat offsets input VAT (1400) against output VAT (2100) up to a month's end and pays the
// rest from a cash account; before it there was no way to settle 2100.
const FILE = '20261211090000_vat_payment.sql';
const TENANT = '00000000-0000-4000-8000-0000000003d1';
const ADMIN = '00000000-0000-4000-8000-0000000003d2';
const VIEWER = '00000000-0000-4000-8000-0000000003d3';
const CASH = '00000000-0000-4000-8000-0000000003d4';
const SMALL = '00000000-0000-4000-8000-0000000003d5';

let db;
let skipped;
const one = async (sql, params) => (await db.query(sql, params)).rows[0];
const seed = (sql) => db.exec(`SET session_replication_role = replica; ${sql}; SET session_replication_role = origin;`);
const as = async (user, fn) => {
  await db.query(`SELECT set_config('request.jwt.claim.sub', $1, false)`, [user]);
  await db.exec('SET ROLE authenticated');
  try { return await fn(); } finally { await db.exec('RESET ROLE'); }
};
// One posted entry: [code, debit, credit] lines on `date`.
const post = (date, lines) => db.query(`SELECT private.post_ledger_lines($1, $2::date, 'T', 'Test', 'manual', NULL,
  (SELECT jsonb_agg(jsonb_build_object('account_id', private.ledger_account($1, l->>0), 'debit', (l->>1)::numeric,
     'credit', (l->>2)::numeric, 'memo', 'Test')) FROM jsonb_array_elements($3::jsonb) l))`, [TENANT, date, JSON.stringify(lines)]);
const sale = (date, vat) => post(date, [['1200', vat * 6, 0], ['4000', 0, vat * 5], ['2100', 0, vat]]);
const purchase = (date, vat) => post(date, [['2050', vat * 5, 0], ['1400', vat, 0], ['2200', 0, vat * 6]]);
const balances = async () => Object.fromEntries((await db.query(`
  SELECT a.code, round(sum(l.credit - l.debit), 2)::float8 AS b FROM public.journal_lines l
    JOIN public.journal_entries e ON e.id = l.entry_id JOIN public.chart_of_accounts a ON a.id = l.account_id
   WHERE e.tenant_id = $1 AND e.posted AND a.code IN ('2100', '1400') GROUP BY a.code`, [TENANT])).rows
  .map((row) => [row.code, row.b]));
const vat = async (period) => (await as(ADMIN, () => one('SELECT public.vat_balance($1, $2) AS r', [TENANT, period]))).r;
const pay = async (period, account = CASH) => (await as(ADMIN, () => one('SELECT public.pay_vat($1, $2, $3) AS r', [TENANT, period, account]))).r;
const cashOut = async () => Number((await one(`SELECT coalesce(sum(amount), 0) AS s FROM public.cash_transactions
  WHERE tenant_id = $1 AND account_id = $2 AND category = 'vat_payment'`, [TENANT, CASH])).s);

beforeAll(async () => {
  ({ db, skipped } = await replayMigrations());
  await seed(`INSERT INTO auth.users (id, email) VALUES ('${ADMIN}', 'vat@example.test'), ('${VIEWER}', 'vatviewer@example.test');
    INSERT INTO public.tenants (id, name, slug, created_by) VALUES ('${TENANT}', 'ƏDV', 'edv', '${ADMIN}');
    INSERT INTO public.tenant_members (tenant_id, user_id, role) VALUES ('${TENANT}', '${ADMIN}', 'admin'), ('${TENANT}', '${VIEWER}', 'viewer');
    INSERT INTO public.chart_of_accounts (tenant_id, code, name, type) VALUES ('${TENANT}', '1400', 'Əvəzləşdirilən ƏDV', 'asset'),
      ('${TENANT}', '2100', 'ƏDV öhdəliyi', 'liability'), ('${TENANT}', '2200', 'Kreditor borcları', 'liability'),
      ('${TENANT}', '4000', 'Satış gəliri', 'revenue') ON CONFLICT DO NOTHING`);
  await db.query(`SELECT set_config('request.jwt.claim.sub', $1, false)`, [ADMIN]);
  await db.query(`INSERT INTO public.cash_accounts (id, tenant_id, code, name, currency, type, opening_balance, is_active)
    VALUES ($1, $3, 'K', 'Kassa', 'AZN', 'cash', 5000, true), ($2, $3, 'S', 'Kiçik kassa', 'AZN', 'cash', 10, true)`, [CASH, SMALL, TENANT]);
  await sale('2026-09-10', 100);
  await purchase('2026-09-12', 160);
  await sale('2026-10-10', 150);
}, 600000);
afterAll(async () => { await db?.close(); });

it('applies on the replayed repo schema', () => {
  expect(skipped.map((row) => row.file)).not.toContain(FILE);
});

it('offsets input VAT and carries the surplus forward without paying anything', async () => {
  expect(await vat('2026-09')).toMatchObject({ offset: 100, payable: 0, carry_forward: 60 });
  expect(await pay('2026-09')).toMatchObject({ offset: 100, amount: 0 });
  expect(await cashOut()).toBe(0);
  expect(await balances()).toEqual({ '2100': 150, '1400': -60 });
  expect(await vat('2026-09')).toMatchObject({ offset: 0, payable: 0, carry_forward: 60 });
});

it('uses the carried input VAT next month and pays the rest from the cash account', async () => {
  expect(await vat('2026-10')).toMatchObject({ offset: 60, payable: 90, carry_forward: 0 });
  expect(await pay('2026-10')).toMatchObject({ offset: 60, amount: 90 });
  expect(await cashOut()).toBe(90);
  expect(await balances()).toEqual({ '2100': 0, '1400': 0 });
  const tx = await one(`SELECT category, reference, direction::text AS d FROM public.cash_transactions WHERE category = 'vat_payment'`);
  expect(tx).toEqual({ category: 'vat_payment', reference: 'VAT:2026-10', d: 'out' });
  expect(await pay('2026-10')).toMatchObject({ offset: 0, amount: 0 });
});

it('counts only VAT posted up to the month end', async () => {
  await sale('2026-11-05', 180);
  await purchase('2026-11-08', 54);
  await sale('2026-12-03', 90);
  expect(await vat('2026-11')).toMatchObject({ offset: 54, payable: 126, carry_forward: 0 });
  expect(await pay('2026-11')).toMatchObject({ offset: 54, amount: 126 });
  expect(await balances()).toEqual({ '2100': 90, '1400': 0 });
  expect(await cashOut()).toBe(216);
});

it('owes VAT again when its payment is reversed', async () => {
  const { id } = await one(`SELECT id FROM public.cash_transactions WHERE category = 'vat_payment' AND reference = 'VAT:2026-11'`);
  await as(ADMIN, () => db.query('SELECT public.reverse_cash_transaction($1, $2, $3)', [TENANT, id, 'Səhv kassa']));
  expect(await balances()).toEqual({ '2100': 216, '1400': 0 });
  expect(await vat('2026-11')).toMatchObject({ offset: 0, payable: 126 });
  expect(await pay('2026-11')).toMatchObject({ offset: 0, amount: 126 });
  expect(await balances()).toEqual({ '2100': 90, '1400': 0 });
});

it('refuses months not yet over, short cash, other users and hand-written VAT or payroll tax lines', async () => {
  const { m } = await one(`SELECT to_char(now() AT TIME ZONE 'Asia/Baku', 'YYYY-MM') AS m`);
  await expect(pay(m)).rejects.toThrow(/vat_period_not_ended/);
  await expect(pay('2026-13')).rejects.toThrow(/invalid_vat_period/);
  await sale('2026-11-20', 40);
  await expect(pay('2026-11', SMALL)).rejects.toThrow(/insufficient_funds/);
  await expect(as(VIEWER, () => db.query('SELECT public.pay_vat($1, $2, $3)', [TENANT, '2026-11', CASH]))).rejects.toThrow(/permission_denied/);
  for (const category of ['vat_payment', 'payroll_tax']) {
    await expect(as(ADMIN, () => db.query(`SELECT public.post_manual_cash_transaction($1, $2, $3, 'out', 5, $4)`,
      [TENANT, `M-${category}`, CASH, category]))).rejects.toThrow(/cash_category_reserved/);
  }
  await expect(as(ADMIN, () => db.query(`SELECT * FROM private.vat_position($1, '2026-11')`, [TENANT]))).rejects.toThrow(/permission denied/);
});
