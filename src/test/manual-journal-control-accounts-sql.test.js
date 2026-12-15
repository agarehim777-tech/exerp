// @vitest-environment node
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { replayMigrations } from './support/migrationReplay.js';

// 20261215090000: manual journal entries cannot touch the accounts the nightly ledger reconciliation compares
// with their registers (cash, 1200, 2050, 2200, 2300); clients cannot write journal rows directly; only manual
// entries are reversed from the journal; and a manual draft is deleted through a command.
const T = '00000000-0000-4000-8000-0000000001a1';
const ADMIN = '00000000-0000-4000-8000-0000000001a2';
const MEMBER = '00000000-0000-4000-8000-0000000001a3';
const OUTSIDER = '00000000-0000-4000-8000-0000000001a4';
const A = {
  cash: '00000000-0000-4000-8000-0000000001b1',
  bank: '00000000-0000-4000-8000-0000000001b2',
  receivables: '00000000-0000-4000-8000-0000000001b3',
  inventory: '00000000-0000-4000-8000-0000000001b4',
  payables: '00000000-0000-4000-8000-0000000001b5',
  advances: '00000000-0000-4000-8000-0000000001b6',
  extraCash: '00000000-0000-4000-8000-0000000001b7',
  expense: '00000000-0000-4000-8000-0000000001b8',
  capital: '00000000-0000-4000-8000-0000000001b9',
};
let db;
let skipped;

const as = async (user) => {
  await db.exec('RESET ROLE');
  await db.query(`SELECT set_config('request.jwt.claim.sub', $1, false)`, [user]);
  await db.exec('SET ROLE authenticated');
};
const asOwner = async () => { await db.exec('RESET ROLE'); };
const one = async (sql, params) => (await db.query(sql, params)).rows[0];
const create = (debitAccount, creditAccount, amount = 10, debitAmount = amount) => db.query(
  `SELECT public.create_manual_journal_entry($1, '2026-12-10', 'MJ', 'Test', $2::jsonb) id`,
  [T, JSON.stringify([{ account_id: debitAccount, debit: debitAmount, credit: 0 }, { account_id: creditAccount, debit: 0, credit: amount }])],
).then((r) => r.rows[0].id);
// An entry written the way older code or a system posting left it, bypassing the commands.
const legacyEntry = async (source, debitAccount, creditAccount, posted) => {
  await asOwner();
  await db.exec('SET session_replication_role = replica');
  const { id } = await one(`INSERT INTO public.journal_entries (tenant_id, entry_date, reference, source_type, posted)
    VALUES ($1, '2026-12-01', 'OLD', $2, $3) RETURNING id`, [T, source, posted]);
  await db.query(`INSERT INTO public.journal_lines (entry_id, account_id, debit, credit, line_no) VALUES ($1, $2, 25, 0, 1), ($1, $3, 0, 25, 2)`,
    [id, debitAccount, creditAccount]);
  await db.exec('SET session_replication_role = origin');
  return id;
};

