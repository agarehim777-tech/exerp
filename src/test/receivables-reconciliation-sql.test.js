// @vitest-environment node
import { afterAll, beforeAll, expect, it } from 'vitest';
import { replayMigrations } from './support/migrationReplay.js';

// 20261209120000: the daily ledger check compares 1200 with what customers owe on delivered orders, credits
// without an order and posted invoices without an order. 1200 was never checked before.
const FILE = '20261209120000_receivables_reconciliation.sql';
const TENANT = '00000000-0000-4000-8000-0000000001a1';
const ADMIN = '00000000-0000-4000-8000-0000000001a2';
const CASH = '00000000-0000-4000-8000-0000000001a3';
const CUSTOMER = '00000000-0000-4000-8000-0000000001a4';

let db;
let skipped;
const one = async (sql, params) => (await db.query(sql, params)).rows[0];
const seed = (sql) => db.exec(`SET session_replication_role = replica; ${sql}; SET session_replication_role = origin;`);
const check = async (key) => (await one('SELECT private.ledger_reconciliation($1) AS r', [TENANT])).r
  .find((item) => item.key === key);
const cash = async (category, referenceId, amount, { direction = 'in', reversalOf = null, reference = null } = {}) =>
  (await one(`INSERT INTO public.cash_transactions (tenant_id, account_id, direction, amount, currency, category,
      reference_id, reference, reversal_of, created_by) VALUES ($1, $2, $3, $4, 'AZN', $5, $6, $7, $8, $9) RETURNING id`,
  [TENANT, CASH, direction, amount, category, referenceId, reference, reversalOf, ADMIN])).id;
const lines = (rows) => `jsonb_build_array(${rows.map(([code, d, c]) =>
  `jsonb_build_object('account_id', private.ledger_account('${TENANT}', '${code}'), 'debit', ${d}, 'credit', ${c})`).join(', ')})`;

beforeAll(async () => {
  ({ db, skipped } = await replayMigrations());
  await seed(`
    INSERT INTO auth.users (id, email) VALUES ('${ADMIN}', 'receivables@example.test');
    INSERT INTO public.tenants (id, name, slug, created_by) VALUES ('${TENANT}', 'Debitor', 'debitor', '${ADMIN}');
    INSERT INTO public.tenant_members (tenant_id, user_id, role) VALUES ('${TENANT}', '${ADMIN}', 'admin');
    INSERT INTO public.customers (id, tenant_id, name, created_by) VALUES ('${CUSTOMER}', '${TENANT}', 'Müştəri', '${ADMIN}');
    INSERT INTO public.chart_of_accounts (tenant_id, code, name, type) VALUES ('${TENANT}', '4000', 'Satış gəliri', 'revenue')`);
  await db.query(`SELECT set_config('request.jwt.claim.sub', $1, false)`, [ADMIN]);
  await db.query(`INSERT INTO public.cash_accounts (id, tenant_id, code, name, currency, type, opening_balance, is_active)
    VALUES ($1, $2, 'K', 'Kassa', 'AZN', 'cash', 0, true)`, [CASH, TENANT]);
}, 600000);
afterAll(async () => { await db?.close(); });

it('applies on the replayed repo schema', () => {
  expect(skipped.map((row) => row.file)).not.toContain(FILE);
});

it('starts at zero and lists the check after the advances check', async () => {
  const all = (await one('SELECT private.ledger_reconciliation($1) AS r', [TENANT])).r.map((item) => item.key);
  expect(all).toEqual(['cash', 'inventory', 'balance', 'entries', 'advances', 'receivables', 'payables', 'fixed_assets']);
  expect(await check('receivables')).toMatchObject({ register: 0, ledger: 0, ok: true });
});

