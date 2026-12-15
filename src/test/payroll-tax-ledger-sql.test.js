// @vitest-environment node
import { afterAll, beforeAll, expect, it } from 'vitest';
import { replayMigrations } from './support/migrationReplay.js';

// 20261210090000: closing a payroll month posts the withheld taxes and the employer's contributions (only the net
// salary reached 6100 before, and no tax or insurance owed was in the ledger); pay_payroll_taxes pays them.
const FILE = '20261210090000_payroll_tax_ledger.sql';
const TENANT = '00000000-0000-4000-8000-0000000002c1';
const ADMIN = '00000000-0000-4000-8000-0000000002c2';
const VIEWER = '00000000-0000-4000-8000-0000000002c3';
const CASH = '00000000-0000-4000-8000-0000000002c4';
const EMP_A = '00000000-0000-4000-8000-0000000002c5';
const EMP_B = '00000000-0000-4000-8000-0000000002c6';

// calcPayroll for a 1 000 ₼ gross salary (2026 rules).
const CALC = {
  gross: 1000, net: 865, incomeTax: 24, socialEmployee: 86, unemploymentEmployee: 5, medicalEmployee: 20,
  otherDeductions: 0, totalDeductions: 135, employerCost: 1189, socialEmployer: 164, unemploymentEmployer: 5, medicalEmployer: 20,
};

let db;
let skipped;
const one = async (sql, params) => (await db.query(sql, params)).rows[0];
const seed = (sql) => db.exec(`SET session_replication_role = replica; ${sql}; SET session_replication_role = origin;`);
const as = async (user, fn) => {
  await db.query(`SELECT set_config('request.jwt.claim.sub', $1, false)`, [user]);
  await db.exec('SET ROLE authenticated');
  try { return await fn(); } finally { await db.exec('RESET ROLE'); }
};
const close = (employee, period, calc = CALC) => as(ADMIN, () => one(`INSERT INTO public.employee_events
  (tenant_id, employee_id, event_type, status, start_date, amount, payload)
  VALUES ($1, $2, 'payroll', 'approved', $3, $4, $5) RETURNING id`,
[TENANT, employee, `${period}-01`, calc.net, { period, net: calc.net, gross: calc.gross, calculation: calc }]));
const balances = async (codes) => Object.fromEntries((await db.query(`
  SELECT a.code, sum(l.credit - l.debit)::float8 AS b FROM public.journal_lines l
    JOIN public.journal_entries e ON e.id = l.entry_id JOIN public.chart_of_accounts a ON a.id = l.account_id
   WHERE e.tenant_id = $1 AND e.posted AND a.code = ANY($2) GROUP BY a.code ORDER BY a.code`, [TENANT, codes])).rows
  .map((row) => [row.code, row.b]));
const taxBalance = async (period) => (await as(ADMIN, () => one('SELECT public.payroll_tax_balance($1, $2) AS r', [TENANT, period]))).r;

beforeAll(async () => {
  ({ db, skipped } = await replayMigrations());
  await seed(`INSERT INTO auth.users (id, email) VALUES ('${ADMIN}', 'tax@example.test'), ('${VIEWER}', 'taxviewer@example.test');
    INSERT INTO public.tenants (id, name, slug, created_by) VALUES ('${TENANT}', 'Vergi', 'vergi', '${ADMIN}');
    INSERT INTO public.tenant_members (tenant_id, user_id, role) VALUES ('${TENANT}', '${ADMIN}', 'admin'), ('${TENANT}', '${VIEWER}', 'viewer');
    INSERT INTO public.employees (id, tenant_id, full_name, salary, status) VALUES ('${EMP_A}', '${TENANT}', 'Aysel', 1000, 'active'),
      ('${EMP_B}', '${TENANT}', 'Orxan', 1000, 'active')`);
  await db.query(`SELECT set_config('request.jwt.claim.sub', $1, false)`, [ADMIN]);
  await db.query(`INSERT INTO public.cash_accounts (id, tenant_id, code, name, currency, type, opening_balance, is_active)
    VALUES ($1, $2, 'K', 'Kassa', 'AZN', 'cash', 5000, true)`, [CASH, TENANT]);
}, 600000);
afterAll(async () => { await db?.close(); });

it('applies on the replayed repo schema', () => {
  expect(skipped.map((row) => row.file)).not.toContain(FILE);
});

