// @vitest-environment node
import { afterAll, beforeAll, expect, it } from 'vitest';
import { replayMigrations } from './support/migrationReplay.js';

// 20261226120000/100: job roles get only their own modules, and salaries, cash and the ledger are closed by RLS,
// not just hidden in the menu.
const T = '00000000-0000-4000-8000-0000000004a1';
const OTHER = '00000000-0000-4000-8000-0000000004a2';
const user = (n) => `00000000-0000-4000-8000-0000000004b${n}`;
const USERS = { admin: user(1), seller: user(2), cashier: user(3), storekeeper: user(4), accountant: user(5), member: user(6), viewer: user(7) };
const OUTSIDER = user(8);
const ORDER = '00000000-0000-4000-8000-0000000004c1';
const CASH = '00000000-0000-4000-8000-0000000004c2';
const CUSTOMER = '00000000-0000-4000-8000-0000000004c3';
const ENTRY = '00000000-0000-4000-8000-0000000004c4';
const GL = '00000000-0000-4000-8000-0000000004c5';
let db;
let skipped;

const as = async (id) => {
  await db.exec('RESET ROLE');
  await db.query(`SELECT set_config('request.jwt.claim.sub', $1, false)`, [id]);
  await db.exec('SET ROLE authenticated');
};
const rows = async (sql, params) => (await db.query(sql, params)).rows;
const count = async (table) => Number((await rows(`SELECT count(*) AS n FROM public.${table}`))[0].n);
const failure = async (sql, params) => {
  await db.exec('SAVEPOINT s');
  try { await db.query(sql, params); await db.exec('ROLLBACK TO SAVEPOINT s'); return null; } catch (error) {
    await db.exec('ROLLBACK TO SAVEPOINT s'); return error.message;
  }
};
const visible = async (role) => {
  await as(USERS[role] || role);
  const result = {};
  for (const table of ['employees', 'employee_events', 'journal_entries', 'journal_lines', 'expenses', 'cash_transactions', 'audit_events', 'tenant_collection_records']) result[table] = await count(table);
  return result;
};

beforeAll(async () => {
  ({ db, skipped } = await replayMigrations());
  const all = [...Object.values(USERS), OUTSIDER];
  await db.exec(`SET session_replication_role = replica;
    INSERT INTO auth.users (id, email) VALUES ${all.map((id, i) => `('${id}', 'u${i}@example.test')`).join(',')};
    INSERT INTO public.tenants (id, name, slug, created_by) VALUES ('${T}', 'Rol', 'rol', '${USERS.admin}'), ('${OTHER}', 'Başqa', 'basqa', '${OUTSIDER}');
    INSERT INTO public.tenant_members (tenant_id, user_id, role) VALUES
      ${Object.entries(USERS).map(([role, id]) => `('${T}', '${id}', '${role}')`).join(',')}, ('${OTHER}', '${OUTSIDER}', 'admin');
    INSERT INTO public.employees (tenant_id, record_key, full_name, department, salary, user_id) VALUES
      ('${T}', 'E1', 'Satıcı Bir', 'Satış', 900, '${USERS.seller}'), ('${T}', 'E2', 'Mühasib İki', 'Maliyyə', 1500, NULL);
    INSERT INTO public.employee_events (tenant_id, employee_id, event_type, status, amount, created_by)
      SELECT '${T}', id, 'payroll', 'approved', 100, '${USERS.admin}' FROM public.employees WHERE tenant_id = '${T}' AND record_key = 'E2';
    INSERT INTO public.customers (id, tenant_id, name, created_by) VALUES ('${CUSTOMER}', '${T}', 'Alıcı', '${USERS.admin}');
    INSERT INTO public.cash_accounts (id, tenant_id, code, name, currency, is_active) VALUES ('${CASH}', '${T}', 'K1', 'Əsas kassa', 'AZN', true);
    INSERT INTO public.orders (id, tenant_id, order_no, customer_id, total, currency, created_by) VALUES ('${ORDER}', '${T}', 'S-1', '${CUSTOMER}', 100, 'AZN', '${USERS.admin}');
    INSERT INTO public.cash_transactions (tenant_id, account_id, direction, amount, currency, category, customer_id, occurred_at, created_by) VALUES
      ('${T}', '${CASH}', 'in', 10, 'AZN', 'sales_payment', '${CUSTOMER}', '2026-12-01', '${USERS.admin}'),
      ('${T}', '${CASH}', 'out', 700, 'AZN', 'payroll', NULL, '2026-12-01', '${USERS.admin}');
    INSERT INTO public.expenses (tenant_id, expense_no, category, amount, expense_date, status, created_by) VALUES ('${T}', 'X-1', 'salary', 700, '2026-12-01', 'pending', '${USERS.admin}');
    INSERT INTO public.chart_of_accounts (id, tenant_id, code, name, type) VALUES ('${GL}', '${T}', '6100', 'Əməkhaqqı', 'expense');
    INSERT INTO public.journal_entries (id, tenant_id, entry_date, description, posted, created_by) VALUES ('${ENTRY}', '${T}', '2026-12-01', 'Maaş', true, '${USERS.admin}');
    INSERT INTO public.journal_lines (entry_id, account_id, debit, credit) VALUES ('${ENTRY}', '${GL}', 700, 0);
    INSERT INTO public.audit_events (id, tenant_id, actor_id, module, action, detail) VALUES
      ('a1', '${T}', '${USERS.admin}', 'hr', 'payroll_paid', 'x'), ('a2', '${T}', '${USERS.admin}', 'finance', 'expense_created', 'x'), ('a3', '${T}', '${USERS.admin}', 'sales', 'create', 'x');
    INSERT INTO public.tenant_collection_records (tenant_id, collection, record_key, data) VALUES ('${T}', 'employees', 'E1', '{"salary": 900}');
    SET session_replication_role = origin;`);
  await db.exec('BEGIN');
}, 600000);
afterAll(async () => { await db?.close(); });

