// @vitest-environment node
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { replayMigrations } from './support/migrationReplay.js';

// Server commands behind the finance and accounting pages: who may run them, what they refuse, and that a
// retry does not post twice. 20261201090000 adds the finance-edit and stored-status checks to sync_expense_cash.
const T = '00000000-0000-4000-8000-0000000000f1';
const ADMIN = '00000000-0000-4000-8000-0000000000f2';
const MEMBER = '00000000-0000-4000-8000-0000000000f3';
const VIEWER = '00000000-0000-4000-8000-0000000000f4';
const OUTSIDER = '00000000-0000-4000-8000-0000000000f5';
const CASH = '00000000-0000-4000-8000-0000000000f6';
const REVENUE = '00000000-0000-4000-8000-0000000000f7';
let db;
let skipped;

const as = async (user) => {
  await db.exec('RESET ROLE');
  await db.query(`SELECT set_config('request.jwt.claim.sub', $1, false)`, [user]);
  await db.exec('SET ROLE authenticated');
};
const asOwner = async () => { await db.exec('RESET ROLE'); };
const one = async (sql, params) => (await db.query(sql, params)).rows[0];

beforeAll(async () => {
  ({ db, skipped } = await replayMigrations());
  await db.query(`SELECT set_config('request.jwt.claim.sub', $1, false)`, [ADMIN]);
  await db.exec(`
    INSERT INTO auth.users (id, email) VALUES ('${ADMIN}', 'a@example.test'), ('${MEMBER}', 'm@example.test'),
      ('${VIEWER}', 'v@example.test'), ('${OUTSIDER}', 'o@example.test');
    ALTER TABLE public.tenants DISABLE TRIGGER USER;
    ALTER TABLE public.tenant_members DISABLE TRIGGER USER;
    INSERT INTO public.tenants (id, name, slug, created_by) VALUES ('${T}', 'Maliyyə', 'maliyye', '${ADMIN}');
    INSERT INTO public.tenant_members (tenant_id, user_id, role) VALUES ('${T}', '${ADMIN}', 'admin'),
      ('${T}', '${MEMBER}', 'member'), ('${T}', '${VIEWER}', 'viewer');
    ALTER TABLE public.tenants ENABLE TRIGGER USER;
    ALTER TABLE public.tenant_members ENABLE TRIGGER USER;
    INSERT INTO public.chart_of_accounts (id, tenant_id, code, name, type) VALUES
      ('${CASH}', '${T}', 'T101', 'Kassa', 'asset'), ('${REVENUE}', '${T}', 'T601', 'Gəlir', 'revenue');
  `);
}, 600000);
afterAll(async () => { await db?.close(); });

it('applies on the replayed repo schema', () => {
  expect(skipped).toEqual([]);
});

describe('manual journal entries', () => {
  const draft = async (debit, credit, date = '2026-11-20') => {
    const { id } = await one(`INSERT INTO public.journal_entries (tenant_id, entry_date, reference) VALUES ($1, $2, 'MJ') RETURNING id`, [T, date]);
    await db.query(`INSERT INTO public.journal_lines (entry_id, account_id, debit, credit, line_no) VALUES
      ($1, $2, $3, 0, 1), ($1, $4, 0, $5, 2)`, [id, CASH, debit, REVENUE, credit]);
    return id;
  };

  it('posts only a balanced entry, and only for accounting editors', async () => {
    await as(ADMIN);
    const unbalanced = await draft(50, 30);
    await expect(db.query('SELECT public.post_manual_journal_entry($1)', [unbalanced])).rejects.toThrow(/not balanced/);
    const balanced = await draft(50, 50);
    await as(MEMBER);
    await expect(draft(10, 10)).rejects.toThrow(/row-level security/);
    await expect(db.query('SELECT public.post_manual_journal_entry($1)', [balanced])).rejects.toThrow('permission_denied');
    await as(ADMIN);
    await db.query('SELECT public.post_manual_journal_entry($1)', [balanced]);
    await db.query('SELECT public.post_manual_journal_entry($1)', [balanced]);
    expect((await one('SELECT posted FROM public.journal_entries WHERE id = $1', [balanced])).posted).toBe(true);
  });

  it('keeps a posted entry unchangeable and reverses it once, with swapped sides', async () => {
    await as(ADMIN);
    const entry = await draft(80, 80);
    await db.query('SELECT public.post_manual_journal_entry($1)', [entry]);
    await expect(db.query(`UPDATE public.journal_lines SET debit = 90 WHERE entry_id = $1 AND line_no = 1`, [entry])).rejects.toThrow();
    await expect(db.query('DELETE FROM public.journal_entries WHERE id = $1', [entry])).rejects.toThrow(/permission denied/);
    await expect(db.query(`SELECT public.reverse_journal_entry($1, 'x')`, [entry])).rejects.toThrow('Ləğv səbəbini daxil edin');
    await as(MEMBER);
    await expect(db.query(`SELECT public.reverse_journal_entry($1, 'Səhv hesab')`, [entry])).rejects.toThrow('permission_denied');
    await as(ADMIN);
    const first = (await one(`SELECT public.reverse_journal_entry($1, 'Səhv hesab') id`, [entry])).id;
    expect((await one(`SELECT public.reverse_journal_entry($1, 'Səhv hesab') id`, [entry])).id).toBe(first);
    const { rows } = await db.query(`SELECT e.posted, l.account_id, l.debit::float d, l.credit::float c FROM public.journal_lines l
      JOIN public.journal_entries e ON e.id = l.entry_id WHERE e.source_type = 'journal_reversal' AND e.source_id = $1 ORDER BY l.line_no`, [entry]);
    expect(rows).toEqual([{ posted: true, account_id: CASH, d: 0, c: 80 }, { posted: true, account_id: REVENUE, d: 80, c: 0 }]);
  });

  it('refuses to reverse an unposted entry and to date an entry in a closed accounting period', async () => {
    await as(ADMIN);
    const unposted = await draft(5, 5);
    await expect(db.query(`SELECT public.reverse_journal_entry($1, 'Səbəb')`, [unposted])).rejects.toThrow(/post edilmiş/);
    await asOwner();
    await db.query(`INSERT INTO public.accounting_periods (tenant_id, name, start_date, end_date, status) VALUES ($1, 'Oktyabr', '2026-10-01', '2026-10-31', 'closed')`, [T]);
    await as(ADMIN);
    await expect(draft(5, 5, '2026-10-10')).rejects.toThrow(/bağlı mühasibat dövrünə/);
  });
});