it('matches a delivered credit order, a credit without an order and an invoice without an order', async () => {
  // Order of 300: 50 down payment and a 105 instalment (100 principal + 5 penalty) before delivery, 20 after
  // delivery that is then reversed. Owed: 300 − 50 − 100 = 150.
  const order = crypto.randomUUID();
  const credit = crypto.randomUUID();
  const payment = crypto.randomUUID();
  await seed(`
    INSERT INTO public.orders (id, tenant_id, order_no, status, total, subtotal, paid_amount, customer_id, created_by)
      VALUES ('${order}', '${TENANT}', 'SF-D1', 'confirmed', 300, 300, 50, '${CUSTOMER}', '${ADMIN}');
    INSERT INTO public.credit_contracts (id, tenant_id, customer_id, order_id, contract_no, principal, initial_payment, term_months, start_date, status, created_by)
      VALUES ('${credit}', '${TENANT}', '${CUSTOMER}', '${order}', 'KR-D1', 250, 50, 3, current_date - 30, 'active', '${ADMIN}');
    INSERT INTO public.credit_payments (id, tenant_id, credit_id, receipt_no, amount, principal_amount, penalty_amount, unallocated_amount, paid_at, created_by)
      VALUES ('${payment}', '${TENANT}', '${credit}', 'QB-D1', 105, 100, 5, 0, now(), '${ADMIN}')`);
  await cash('sales_payment', order, 50);
  await cash('credit_payment', payment, 105);
  const delivery = (await one(`SELECT private.post_ledger_lines($1, current_date, 'SF-D1', 'Satış', 'sales_order_delivery', $2,
    ${lines([['1200', 300, 0], ['4000', 0, 300], ['2300', 50, 0], ['1200', 0, 50]])}) AS id`, [TENANT, order])).id;
  await db.query(`INSERT INTO public.order_accounting_events (tenant_id, order_id, event_type, journal_entry_id, amount, cogs, created_by)
    VALUES ($1, $2, 'delivery', $3, 300, 0, $4)`, [TENANT, order, delivery, ADMIN]);
  const late = await cash('sales_payment', order, 20);
  await cash('sales_payment', order, 20, { direction: 'out', reversalOf: late });

  // Credit without an order: 200 + 100 instalments, 50 paid in the old system (posted as 250), then 30 paid.
  const opening = crypto.randomUUID();
  await seed(`INSERT INTO public.credit_contracts (id, tenant_id, customer_id, contract_no, principal, initial_payment, term_months, start_date, status, created_by)
    VALUES ('${opening}', '${TENANT}', '${CUSTOMER}', 'KR-A1', 300, 0, 2, current_date - 10, 'active', '${ADMIN}')`);
  await db.query(`INSERT INTO public.credit_installments (tenant_id, credit_id, installment_no, due_date, principal_due, principal_paid, status)
    VALUES ($1, $2, 1, current_date + 20, 200, 50, 'partial'), ($1, $2, 2, current_date + 50, 100, 0, 'pending')`, [TENANT, opening]);
  const openingPayment = crypto.randomUUID();
  await seed(`INSERT INTO public.credit_payments (id, tenant_id, credit_id, receipt_no, amount, principal_amount, penalty_amount, unallocated_amount, paid_at, created_by)
      VALUES ('${openingPayment}', '${TENANT}', '${opening}', 'QB-A1', 30, 30, 0, 0, now(), '${ADMIN}');
    UPDATE public.credit_installments SET principal_paid = 80 WHERE credit_id = '${opening}' AND installment_no = 1`);
  await cash('credit_payment', openingPayment, 30);

  // Invoice without an order: 118 posted, 18 paid.
  const invoice = crypto.randomUUID();
  await seed(`INSERT INTO public.sales_invoices (id, tenant_id, invoice_no, customer_id, invoice_date, subtotal, vat_total, total, paid_amount, posted, status, currency, created_by)
    VALUES ('${invoice}', '${TENANT}', 'INV-1', '${CUSTOMER}', current_date, 100, 18, 118, 18, true, 'partial', 'AZN', '${ADMIN}')`);
  await db.query(`SELECT private.post_ledger_lines($1, current_date, 'INV-1', 'Faktura', 'sales_invoice', $2,
    ${lines([['1200', 118, 0], ['4000', 0, 118]])})`, [TENANT, invoice]);
  await db.query(`SELECT private.post_ledger_lines($1, current_date, 'INV-1', 'Ödəniş', 'invoice_payment', $2,
    ${lines([['1000', 18, 0], ['1200', 0, 18]])})`, [TENANT, invoice]);

  // 150 + 220 + 100.
  expect(await check('receivables')).toMatchObject({ register: 470, ledger: 470, difference: 0, ok: true });
  expect(await check('advances')).toMatchObject({ ok: true });
  expect(await check('balance')).toMatchObject({ ok: true });
});

it('reports a waived instalment that 1200 still carries and leaves out closed and cancelled documents', async () => {
  await db.query(`UPDATE public.credit_installments SET status = 'waived' WHERE installment_no = 2
    AND credit_id = (SELECT id FROM public.credit_contracts WHERE contract_no = 'KR-A1')`);
  expect(await check('receivables')).toMatchObject({ register: 370, ledger: 470, difference: -100, ok: false });
  await db.query(`UPDATE public.credit_installments SET status = 'pending' WHERE installment_no = 2
    AND credit_id = (SELECT id FROM public.credit_contracts WHERE contract_no = 'KR-A1')`);
  // A draft invoice and a cancelled invoice are not owed and posted nothing.
  await seed(`INSERT INTO public.sales_invoices (tenant_id, invoice_no, customer_id, invoice_date, subtotal, vat_total, total, paid_amount, posted, status, currency, created_by)
    VALUES ('${TENANT}', 'INV-2', '${CUSTOMER}', current_date, 50, 0, 50, 0, false, 'draft', 'AZN', '${ADMIN}'),
           ('${TENANT}', 'INV-3', '${CUSTOMER}', current_date, 70, 0, 70, 0, true, 'cancelled', 'AZN', '${ADMIN}')`);
  expect(await check('receivables')).toMatchObject({ register: 470, ledger: 470, ok: true });
});

it('keeps the register helper out of client reach', async () => {
  const granted = await one(`SELECT has_function_privilege('authenticated', 'private.receivables_register(uuid)', 'EXECUTE') AS g`);
  expect(granted.g).toBe(false);
});