beforeAll(async () => {
  ({ db, skipped } = await replayMigrations());
  await db.query(`SELECT set_config('request.jwt.claim.sub', $1, false)`, [ADMIN]);
  await db.exec(`
    INSERT INTO auth.users (id, email) VALUES ('${ADMIN}', 'a@example.test'), ('${MEMBER}', 'm@example.test'), ('${OUTSIDER}', 'o@example.test');
    ALTER TABLE public.tenants DISABLE TRIGGER USER;
    ALTER TABLE public.tenant_members DISABLE TRIGGER USER;
    INSERT INTO public.tenants (id, name, slug, created_by) VALUES ('${T}', 'Jurnal', 'jurnal', '${ADMIN}');
    INSERT INTO public.tenant_members (tenant_id, user_id, role) VALUES ('${T}', '${ADMIN}', 'admin'), ('${T}', '${MEMBER}', 'member');
    ALTER TABLE public.tenants ENABLE TRIGGER USER;
    ALTER TABLE public.tenant_members ENABLE TRIGGER USER;
    INSERT INTO public.chart_of_accounts (id, tenant_id, code, name, type) VALUES
      ('${A.cash}', '${T}', '1000', 'Kassa', 'asset'), ('${A.bank}', '${T}', '1010', 'Bank', 'asset'),
      ('${A.receivables}', '${T}', '1200', 'Debitorlar', 'asset'), ('${A.inventory}', '${T}', '2050', 'Mal ehtiyatları', 'asset'),
      ('${A.payables}', '${T}', '2200', 'Təchizatçılar', 'liability'), ('${A.advances}', '${T}', '2300', 'Avanslar', 'liability'),
      ('${A.extraCash}', '${T}', '1025', 'Valyuta kassası', 'asset'),
      ('${A.expense}', '${T}', '6000', 'Digər xərclər', 'expense'), ('${A.capital}', '${T}', '3000', 'Kapital', 'equity');
    INSERT INTO public.cash_accounts (tenant_id, code, name, currency, is_active, gl_account_id)
      VALUES ('${T}', 'USD', 'Valyuta kassası', 'USD', true, '${A.extraCash}');
  `);
  await db.exec('BEGIN');
}, 600000);
afterAll(async () => { await db?.close(); });

it('applies on the replayed repo schema', () => {
  expect(skipped).toEqual([]);
});

describe('manual journal entries', () => {
  it('refuses every control account, including a cash account mapped to another code', async () => {
    await as(ADMIN);
    for (const account of [A.cash, A.bank, A.receivables, A.inventory, A.payables, A.advances, A.extraCash]) {
      await db.exec('SAVEPOINT s');
      await expect(create(A.expense, account)).rejects.toThrow(/əl ilə jurnal yazılışı edilə bilməz/);
      await db.exec('ROLLBACK TO SAVEPOINT s');
      await db.exec('SAVEPOINT s');
      await expect(create(account, A.capital)).rejects.toThrow(/əl ilə jurnal yazılışı edilə bilməz/);
      await db.exec('ROLLBACK TO SAVEPOINT s');
    }
    const id = await create(A.expense, A.capital, 40);
    await db.query('SELECT public.post_manual_journal_entry($1)', [id]);
    expect((await one('SELECT posted, source_type FROM public.journal_entries WHERE id = $1', [id]))).toEqual({ posted: true, source_type: 'manual' });
  });

  it('refuses negative amounts', async () => {
    await as(ADMIN);
    await db.exec('SAVEPOINT s');
    await expect(db.query(`SELECT public.create_manual_journal_entry($1, '2026-12-10', 'NEG', NULL, $2::jsonb)`, [T, JSON.stringify([
      { account_id: A.expense, debit: 30, credit: 0 }, { account_id: A.capital, debit: -10, credit: 0 }, { account_id: A.capital, debit: 0, credit: 20 },
    ])])).rejects.toThrow(/mənfi ola bilməz/);
    await db.exec('ROLLBACK TO SAVEPOINT s');
  });

  it('lists the control accounts for the form, and nothing for an outsider', async () => {
    await as(ADMIN);
    const { rows } = await db.query('SELECT public.manual_journal_control_accounts($1) id', [T]);
    expect(rows.map((r) => r.id).sort()).toEqual([A.cash, A.bank, A.receivables, A.inventory, A.payables, A.advances, A.extraCash].sort());
    await as(OUTSIDER);
    expect((await db.query('SELECT public.manual_journal_control_accounts($1) id', [T])).rows).toEqual([]);
  });
});

