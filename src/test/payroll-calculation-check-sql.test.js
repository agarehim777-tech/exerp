// @vitest-environment node
import { afterAll, beforeAll, expect, it } from 'vitest';
import { replayMigrations } from './support/migrationReplay.js';
import { calcPayroll } from '../modules/hr/payroll.js';

// 20261217090000: a payroll month is closed only with a calculation that follows the 2026 rules.
const FILE = '20261217090000_payroll_calculation_check.sql';
const TENANT = '00000000-0000-4000-8000-0000000004b1';
const ADMIN = '00000000-0000-4000-8000-0000000004b2';
const EMP = '00000000-0000-4000-8000-0000000004b3';
const RICH = '00000000-0000-4000-8000-0000000004b4';

let db;
let skipped;
const one = async (sql, params) => (await db.query(sql, params)).rows[0];
const seed = (sql) => db.exec(`SET session_replication_role = replica; ${sql}; SET session_replication_role = origin;`);
const as = async (fn) => {
  await db.query(`SELECT set_config('request.jwt.claim.sub', $1, false)`, [ADMIN]);
  await db.exec('SET ROLE authenticated');
  try { return await fn(); } finally { await db.exec('RESET ROLE'); }
};
const close = (employee, period, calc, { status = 'approved', amount = calc.net, net = calc.net } = {}) => as(() => one(`INSERT INTO public.employee_events
  (tenant_id, employee_id, event_type, status, start_date, amount, payload)
  VALUES ($1, $2, 'payroll', $3, $4, $5, $6) RETURNING id`,
[TENANT, employee, status, `${period}-01`, amount, { period, net, gross: calc.gross, calculation: calc }]));

beforeAll(async () => {
  ({ db, skipped } = await replayMigrations());
  await seed(`INSERT INTO auth.users (id, email) VALUES ('${ADMIN}', 'calc@example.test');
    INSERT INTO public.tenants (id, name, slug, created_by) VALUES ('${TENANT}', 'Hesab', 'hesab', '${ADMIN}');
    INSERT INTO public.tenant_members (tenant_id, user_id, role) VALUES ('${TENANT}', '${ADMIN}', 'admin');
    INSERT INTO public.employees (id, tenant_id, full_name, salary, status) VALUES ('${EMP}', '${TENANT}', 'Aysel', 1234.56, 'active'),
      ('${RICH}', '${TENANT}', 'Orxan', 12345.67, 'active')`);
}, 600000);
afterAll(async () => { await db?.close(); });

it('applies on the replayed repo schema', () => {
  expect(skipped.map((row) => row.file)).not.toContain(FILE);
});

it('computes the same taxes as calculatePayrollTax2026 across the brackets', async () => {
  for (const gross of [0, 150, 200, 1000, 1234.56, 2500, 2500.01, 5555.55, 8000, 8000.01, 12345.67, 30000]) {
    const js = calcPayroll({ baseSalary: gross });
    const sql = (await one('SELECT private.payroll_tax_2026($1) AS r', [gross])).r;
    for (const key of Object.keys(sql)) expect(Math.abs(Number(sql[key]) - js[key]), `${gross} ${key}`).toBeLessThanOrEqual(0.01);
  }
});

it('closes a month with the calculation the HR page makes, part-month included', async () => {
  await close(EMP, '2026-09', calcPayroll({ baseSalary: 1234.56, workDays: 22, workedDays: 17 }));
  await close(RICH, '2026-09', calcPayroll({ baseSalary: 12345.67 }));
  expect(Number((await one(`SELECT count(*) AS c FROM public.journal_entries WHERE tenant_id = $1 AND source_type = 'payroll_accrual'`, [TENANT])).c)).toBe(2);
});

it('refuses a calculation whose taxes, gross or net do not follow the rules', async () => {
  const calc = calcPayroll({ baseSalary: 1234.56 });
  await expect(close(EMP, '2026-10', { ...calc, incomeTax: 0, net: calc.net + calc.incomeTax })).rejects.toThrow(/payroll_tax_mismatch/);
  await expect(close(EMP, '2026-10', { ...calc, socialEmployer: 1 })).rejects.toThrow(/payroll_tax_mismatch/);
  const inflated = calcPayroll({ baseSalary: 5000 });
  await expect(close(EMP, '2026-10', inflated)).rejects.toThrow(/payroll_gross_exceeds_salary/);
  await expect(close(EMP, '2026-10', { ...calc, net: calc.net + 50 })).rejects.toThrow(/payroll_net_mismatch/);
  await expect(close(EMP, '2026-10', calc, { amount: calc.net + 50 })).rejects.toThrow(/payroll_net_mismatch/);
  await expect(close(EMP, '2026-10', calc, { net: calc.net + 50 })).rejects.toThrow(/payroll_net_mismatch/);
  const { calculation, ...bare } = { calculation: null, ...calc };
  void calculation;
  await expect(as(() => one(`INSERT INTO public.employee_events (tenant_id, employee_id, event_type, status, start_date, amount, payload)
    VALUES ($1, $2, 'payroll', 'approved', '2026-10-01', $3, $4)`, [TENANT, EMP, bare.net, { period: '2026-10', net: bare.net }])))
    .rejects.toThrow(/payroll_calculation_required/);
});

it('keeps the bonus and other deductions the calculation carries', async () => {
  const calc = calcPayroll({ baseSalary: 1234.56, bonus: 300, otherDeductions: 40 });
  await close(EMP, '2026-11', calc);
});

it('does not let an update close a payroll line', async () => {
  const calc = calcPayroll({ baseSalary: 1234.56 });
  const { id } = await close(EMP, '2026-12', { ...calc, incomeTax: 0 }, { status: 'pending' });
  await expect(as(() => db.query(`UPDATE public.employee_events SET status = 'approved' WHERE id = $1`, [id])))
    .rejects.toThrow(/payroll_closed_only_on_insert/);
  await as(() => db.query(`UPDATE public.employee_events SET status = 'rejected' WHERE id = $1`, [id]));
});
