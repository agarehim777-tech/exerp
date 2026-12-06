// @vitest-environment node
import { afterAll, beforeAll, expect, it } from 'vitest';
import { replayMigrations } from './support/migrationReplay.js';

// 20261206090000: Hesabatlar's "Əməliyyat xərci", net result and monthly trend count approved, paid and
// refund-pending expenses, like the ledger; drafts and pending ones come back apart as pending_expense.
const TENANT = '00000000-0000-4000-8000-0000000000e1';
const ADMIN = '00000000-0000-4000-8000-0000000000e2';

let db;
let skipped;
const seed = (sql) => db.exec(`SET session_replication_role = replica; ${sql}; SET session_replication_role = origin;`);
const call = async (sql, params) => (await db.query(sql, params)).rows[0].result;
const expense = (no, amount, status) => `INSERT INTO public.expenses (tenant_id, expense_no, category, amount, status, expense_date, created_by)
  VALUES ('${TENANT}', '${no}', 'icarə', ${amount}, '${status}', current_date, '${ADMIN}')`;

beforeAll(async () => {
  ({ db, skipped } = await replayMigrations());
  await seed(`INSERT INTO auth.users (id, email) VALUES ('${ADMIN}', 'exp@example.test');
    INSERT INTO public.tenants (id, name, slug, created_by) VALUES ('${TENANT}', 'Xərc', 'xerc-r', '${ADMIN}');
    INSERT INTO public.tenant_members (tenant_id, user_id, role) VALUES ('${TENANT}', '${ADMIN}', 'admin');
    ${expense('E1', 100, 'approved')}; ${expense('E2', 200, 'paid')}; ${expense('E3', 40, 'pending')}; ${expense('E4', 8, 'draft')};
    ${expense('E5', 1000, 'cancelled')}; ${expense('E6', 2000, 'rejected')}`);
  await db.query(`SELECT set_config('request.jwt.claim.sub', $1, false)`, [ADMIN]);
}, 600000);
afterAll(async () => { await db?.close(); });

it('applies on the replayed repo schema', () => {
  expect(skipped).toEqual([]);
});

it('counts approved and paid expenses and lists pending ones apart', async () => {
  const totals = await call('SELECT public.report_totals($1, NULL, NULL) AS result', [TENANT]);
  expect(Number(totals.operating_expense)).toBe(300);
  expect(Number(totals.pending_expense)).toBe(48);
});

it('draws the same expenses in the monthly trend', async () => {
  const trend = await call('SELECT public.report_monthly_trend($1, current_date, 1) AS result', [TENANT]);
  expect(Number(trend.at(-1).expense)).toBe(300);
});