describe('direct writes and older entries', () => {
  it('refuses direct journal writes from a signed-in admin', async () => {
    await as(ADMIN);
    await db.exec('SAVEPOINT s');
    await expect(db.query(`INSERT INTO public.journal_entries (tenant_id, entry_date, reference) VALUES ($1, '2026-12-10', 'X')`, [T]))
      .rejects.toThrow(/permission denied/);
    await db.exec('ROLLBACK TO SAVEPOINT s');
    const draft = await create(A.expense, A.capital, 5);
    await db.exec('SAVEPOINT s');
    await expect(db.query('INSERT INTO public.journal_lines (entry_id, account_id, debit, credit, line_no) VALUES ($1, $2, 1, 0, 9)', [draft, A.receivables]))
      .rejects.toThrow(/permission denied/);
    await db.exec('ROLLBACK TO SAVEPOINT s');
    await db.exec('SAVEPOINT s');
    await expect(db.query('UPDATE public.journal_entries SET posted = true WHERE id = $1', [draft])).rejects.toThrow(/permission denied/);
    await db.exec('ROLLBACK TO SAVEPOINT s');
  });

  it('will not post an older draft on a control account, and deletes it on request', async () => {
    const draft = await legacyEntry('manual', A.receivables, A.capital, false);
    await as(ADMIN);
    await db.exec('SAVEPOINT s');
    await expect(db.query('SELECT public.post_manual_journal_entry($1)', [draft])).rejects.toThrow(/əl ilə jurnal yazılışı edilə bilməz/);
    await db.exec('ROLLBACK TO SAVEPOINT s');
    await as(MEMBER);
    await db.exec('SAVEPOINT s');
    await expect(db.query('SELECT public.delete_manual_journal_draft($1)', [draft])).rejects.toThrow('permission_denied');
    await db.exec('ROLLBACK TO SAVEPOINT s');
    await as(ADMIN);
    await db.query('SELECT public.delete_manual_journal_draft($1)', [draft]);
    await asOwner();
    expect((await one('SELECT count(*)::int n FROM public.journal_lines WHERE entry_id = $1', [draft])).n).toBe(0);
    expect((await one('SELECT count(*)::int n FROM public.journal_entries WHERE id = $1', [draft])).n).toBe(0);
  });

  it('will not delete a posted entry or a system draft', async () => {
    await as(ADMIN);
    const posted = await create(A.expense, A.capital, 7);
    await db.query('SELECT public.post_manual_journal_entry($1)', [posted]);
    await db.exec('SAVEPOINT s');
    await expect(db.query('SELECT public.delete_manual_journal_draft($1)', [posted])).rejects.toThrow(/silinə bilməz/);
    await db.exec('ROLLBACK TO SAVEPOINT s');
    const systemDraft = await legacyEntry('sales_invoice', A.receivables, A.capital, false);
    await as(ADMIN);
    await db.exec('SAVEPOINT s');
    await expect(db.query('SELECT public.delete_manual_journal_draft($1)', [systemDraft])).rejects.toThrow(/Yalnız əl ilə/);
    await db.exec('ROLLBACK TO SAVEPOINT s');
    await db.exec('SAVEPOINT s');
    await expect(db.query('SELECT public.post_manual_journal_entry($1)', [systemDraft])).rejects.toThrow(/Yalnız əl ilə/);
    await db.exec('ROLLBACK TO SAVEPOINT s');
  });

  it('reverses an older manual entry on a control account, but not a system posting', async () => {
    const oldManual = await legacyEntry('manual', A.receivables, A.capital, true);
    const system = await legacyEntry('sales_invoice', A.receivables, A.capital, true);
    await as(ADMIN);
    await db.exec('SAVEPOINT s');
    await expect(db.query(`SELECT public.reverse_journal_entry($1, 'Səhv yazılış')`, [system])).rejects.toThrow(/sənədi ləğv edin/);
    await db.exec('ROLLBACK TO SAVEPOINT s');
    const reversal = (await one(`SELECT public.reverse_journal_entry($1, 'Səhv yazılış') id`, [oldManual])).id;
    await asOwner();
    const { rows } = await db.query('SELECT account_id, debit::float d, credit::float c FROM public.journal_lines WHERE entry_id = $1 ORDER BY line_no', [reversal]);
    expect(rows).toEqual([{ account_id: A.receivables, d: 0, c: 25 }, { account_id: A.capital, d: 25, c: 0 }]);
  });
});