describe('expense payments', () => {
  let account;
  const expense = async (no, amount, status, date = '2026-11-20') => {
    await asOwner();
    return (await one(`INSERT INTO public.expenses (tenant_id, expense_no, category, amount, status, expense_date)
      VALUES ($1, $2, 'Kirayə', $3, $4, $5) RETURNING id`, [T, no, amount, status, date])).id;
  };
  const sync = (no, status) => db.query(`SELECT public.sync_expense_cash($1, $2, $3) r`, [T, no, status]).then((r) => r.rows[0].r);
  const cashFor = async (no) => {
    await asOwner();
    const { rows } = await db.query(`SELECT direction, amount::float amount, category FROM public.cash_transactions
      WHERE tenant_id = $1 AND reference IN ('EXPENSE:' || $2, 'EXPENSE-REVERSAL:' || $2) ORDER BY direction DESC`, [T, no]);
    return rows;
  };

  beforeAll(async () => {
    await asOwner();
    account = (await one(`INSERT INTO public.cash_accounts (tenant_id, code, name, currency, is_active) VALUES ($1, 'K-T', 'Əsas kassa', 'AZN', true) RETURNING id`, [T])).id;
  });

  it('pays an approved expense once, from finance editors only', async () => {
    const id = await expense('XP-1', 30, 'approved');
    const draft = await expense('XP-2', 30, 'draft');
    await as(MEMBER);
    await expect(db.query('SELECT public.pay_expense($1, $2, $3)', [T, id, account])).rejects.toThrow('permission_denied');
    await as(ADMIN);
    const tx = (await one('SELECT public.pay_expense($1, $2, $3) id', [T, id, account])).id;
    await expect(db.query('SELECT public.pay_expense($1, $2, $3)', [T, id, account])).rejects.toThrow('expense_not_payable');
    await expect(db.query('SELECT public.pay_expense($1, $2, $3)', [T, draft, account])).rejects.toThrow('expense_not_payable');
    await asOwner();
    expect(await one('SELECT status, cash_transaction_id FROM public.expenses WHERE id = $1', [id])).toEqual({ status: 'paid', cash_transaction_id: tx });
    expect(await one('SELECT direction, amount::float amount FROM public.cash_transactions WHERE id = $1', [tx])).toEqual({ direction: 'out', amount: 30 });
  });

  it('lets only finance editors post expense cash', async () => {
    await expense('XS-1', 100, 'approved');
    await as(MEMBER);
    await expect(sync('XS-1', 'approved')).rejects.toThrow('permission_denied');
    await as(VIEWER);
    await expect(sync('XS-1', 'approved')).rejects.toThrow();
    await as(OUTSIDER);
    await expect(sync('XS-1', 'approved')).rejects.toThrow('not_tenant_member');
    expect(await cashFor('XS-1')).toEqual([]);
  });

  it('posts what the stored expense status allows, not what the caller says', async () => {
    await expense('XS-2', 25, 'pending');
    await as(ADMIN);
    await expect(sync('XS-2', 'approved')).rejects.toThrow('expense_status_mismatch');
    await expect(sync('XS-2', 'cancelled')).rejects.toThrow('expense_status_mismatch');
    await expect(sync('XS-2', 'paid')).rejects.toThrow('expense_status_mismatch');
    expect(await cashFor('XS-2')).toEqual([]);
  });

  it('posts an approved expense once and reverses it once on cancellation', async () => {
    await expense('XS-3', 40, 'approved');
    await as(ADMIN);
    expect(await sync('XS-3', 'approved')).toMatchObject({ posted: true, reversed: false });
    await sync('XS-3', 'approved');
    await asOwner();
    await db.query(`UPDATE public.expenses SET status = 'cancelled' WHERE tenant_id = $1 AND expense_no = 'XS-3'`, [T]);
    await as(ADMIN);
    expect(await sync('XS-3', 'cancelled')).toMatchObject({ posted: false, reversed: true });
    expect(await sync('XS-3', 'cancelled')).toMatchObject({ reversed: false });
    expect(await cashFor('XS-3')).toEqual([
      { direction: 'out', amount: 40, category: 'expense' },
      { direction: 'in', amount: 40, category: 'expense_reversal' },
    ]);
  });

  it('accepts a paid expense ("Qəbul edildi") and refuses expenses dated in a locked finance period', async () => {
    await expense('XS-4', 15, 'paid');
    await as(ADMIN);
    expect(await sync('XS-4', 'accepted')).toMatchObject({ posted: true });
    await asOwner();
    await db.query(`INSERT INTO public.accounting_period_locks (tenant_id, period_start, period_end, status) VALUES ($1, '2026-09-01', '2026-09-30', 'locked')`, [T]);
    await expect(expense('XS-5', 15, 'approved', '2026-09-10')).rejects.toThrow('accounting_period_locked');
  });
});