it('applies on the replayed repo schema', () => { expect(skipped).toEqual([]); });

it('gives each job role only its own modules', async () => {
  await db.exec('RESET ROLE');
  const granted = await rows(`SELECT role::text AS role, array_agg(module ORDER BY module) FILTER (WHERE can_edit) AS edit,
    array_agg(module ORDER BY module) FILTER (WHERE NOT can_edit) AS view FROM public.role_permissions
    WHERE role::text IN ('seller','cashier','storekeeper') GROUP BY 1`);
  const byRole = Object.fromEntries(granted.map((row) => [row.role, row]));
  expect(byRole.seller.edit).toEqual(['contracts', 'crm', 'messages', 'notifications', 'sales', 'support']);
  expect(byRole.cashier.edit).toEqual(['credits', 'finance', 'invoices', 'messages', 'notifications', 'receivables', 'support']);
  expect(byRole.storekeeper.edit).toEqual(['deliveries', 'messages', 'notifications', 'support', 'warehouse']);
  for (const row of granted) for (const module of ['hr', 'accounting', 'settings', 'assistant', 'insights', 'platform', 'api']) {
    expect([...row.edit, ...row.view], `${row.role} ${module}`).not.toContain(module);
  }
});

it('closes salaries, the ledger and other cash movements for sellers and storekeepers', async () => {
  // The seller still sees their own card and the customers' payments.
  expect(await visible('seller')).toEqual({ employees: 1, employee_events: 0, journal_entries: 0, journal_lines: 0, expenses: 0, cash_transactions: 1, audit_events: 1, tenant_collection_records: 0 });
  expect(await visible('storekeeper')).toEqual({ employees: 0, employee_events: 0, journal_entries: 0, journal_lines: 0, expenses: 0, cash_transactions: 1, audit_events: 1, tenant_collection_records: 0 });
});

it('shows cash to the cashier without salaries, and everything of the books to the accountant', async () => {
  expect(await visible('cashier')).toMatchObject({ employees: 0, employee_events: 0, journal_entries: 0, journal_lines: 0, expenses: 1, cash_transactions: 2, audit_events: 2 });
  expect(await visible('accountant')).toMatchObject({ employees: 2, employee_events: 1, journal_entries: 1, journal_lines: 1, expenses: 1, cash_transactions: 2, audit_events: 3 });
});

it('keeps what the existing roles could read, inside their own company', async () => {
  const full = { employees: 2, employee_events: 1, journal_entries: 1, journal_lines: 1, expenses: 1, cash_transactions: 2, audit_events: 3 };
  for (const role of ['admin', 'member', 'viewer']) expect(await visible(role), role).toMatchObject(full);
  expect(Object.values(await visible(OUTSIDER)).every((n) => n === 0)).toBe(true);
});

it('lists employee names without salaries for every member, and nothing for outsiders', async () => {
  await as(USERS.storekeeper);
  const names = await rows('SELECT * FROM public.employee_directory($1)', [T]);
  expect(names.map((row) => row.full_name).sort()).toEqual(['Mühasib İki', 'Satıcı Bir']);
  expect(Object.keys(names[0]).sort()).toEqual(['department', 'full_name', 'id', 'position', 'record_key', 'user_id']);
  await as(OUTSIDER);
  expect(await rows('SELECT * FROM public.employee_directory($1)', [T])).toEqual([]);
});

it('lets sales and cash roles take an order payment, and refuses the storekeeper', async () => {
  const pay = (id) => as(id).then(() => failure('SELECT public.register_order_payment($1, 10, $2)', [ORDER, CASH]));
  expect(await pay(USERS.storekeeper)).toMatch(/permission_denied/);
  for (const role of ['seller', 'cashier', 'accountant', 'member']) expect(await pay(USERS[role]) || '', role).not.toMatch(/permission_denied/);
});

it('lets a seller start a credit sale but not take later credit payments', async () => {
  const missing = '00000000-0000-4000-8000-0000000004ff';
  const start = 'SELECT public.start_credit_contract($1, $2, current_date)';
  await as(USERS.seller);
  expect(await failure(start, [T, missing])).toMatch(/credit_not_found/);
  expect(await failure('SELECT public.restructure_credit_contract($1, $2, 6, current_date, $3)', [T, missing, 'x'])).not.toBeNull();
  await as(USERS.storekeeper);
  expect(await failure(start, [T, missing])).toMatch(/permission_denied/);
});

it('closes the trial balance for roles without the books', async () => {
  const sql = `SELECT * FROM public.trial_balance($1, '2026-01-01', '2026-12-31')`;
  await as(USERS.seller);
  expect(await rows(sql, [T])).toEqual([]);
  await as(USERS.accountant);
  expect(await rows(sql, [T])).toHaveLength(1);
});

it('does not let a job role change members, invites or the permission matrix', async () => {
  for (const role of ['seller', 'cashier', 'storekeeper', 'accountant']) {
    await as(USERS[role]);
    expect(await rows(`UPDATE public.tenant_members SET role = 'admin' WHERE user_id = $1 RETURNING id`, [USERS[role]]), role).toEqual([]);
    expect(await failure(`SELECT * FROM public.create_tenant_invite($1, 'x@example.test', 'admin')`, [T])).toMatch(/forbidden/);
    expect(await failure(`SELECT public.set_role_permission('seller', 'hr', true, true)`)).not.toBeNull();
  }
});
