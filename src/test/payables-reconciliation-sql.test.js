// @vitest-environment node
import { afterAll, beforeAll, expect, it } from 'vitest';
import { replayMigrations } from './support/migrationReplay.js';

// 20261213090000: the daily ledger check compares 2200 with shipment receipts, vendor invoice VAT postings,
// vendor invoice payments and shipment cost payments; a vendor invoice payment's cash line is now final.
// 20261213100000: a receipt without a posted journal entry (made before purchasing posted to the ledger) is not
// counted.
const FILE = '20261213090000_payables_reconciliation.sql';
const TENANT = '00000000-0000-4000-8000-0000000002b1';
const ADMIN = '00000000-0000-4000-8000-0000000002b2';
const CASH = '00000000-0000-4000-8000-0000000002b3';

let db;
let skipped;
const one = async (sql, params) => (await db.query(sql, params)).rows[0];
const seed = (sql) => db.exec(`SET session_replication_role = replica; ${sql}; SET session_replication_role = origin;`);
const check = async () => (await one('SELECT private.ledger_reconciliation($1) AS r', [TENANT])).r
  .find((item) => item.key === 'payables');
const cash = async (category, referenceId, amount, { direction = 'out', reversalOf = null } = {}) =>
  (await one(`INSERT INTO public.cash_transactions (tenant_id, account_id, direction, amount, currency, category,
      reference_id, reversal_of, created_by) VALUES ($1, $2, $3, $4, 'AZN', $5, $6, $7, $8) RETURNING id`,
  [TENANT, CASH, direction, amount, category, referenceId, reversalOf, ADMIN])).id;
const journal = async (source, sourceId, rows) => (await one(`SELECT private.post_ledger_lines($1, current_date, 'PAY-T', 'Test',
    $2, $3, jsonb_build_array(${rows.map(([code, d, c]) =>
  `jsonb_build_object('account_id', private.ledger_account('${TENANT}', '${code}'), 'debit', ${d}, 'credit', ${c})`).join(', ')})) AS id`,
[TENANT, source, sourceId])).id;
const error = async (sql, params) => {
  await db.exec('SAVEPOINT attempt');
  try { await db.query(sql, params); await db.exec('RELEASE SAVEPOINT attempt'); return null; } catch (e) {
    await db.exec('ROLLBACK TO SAVEPOINT attempt'); return e.message;
  }
};

let vendorCash;

beforeAll(async () => {
  ({ db, skipped } = await replayMigrations());
  await seed(`
    INSERT INTO auth.users (id, email) VALUES ('${ADMIN}', 'payables@example.test');
    INSERT INTO public.tenants (id, name, slug, created_by) VALUES ('${TENANT}', 'Kreditor', 'kreditor', '${ADMIN}');
    INSERT INTO public.tenant_members (tenant_id, user_id, role) VALUES ('${TENANT}', '${ADMIN}', 'admin');
    INSERT INTO public.chart_of_accounts (tenant_id, code, name, type) VALUES ('${TENANT}', '1400', 'Əvəzləşdirilən ƏDV', 'asset')`);
  await db.query(`SELECT set_config('request.jwt.claim.sub', $1, false)`, [ADMIN]);
  await db.query('SELECT public.ensure_inventory_accounts($1)', [TENANT]);
  await db.query(`INSERT INTO public.cash_accounts (id, tenant_id, code, name, currency, type, opening_balance, is_active)
    VALUES ($1, $2, 'K', 'Kassa', 'AZN', 'cash', 5000, true)`, [CASH, TENANT]);
  await db.exec('BEGIN');
}, 600000);
afterAll(async () => { await db?.close(); });

it('applies on the replayed repo schema', () => {
  expect(skipped.map((row) => row.file)).not.toContain(FILE);
});

it('starts at zero as the last check', async () => {
  const all = (await one('SELECT private.ledger_reconciliation($1) AS r', [TENANT])).r.map((item) => item.key);
  expect(all.slice(-2)).toEqual(['payables', 'fixed_assets']);
  expect(await check()).toMatchObject({ register: 0, ledger: 0, ok: true });
});

