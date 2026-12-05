// @vitest-environment node
import { afterAll, beforeAll, expect, it } from 'vitest';
import { replayMigrations } from './support/migrationReplay.js';

// 20261205090000: a closed payroll month is paid from Kassa (it only changed a status on the employee card,
// so no cash left Kassa and salaries never reached the P&L).
const TENANT = '00000000-0000-4000-8000-0000000000f1';
const ADMIN = '00000000-0000-4000-8000-0000000000f2';
const VIEWER = '00000000-0000-4000-8000-0000000000f3';
const CASH = '00000000-0000-4000-8000-0000000000f4';
const EMP_A = '00000000-0000-4000-8000-0000000000f5';
const EMP_B = '00000000-0000-4000-8000-0000000000f6';

let db;
let skipped;
const one = async (sql, params) => (await db.query(sql, params)).rows[0];
const seed = (sql) => db.exec(`SET session_replication_role = replica; ${sql}; SET session_replication_role = origin;`);
const as = async (user, fn) => {
  await db.query(`SELECT set_config('request.jwt.claim.sub', $1, false)`, [user]);
  await db.exec('SET ROLE authenticated');
  try { return await fn(); } finally { await db.exec('RESET ROLE'); }
};
const payroll = (employee, period, net, status = 'approved') => `INSERT INTO public.employee_events (tenant_id, employee_id, event_type, status, start_date, amount, payload, created_by)
  VALUES ('${TENANT}', '${employee}', 'payroll', '${status}', '${period}-01', ${net}, '{"period":"${period}","net":${net},"gross":${net + 100}}', '${ADMIN}')`;

beforeAll(async () => {
  ({ db, skipped } = await replayMigrations());
  await seed(`INSERT INTO auth.users (id, email) VALUES ('${ADMIN}', 'payroll@example.test'), ('${VIEWER}', 'viewer@example.test');
    INSERT INTO public.tenants (id, name, slug, created_by) VALUES ('${TENANT}', 'Maaş', 'maas', '${ADMIN}');
    INSERT INTO public.tenant_members (tenant_id, user_id, role) VALUES ('${TENANT}', '${ADMIN}', 'admin'), ('${TENANT}', '${VIEWER}', 'viewer');
    INSERT INTO public.employees (id, tenant_id, full_name, salary, status) VALUES ('${EMP_A}', '${TENANT}', 'Aysel', 1000, 'active'), ('${EMP_B}', '${TENANT}', 'Orxan', 800, 'active');
    ${payroll(EMP_A, '2026-11', 865)}; ${payroll(EMP_B, '2026-11', 700)}; ${payroll(EMP_A, '2026-12', 865)}; ${payroll(EMP_B, '2026-11', 50, 'draft')}`);
  await db.query(`SELECT set_config('request.jwt.claim.sub', $1, false)`, [ADMIN]);
  await db.query(`INSERT INTO public.cash_accounts (id, tenant_id, code, name, currency, type, opening_balance, is_active)
    VALUES ($1, $2, 'K', 'Kassa', 'AZN', 'cash', 2000, true)`, [CASH, TENANT]);
}, 600000);
afterAll(async () => { await db?.close(); });

it('applies on the replayed repo schema', () => {
  expect(skipped).toEqual([]);
});

it('pays every approved line of the month from Kassa and posts it to 6100 Əmək haqqı', async () => {
  const result = (await as(ADMIN, () => one(`SELECT public.pay_payroll_period($1, '2026-11', $2) AS r`, [TENANT, CASH]))).r;
  expect(result).toMatchObject({ period: '2026-11', paid_count: 2, amount: 1565 });
  const cash = await one(`SELECT coalesce(sum(amount), 0)::float8 AS out FROM public.cash_transactions WHERE tenant_id = $1 AND direction = 'out'`, [TENANT]);
  expect(cash.out).toBe(1565);
  const ledger = await one(`SELECT coalesce(sum(l.debit - l.credit), 0)::float8 AS b FROM public.journal_lines l
    JOIN public.journal_entries e ON e.id = l.entry_id JOIN public.chart_of_accounts a ON a.id = l.account_id
    WHERE e.tenant_id = $1 AND e.posted AND a.code = '6100'`, [TENANT]);
  expect(ledger.b).toBe(1565);
  const lines = (await db.query(`SELECT status, payload->>'expense_id' AS expense FROM public.employee_events
    WHERE tenant_id = $1 AND event_type = 'payroll' AND payload->>'period' = '2026-11' ORDER BY status`, [TENANT])).rows;
  expect(lines.map((row) => row.status)).toEqual(['draft', 'paid', 'paid']);
  expect(lines.filter((row) => row.status === 'paid').every((row) => row.expense)).toBe(true);
});

it('pays nothing twice and leaves other months alone', async () => {
  const again = (await as(ADMIN, () => one(`SELECT public.pay_payroll_period($1, '2026-11', $2) AS r`, [TENANT, CASH]))).r;
  expect(again).toMatchObject({ paid_count: 0, amount: 0 });
  const december = await one(`SELECT status FROM public.employee_events WHERE payload->>'period' = '2026-12'`);
  expect(december.status).toBe('approved');
});

it('rolls the month back when Kassa cannot cover it, and refuses users without finance rights', async () => {
  await seed(`${payroll(EMP_B, '2026-10', 5000)}`);
  await expect(as(ADMIN, () => db.query(`SELECT public.pay_payroll_period($1, '2026-10', $2)`, [TENANT, CASH]))).rejects.toThrow(/insufficient_funds/);
  expect((await one(`SELECT status FROM public.employee_events WHERE payload->>'period' = '2026-10'`)).status).toBe('approved');
  await expect(as(VIEWER, () => db.query(`SELECT public.pay_payroll_period($1, '2026-12', $2)`, [TENANT, CASH]))).rejects.toThrow(/permission_denied/);
  await expect(as(ADMIN, () => db.query(`SELECT public.pay_payroll_period($1, '2026-13', $2)`, [TENANT, CASH]))).rejects.toThrow(/invalid_payroll_period/);
});
