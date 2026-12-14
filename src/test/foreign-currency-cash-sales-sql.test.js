// @vitest-environment node
import { afterAll, beforeAll, expect, it } from 'vitest';
import { replayMigrations } from './support/migrationReplay.js';

// 20261218090000: cash and sales in another currency reach the ledger at their AZN value (1 USD = 1.7 AZN
// without a rate on the Valyutalar page), and a sale can be in a currency only when there is a cash account in it.
const FILE = '20261218090000_foreign_currency_cash_and_sales.sql';
const TENANT = '00000000-0000-4000-8000-0000000005d1';
const ADMIN = '00000000-0000-4000-8000-0000000005d2';
const AZN = '00000000-0000-4000-8000-0000000005d3';
const USD = '00000000-0000-4000-8000-0000000005d4';
const CUSTOMER = '00000000-0000-4000-8000-0000000005d5';

let db;
let skipped;
const one = async (sql, params) => (await db.query(sql, params)).rows[0];
const seed = (sql) => db.exec(`SET session_replication_role = replica; ${sql}; SET session_replication_role = origin;`);
const check = async (key) => (await one('SELECT private.ledger_reconciliation($1) AS r', [TENANT])).r.find((c) => c.key === key);
const account = (id, code, currency, opening = 0) => db.query(`INSERT INTO public.cash_accounts (id, tenant_id, code, name, currency, type, opening_balance, is_active)
  VALUES ($1, $2, $3, $3, $4, 'cash', $5, true)`, [id, TENANT, code, currency, opening]);
const order = async (no, currency, total) => (await one(`INSERT INTO public.orders (tenant_id, order_no, status, total, subtotal, vat_total, paid_amount, currency, customer_id, order_date, created_by)
  VALUES ($1, $2, 'confirmed', $3, $3, 0, 0, $4, $5, current_date, $6) RETURNING id, fx_rate`, [TENANT, no, total, currency, CUSTOMER, ADMIN]));
const receipt = async (accountId, orderId, amount, currency, { direction = 'in', reversalOf = null } = {}) =>
  (await one(`INSERT INTO public.cash_transactions (tenant_id, account_id, direction, amount, currency, category, reference_id, reversal_of, created_by)
    VALUES ($1, $2, $3, $4, $5, 'sales_payment', $6, $7, $8) RETURNING id, fx_rate`, [TENANT, accountId, direction, amount, currency, orderId, reversalOf, ADMIN]));
const posted = async (sourceType, sourceId) => (await db.query(`SELECT a.code, sum(l.debit)::float8 AS d, sum(l.credit)::float8 AS c
    FROM public.journal_lines l JOIN public.journal_entries e ON e.id = l.entry_id JOIN public.chart_of_accounts a ON a.id = l.account_id
   WHERE e.tenant_id = $1 AND e.source_type = $2 AND e.source_id = $3 GROUP BY a.code ORDER BY a.code`, [TENANT, sourceType, sourceId])).rows;

beforeAll(async () => {
  ({ db, skipped } = await replayMigrations());
  await seed(`
    INSERT INTO auth.users (id, email) VALUES ('${ADMIN}', 'fx@example.test');
    INSERT INTO public.tenants (id, name, slug, created_by) VALUES ('${TENANT}', 'Valyuta', 'valyuta', '${ADMIN}');
    INSERT INTO public.tenant_members (tenant_id, user_id, role) VALUES ('${TENANT}', '${ADMIN}', 'admin');
    INSERT INTO public.customers (id, tenant_id, name, created_by) VALUES ('${CUSTOMER}', '${TENANT}', 'Müştəri', '${ADMIN}');
    INSERT INTO public.chart_of_accounts (tenant_id, code, name, type) VALUES ('${TENANT}', '4000', 'Satış gəliri', 'revenue')`);
  await db.query(`SELECT set_config('request.jwt.claim.sub', $1, false)`, [ADMIN]);
  await db.query('SELECT public.ensure_inventory_accounts($1)', [TENANT]);
  await account(AZN, 'K', 'AZN', 0);
}, 600000);
afterAll(async () => { await db?.close(); });

it('applies on the replayed repo schema', () => {
  expect(skipped.map((row) => row.file)).not.toContain(FILE);
});

it('takes a sale in another currency only when there is a cash account in it', async () => {
  await expect(order('SF-X0', 'USD', 10)).rejects.toThrow(/foreign_currency_not_supported/);
  await account(USD, 'U', 'usd', 100);
  const usd = await one('SELECT currency, fx_rate::float8 AS r FROM public.cash_accounts WHERE id = $1', [USD]);
  expect(usd).toEqual({ currency: 'USD', r: 1.7 });
  // The opening balance of 100 USD is 170 ₼.
  expect(await posted('cash_opening_balance', USD)).toEqual([{ code: '1000', d: 170, c: 0 }, { code: '3000', d: 0, c: 170 }]);
  expect((await order('SF-X1', 'USD', 10)).fx_rate).toBe('1.700000');
  // Another currency needs a rate on the Valyutalar page.
  await expect(account(crypto.randomUUID(), 'E', 'EUR')).rejects.toThrow(/exchange_rate_missing/);
  await db.query(`INSERT INTO public.exchange_rates (tenant_id, currency_code, rate_date, rate) VALUES ($1, 'EUR', current_date - 1, 2)`, [TENANT]);
  await account(crypto.randomUUID(), 'E', 'EUR');
  expect((await order('SF-X2', 'EUR', 10)).fx_rate).toBe('2.000000');
});