it('matches receipts, vendor invoice VAT and payments, and shipment cost payments with their reversal', async () => {
  // Receipt of 1360 in two lines (rounded once per receipt, as the receipt journal is).
  const receipt = crypto.randomUUID();
  const ship = crypto.randomUUID();
  await seed(`
    INSERT INTO public.procurement_receipts (id, tenant_id, receipt_no, shipment_id, warehouse_id, receipt_date, created_by)
      VALUES ('${receipt}', '${TENANT}', 'QB-P1', '${ship}', gen_random_uuid(), current_date, '${ADMIN}');
    INSERT INTO public.procurement_receipt_lines (receipt_id, shipment_line_id, product_id, po_line_id, received_qty, unit_landed_cost, landed_total)
      VALUES ('${receipt}', gen_random_uuid(), gen_random_uuid(), gen_random_uuid(), 10, 100.0004, 1000.004),
             ('${receipt}', gen_random_uuid(), gen_random_uuid(), gen_random_uuid(), 4, 89.999, 359.996)`);
  await journal('procurement_receipt', receipt, [['2050', 1360, 0], ['2200', 0, 1360]]);
  expect(await check()).toMatchObject({ register: 1360, ledger: 1360, ok: true });

  // Vendor invoice of 1000 + 180 VAT, paid 1180.
  const invoice = crypto.randomUUID();
  const taxJournal = await journal('vendor_invoice_tax', invoice, [['1400', 180, 0], ['2200', 0, 180]]);
  vendorCash = await cash('vendor_invoice_payment', invoice, 1180);
  const payJournal = await journal('vendor_invoice_payment', vendorCash, [['2200', 1180, 0], ['1000', 0, 1180]]);
  await seed(`
    INSERT INTO public.vendor_invoice_tax_postings (tenant_id, invoice_id, tax_account_id, journal_entry_id, net_amount, tax_amount, gross_amount, currency, tax_treatment, created_by)
      VALUES ('${TENANT}', '${invoice}', private.ledger_account('${TENANT}', '1400'), '${taxJournal}', 1000, 180, 1180, 'AZN', 'recoverable', '${ADMIN}');
    INSERT INTO public.vendor_invoice_payments (tenant_id, invoice_id, account_id, cash_transaction_id, journal_entry_id, amount, currency, created_by)
      VALUES ('${TENANT}', '${invoice}', '${CASH}', '${vendorCash}', '${payJournal}', 1180, 'AZN', '${ADMIN}')`);
  expect(await check()).toMatchObject({ register: 360, ledger: 360, ok: true });

  // A shipment cost paid (the cash ledger trigger debits 2200), then reversed.
  const cost = crypto.randomUUID();
  const paid = await cash('shipment_cost_payment', cost, 170);
  expect(await check()).toMatchObject({ register: 190, ledger: 190, ok: true });
  await cash('transaction_reversal', null, 170, { direction: 'in', reversalOf: paid });
  expect(await check()).toMatchObject({ register: 360, ledger: 360, ok: true });
  const cashCheck = (await one('SELECT private.ledger_reconciliation($1) AS r', [TENANT])).r.find((item) => item.key === 'cash');
  expect(cashCheck.ok).toBe(true);
});

it('keeps the cash line of a vendor invoice payment final', async () => {
  expect(await error(`SELECT public.reverse_cash_transaction($1, $2, 'Səhv ödəniş')`, [TENANT, vendorCash]))
    .toMatch(/vendor_invoice_cash_is_immutable/);
  expect(await error('UPDATE public.cash_transactions SET amount = 1 WHERE id = $1', [vendorCash]))
    .toMatch(/vendor_invoice_cash_is_immutable/);
  expect(await error('DELETE FROM public.cash_transactions WHERE id = $1', [vendorCash]))
    .toMatch(/vendor_invoice_cash_is_immutable/);
  expect(await error(`UPDATE public.cash_transactions SET description = 'Qeyd' WHERE id = $1`, [vendorCash])).toBeNull();
  expect(await check()).toMatchObject({ register: 360, ledger: 360, ok: true });
});

it('leaves out a receipt made before purchasing posted to the ledger', async () => {
  const legacy = crypto.randomUUID();
  await seed(`
    INSERT INTO public.procurement_receipts (id, tenant_id, receipt_no, shipment_id, warehouse_id, receipt_date, created_by)
      VALUES ('${legacy}', '${TENANT}', 'QB-OLD', gen_random_uuid(), gen_random_uuid(), current_date - 90, '${ADMIN}');
    INSERT INTO public.procurement_receipt_lines (receipt_id, shipment_line_id, product_id, po_line_id, received_qty, unit_landed_cost, landed_total)
      VALUES ('${legacy}', gen_random_uuid(), gen_random_uuid(), gen_random_uuid(), 5, 200, 1000)`);
  expect(await check()).toMatchObject({ register: 360, ledger: 360, ok: true });
});

it('flags a manual journal entry on 2200', async () => {
  await journal('manual', null, [['6000', 50, 0], ['2200', 0, 50]]);
  expect(await check()).toMatchObject({ register: 360, ledger: 410, difference: -50, ok: false });
});