it('posts the withheld taxes and the employer contributions when a month is closed', async () => {
  const { id } = await close(EMP_A, '2026-11');
  const entry = await one(`SELECT entry_date::text AS d, reference FROM public.journal_entries
    WHERE source_type = 'payroll_accrual' AND source_id = $1`, [id]);
  expect(entry).toEqual({ d: '2026-11-30', reference: 'PAYROLL:2026-11' });
  expect(await balances(['2410', '2420', '2430', '2440', '6100', '6110'])).toEqual({
    2410: 24, 2420: 250, 2430: 10, 2440: 40, 6100: -135, 6110: -189,
  });
});

it('brings 6100 to the gross salary once the net is paid', async () => {
  await as(ADMIN, () => db.query(`SELECT public.pay_payroll_period($1, '2026-11', $2)`, [TENANT, CASH]));
  expect((await balances(['6100']))['6100']).toBe(-1000);
});

it('shows what is owed for the month and pays it from Kassa once', async () => {
  expect((await taxBalance('2026-11')).map((row) => [row.code, Number(row.outstanding)])).toEqual([
    ['2410', 24], ['2420', 250], ['2430', 10], ['2440', 40],
  ]);
  const paid = (await as(ADMIN, () => one(`SELECT public.pay_payroll_taxes($1, '2026-11', $2) AS r`, [TENANT, CASH]))).r;
  expect(paid).toMatchObject({ paid_count: 4, amount: 324 });
  expect(await balances(['2410', '2420', '2430', '2440'])).toEqual({ 2410: 0, 2420: 0, 2430: 0, 2440: 0 });
  const again = (await as(ADMIN, () => one(`SELECT public.pay_payroll_taxes($1, '2026-11', $2) AS r`, [TENANT, CASH]))).r;
  expect(again).toMatchObject({ paid_count: 0, amount: 0 });
  const checks = (await one('SELECT private.ledger_reconciliation($1) AS r', [TENANT])).r;
  expect(checks.filter((row) => ['cash', 'balance', 'entries'].includes(row.key)).every((row) => row.ok)).toBe(true);
});

it('owes a tax again when its payment is reversed', async () => {
  const { id } = await one(`SELECT id FROM public.cash_transactions WHERE reference = 'PAYROLL-TAX:2026-11:2410'`);
  await as(ADMIN, () => db.query('SELECT public.reverse_cash_transaction($1, $2, $3)', [TENANT, id, 'Səhv hesab']));
  expect((await balances(['2410']))['2410']).toBe(24);
  expect((await taxBalance('2026-11')).find((row) => row.code === '2410')).toMatchObject({ outstanding: 24 });
});

it('keeps a closed line as posted and closes an employee month once', async () => {
  const { id } = await one(`SELECT id FROM public.employee_events WHERE employee_id = $1 AND payload->>'period' = '2026-11'`, [EMP_A]);
  await expect(as(ADMIN, () => db.query('UPDATE public.employee_events SET amount = 1 WHERE id = $1', [id]))).rejects.toThrow(/payroll_line_closed/);
  await expect(as(ADMIN, () => db.query('DELETE FROM public.employee_events WHERE id = $1', [id]))).rejects.toThrow(/payroll_line_closed/);
  await expect(close(EMP_A, '2026-11')).rejects.toThrow(/payroll_period_already_closed/);
  const { id: open } = await close(EMP_B, '2026-11');
  await expect(as(ADMIN, () => db.query(`UPDATE public.employee_events SET status = 'paid' WHERE id = $1`, [open]))).rejects.toThrow(/payroll_line_closed/);
  // Since 20261217090000 the calculation check refuses it before the posting does (invalid_payroll_calculation).
  await expect(close(EMP_B, '2026-10', { ...CALC, net: 1200 })).rejects.toThrow(/payroll_net_mismatch/);
});

it('lets only finance editors pay and keeps the helpers private', async () => {
  await expect(as(VIEWER, () => db.query(`SELECT public.pay_payroll_taxes($1, '2026-11', $2)`, [TENANT, CASH]))).rejects.toThrow(/permission_denied/);
  const granted = await one(`SELECT has_function_privilege('authenticated', 'private.payroll_tax_rows(uuid, text)', 'EXECUTE') AS a,
    has_function_privilege('authenticated', 'private.post_payroll_accrual()', 'EXECUTE') AS b`);
  expect(granted).toEqual({ a: false, b: false });
});
