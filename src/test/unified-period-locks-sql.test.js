// @vitest-environment node
import { afterAll, beforeAll, expect, it } from 'vitest';
import { replayMigrations } from './support/migrationReplay.js';

// 20261201100000: a month closed on the Mühasibat page (accounting_periods) or on the Maliyyə panel
// (accounting_period_locks) is closed for journals, invoices, cash and expenses alike.
const T = '00000000-0000-4000-8000-0000000000e1';
const ADMIN = '00000000-0000-4000-8000-0000000000e2';
const MEMBER = '00000000-0000-4000-8000-0000000000e3';
const CASH = '00000000-0000-4000-8000-0000000000e4';
const REVENUE = '00000000-0000-4000-8000-0000000000e5';
const ACCOUNT = '00000000-0000-4000-8000-0000000000e6';
let db;
let skipped;
let seq = 0;

const as = async (user) => {
  await db.exec('RESET ROLE');
  await db.query(`SELECT set_config('request.jwt.claim.sub', $1, false)`, [user]);
  await db.exec('SET ROLE authenticated');
};
const journal = async (date) => {
  const { id } = (await db.query(`INSERT INTO public.journal_entries (tenant_id, entry_date, reference) VALUES ($1, $2, 'PL') RETURNING id`, [T, date])).rows[0];
  await db.query(`INSERT INTO public.journal_lines (entry_id, account_id, debit, credit, line_no) VALUES ($1, $2, 5, 0, 1), ($1, $3, 0, 5, 2)`, [id, CASH, REVENUE]);
  return id;
};
const cash = (date) => db.query(`SELECT public.post_manual_cash_transaction($1, $2, $3, 'in', 5, 'digər', NULL, NULL, NULL, $4)`,
  [T, `PL-${(seq += 1)}`, ACCOUNT, date]);
const expense = (date) => db.query(`INSERT INTO public.expenses (tenant_id, expense_no, category, amount, status, expense_date)
  VALUES ($1, $2, 'Kirayə', 5, 'draft', $3)`, [T, `PLX-${(seq += 1)}`, date]);
// The page writes accounting_periods directly under its admin-only policy (checked below); the replay has no
// auth schema grant for that table's audit trigger, so the rows are written here as the table owner.
const closeOnAccountingPage = async (name, start, end) => {
  await db.exec('RESET ROLE');
  const { id } = (await db.query(`INSERT INTO public.accounting_periods (tenant_id, name, start_date, end_date, status)
    VALUES ($1, $2, $3, $4, 'closed') RETURNING id`, [T, name, start, end])).rows[0];
  await db.exec('SET ROLE authenticated');
  return id;
};
const lockOnFinancePanel = (start, end) => db.query(`SELECT public.lock_accounting_period($1, $2, $3, 'Ay bağlandı')`, [T, start, end]);

beforeAll(async () => {
  ({ db, skipped } = await replayMigrations());
  await db.query(`SELECT set_config('request.jwt.claim.sub', $1, false)`, [ADMIN]);
  await db.exec(`
    INSERT INTO auth.users (id, email) VALUES ('${ADMIN}', 'a@example.test'), ('${MEMBER}', 'm@example.test');
    ALTER TABLE public.tenants DISABLE TRIGGER USER;
    ALTER TABLE public.tenant_members DISABLE TRIGGER USER;
    INSERT INTO public.tenants (id, name, slug, created_by) VALUES ('${T}', 'Dövr', 'dovr', '${ADMIN}');
    INSERT INTO public.tenant_members (tenant_id, user_id, role) VALUES ('${T}', '${ADMIN}', 'admin'), ('${T}', '${MEMBER}', 'member');
    ALTER TABLE public.tenants ENABLE TRIGGER USER;
    ALTER TABLE public.tenant_members ENABLE TRIGGER USER;
    INSERT INTO public.chart_of_accounts (id, tenant_id, code, name, type) VALUES
      ('${CASH}', '${T}', 'P101', 'Kassa', 'asset'), ('${REVENUE}', '${T}', 'P601', 'Gəlir', 'revenue');
    INSERT INTO public.cash_accounts (id, tenant_id, code, name, currency, is_active) VALUES ('${ACCOUNT}', '${T}', 'PK', 'Kassa', 'AZN', true);
  `);
}, 600000);
afterAll(async () => { await db?.close(); });

it('applies on the replayed repo schema and keeps the shared check server-side', async () => {
  expect(skipped).toEqual([]);
  const { rows } = await db.query(`SELECT has_function_privilege('authenticated', 'private.accounting_date_locked(uuid,date)', 'EXECUTE') a`);
  expect(rows[0].a).toBe(false);
});

it('a month closed on the Mühasibat page also stops cash and expenses', async () => {
  await as(ADMIN);
  await closeOnAccountingPage('Oktyabr', '2026-10-01', '2026-10-31');
  await expect(journal('2026-10-15')).rejects.toThrow(/bağlı mühasibat dövrünə/);
  await expect(cash('2026-10-15')).rejects.toThrow('accounting_period_locked');
  await expect(expense('2026-10-15')).rejects.toThrow('accounting_period_locked');
  await cash('2026-11-02');
  await expense('2026-11-02');
});

it('a month locked on the Maliyyə panel also stops journal entries', async () => {
  await as(ADMIN);
  await lockOnFinancePanel('2026-09-01', '2026-09-30');
  await expect(journal('2026-09-10')).rejects.toThrow(/bağlı mühasibat dövrünə/);
  await expect(cash('2026-09-10')).rejects.toThrow('accounting_period_locked');
  await journal('2026-11-03');
});

it('reopening on one page does not reopen a month the other keeps closed', async () => {
  await as(ADMIN);
  const august = await closeOnAccountingPage('Avqust', '2026-08-01', '2026-08-31');
  await lockOnFinancePanel('2026-08-01', '2026-08-31');
  await db.exec('RESET ROLE');
  await db.query(`UPDATE public.accounting_periods SET status = 'open' WHERE id = $1`, [august]);
  await as(ADMIN);
  await expect(cash('2026-08-20')).rejects.toThrow('accounting_period_locked');
  await expect(journal('2026-08-20')).rejects.toThrow(/bağlı mühasibat dövrünə/);
  // Both reopened: the month takes postings again.
  await db.exec('RESET ROLE');
  await db.query(`UPDATE public.accounting_period_locks SET status = 'reopened' WHERE tenant_id = $1 AND period_start = '2026-08-01'`, [T]);
  await as(ADMIN);
  await cash('2026-08-20');
  await journal('2026-08-20');
});

it('lets only company admins close a month on either page', async () => {
  await db.exec('RESET ROLE');
  const { rows } = await db.query(`SELECT cmd, qual, with_check FROM pg_policies WHERE tablename = 'accounting_periods' AND cmd <> 'SELECT'`);
  expect(rows.length).toBeGreaterThan(0);
  for (const row of rows) expect(`${row.qual} ${row.with_check}`).toMatch(/is_tenant_admin/);
  await as(MEMBER);
  await expect(db.query(`SELECT public.lock_accounting_period($1, '2026-07-01', '2026-07-31')`, [T])).rejects.toThrow('permission_denied');
});