it('posts a USD receipt, delivery and reversal at 1.7 and keeps the daily check green', async () => {
  const sale = await order('SF-U1', 'USD', 100);
  await expect(receipt(AZN, sale.id, 40, 'AZN')).rejects.toThrow(/currency_mismatch/);
  const paid = await receipt(USD, sale.id, 40, 'USD');
  expect(paid.fx_rate).toBe('1.700000');
  expect(await posted('cash_transaction', paid.id)).toEqual([{ code: '1000', d: 68, c: 0 }, { code: '2300', d: 0, c: 68 }]);

  await db.query(`SELECT public.process_sales_order_status($1, 'delivered')`, [sale.id]);
  // 100 USD sale: 170 ₼ to 1200 and 4000; the 68 ₼ received moves from 2300 to 1200.
  expect(await posted('sales_order_delivery', sale.id)).toEqual([
    { code: '1200', d: 170, c: 68 }, { code: '2100', d: 0, c: 0 }, { code: '2300', d: 68, c: 0 }, { code: '4000', d: 0, c: 170 }]);
  expect(await one(`SELECT amount::float8 AS a FROM public.order_accounting_events WHERE order_id = $1 AND event_type = 'delivery'`, [sale.id]))
    .toEqual({ a: 170 });
  for (const key of ['cash', 'receivables', 'advances', 'balance']) expect(await check(key)).toMatchObject({ ok: true });
  expect(await check('receivables')).toMatchObject({ register: 102, ledger: 102 });

  // The rest is paid; then the first receipt is reversed and the customer owes it again.
  await receipt(USD, sale.id, 60, 'USD');
  expect(await check('receivables')).toMatchObject({ register: 0, ok: true });
  const back = await receipt(USD, sale.id, 40, 'USD', { direction: 'out', reversalOf: paid.id });
  expect(back.fx_rate).toBe('1.700000');
  expect(await check('receivables')).toMatchObject({ register: 68, ledger: 68, ok: true });
  expect(await check('cash')).toMatchObject({ ok: true });
});

it('keeps credit in AZN and the currency of anything that has moved', async () => {
  const sale = await order('SF-U2', 'USD', 50);
  await expect(seed(`INSERT INTO public.credit_contracts (tenant_id, customer_id, order_id, contract_no, principal, initial_payment, term_months, start_date, status, created_by)
    VALUES ('${TENANT}', '${CUSTOMER}', '${sale.id}', 'KR-U2', 50, 0, 3, current_date, 'active', '${ADMIN}')`).then(() => 'replica'))
    .resolves.toBe('replica');
  await expect(db.query(`INSERT INTO public.credit_contracts (tenant_id, customer_id, order_id, contract_no, principal, initial_payment, term_months, start_date, status, created_by)
    VALUES ($1, $2, $3, 'KR-U3', 50, 0, 3, current_date, 'active', $4)`, [TENANT, CUSTOMER, sale.id, ADMIN])).rejects.toThrow(/foreign_currency_credit_not_supported/);
  await receipt(USD, sale.id, 5, 'USD');
  await expect(db.query(`UPDATE public.orders SET currency = 'AZN' WHERE id = $1`, [sale.id])).rejects.toThrow(/order_currency_locked/);
  await expect(db.query(`UPDATE public.cash_accounts SET currency = 'AZN' WHERE id = $1`, [USD])).rejects.toThrow(/cash_account_currency_locked/);
  // Renaming keeps the rate.
  await db.query(`UPDATE public.cash_accounts SET name = 'Dollar kassası' WHERE id = $1`, [USD]);
  expect((await one('SELECT fx_rate::float8 AS r FROM public.cash_accounts WHERE id = $1', [USD])).r).toBe(1.7);
});

it('counts a USD sale at its AZN value against the credit limit', async () => {
  await db.query(`UPDATE public.customers SET credit_limit = 1000 WHERE id = $1`, [CUSTOMER]);
  const sale = await order('SF-U3', 'USD', 10);
  const before = (await one('SELECT public.customer_credit_exposure($1, $2) AS r', [TENANT, CUSTOMER])).r.exposure;
  await db.query(`UPDATE public.orders SET status = 'cancelled' WHERE id = $1`, [sale.id]);
  const after = (await one('SELECT public.customer_credit_exposure($1, $2) AS r', [TENANT, CUSTOMER])).r.exposure;
  expect(Math.round((Number(before) - Number(after)) * 100) / 100).toBe(17);
});
