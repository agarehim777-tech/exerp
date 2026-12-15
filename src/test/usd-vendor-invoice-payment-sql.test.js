// @vitest-environment node
import { afterAll, beforeAll, expect, it } from 'vitest';
import { replayMigrations } from './support/migrationReplay.js';

// 20261220090000: a vendor invoice in USD is paid from a USD cash account. 2200 closes at the order's rate (the
// rate the goods were received at), cash leaves at the payment day's rate, and the gap goes to 4950 / 6950.
// A USD order left at rate 1 takes the Valyutalar rate, shipment lines take their order's rate, and the order's
// currency and rate are fixed once it has a shipment line or an invoice.
const FILE = '20261220090000_usd_vendor_invoice_payment.sql';
const TENANT = '00000000-0000-4000-8000-0000000007a1';
const ADMIN = '00000000-0000-4000-8000-0000000007a2';
const USD = '00000000-0000-4000-8000-0000000007a3';
const AZN = '00000000-0000-4000-8000-0000000007a4';
const VENDOR = '00000000-0000-4000-8000-0000000007a5';

let db;
let skipped;
const one = async (sql, params) => (await db.query(sql, params)).rows[0];
const seed = (sql) => db.exec(`SET session_replication_role = replica; ${sql}; SET session_replication_role = origin;`);
const check = async (key) => (await one('SELECT private.ledger_reconciliation($1) AS r', [TENANT])).r.find((c) => c.key === key);
const error = async (sql, params) => {
  await db.exec('SAVEPOINT attempt');
  try { await db.query(sql, params); await db.exec('RELEASE SAVEPOINT attempt'); return null; } catch (e) {
    await db.exec('ROLLBACK TO SAVEPOINT attempt'); return e.message;
  }
};
const order = async (currency, rate) => one(`INSERT INTO public.purchase_orders (tenant_id, vendor_id, po_number, currency, exchange_rate, status, order_date)
  VALUES ($1, $2, 'PO-' || substr(gen_random_uuid()::text, 1, 8), $3, $4, 'approved', '2026-11-15') RETURNING id, currency, exchange_rate::float8 AS rate`,
[TENANT, VENDOR, currency, rate]);

// An order received into stock (posted receipt at the order's rate) and a matched invoice for it.
async function receivedInvoice(po, { qty = 10, price = 100, tax = 0, currency = 'USD' } = {}) {
  const ids = Object.fromEntries(['line', 'grn', 'receipt', 'invoice'].map((k) => [k, crypto.randomUUID()]));
  const rate = (await one('SELECT exchange_rate::float8 AS r FROM public.purchase_orders WHERE id = $1', [po])).r;
  await seed(`
    INSERT INTO public.purchase_order_lines (id, po_id, line_no, product_sku, qty_ordered, unit_price, tax_rate)
      VALUES ('${ids.line}', '${po}', 1, 'S-1', ${qty}, ${price}, ${tax});
    INSERT INTO public.goods_receipts (id, tenant_id, po_id, grn_number) VALUES ('${ids.grn}', '${TENANT}', '${po}', 'GRN-${ids.grn.slice(0, 6)}');
    INSERT INTO public.goods_receipt_lines (grn_id, po_line_id, qty_received, qty_rejected) VALUES ('${ids.grn}', '${ids.line}', ${qty}, 0);
    INSERT INTO public.procurement_receipts (id, tenant_id, receipt_no, shipment_id, warehouse_id, receipt_date, created_by)
      VALUES ('${ids.receipt}', '${TENANT}', 'QB-${ids.receipt.slice(0, 6)}', gen_random_uuid(), gen_random_uuid(), '2026-11-20', '${ADMIN}');
    INSERT INTO public.procurement_receipt_lines (receipt_id, shipment_line_id, product_id, po_line_id, received_qty, unit_landed_cost, landed_total)
      VALUES ('${ids.receipt}', gen_random_uuid(), gen_random_uuid(), '${ids.line}', ${qty}, ${price * rate}, ${qty * price * rate});
    INSERT INTO public.vendor_invoices (id, tenant_id, vendor_id, po_id, invoice_number, currency, status)
      VALUES ('${ids.invoice}', '${TENANT}', '${VENDOR}', '${po}', 'INV-${ids.invoice.slice(0, 6)}', '${currency}', 'matched');
    INSERT INTO public.vendor_invoice_lines (invoice_id, po_line_id, qty_invoiced, unit_price, tax_rate)
      VALUES ('${ids.invoice}', '${ids.line}', ${qty}, ${price}, ${tax})`);
  const value = Math.round(qty * price * rate * 100) / 100;
  await db.query(`SELECT private.post_ledger_lines($1, '2026-11-20', 'QB', 'Qəbul', 'procurement_receipt', $2, jsonb_build_array(
      jsonb_build_object('account_id', private.ledger_account($1, '2050'), 'debit', $3::numeric, 'credit', 0),
      jsonb_build_object('account_id', private.ledger_account($1, '2200'), 'debit', 0, 'credit', $3::numeric)))`, [TENANT, ids.receipt, value]);
  return ids;
}
const pay = (invoice, account, day, command = 'pay_vendor_invoice_atomic') => one(`SELECT public.${command}($1, $2, $3) AS r`,
  [TENANT, `invoice-payment:${invoice}:${account}`, { invoice_id: invoice, account_id: account, payment_date: day }]);
const lines = async (journal) => (await db.query(`SELECT a.code, l.debit::float8 AS d, l.credit::float8 AS c FROM public.journal_lines l
    JOIN public.chart_of_accounts a ON a.id = l.account_id WHERE l.entry_id = $1 ORDER BY l.line_no`, [journal])).rows;

beforeAll(async () => {
  ({ db, skipped } = await replayMigrations());
  await seed(`
    INSERT INTO auth.users (id, email) VALUES ('${ADMIN}', 'usdpay@example.test');
    INSERT INTO public.tenants (id, name, slug, created_by) VALUES ('${TENANT}', 'Dollar', 'dollar', '${ADMIN}');
    INSERT INTO public.tenant_members (tenant_id, user_id, role) VALUES ('${TENANT}', '${ADMIN}', 'admin');
    INSERT INTO public.vendors (id, tenant_id, name) VALUES ('${VENDOR}', '${TENANT}', 'Xarici təchizatçı')`);
  await db.query(`SELECT set_config('request.jwt.claim.sub', $1, false)`, [ADMIN]);
  await db.query('SELECT public.ensure_inventory_accounts($1)', [TENANT]);
  for (const [day, rate] of [['2026-11-01', 1.70], ['2026-12-01', 1.75]]) {
    await db.query(`INSERT INTO public.exchange_rates (tenant_id, currency_code, rate_date, rate) VALUES ($1, 'USD', $2, $3)`, [TENANT, day, rate]);
  }
  await db.query(`INSERT INTO public.cash_accounts (id, tenant_id, code, name, currency, type, opening_balance, is_active)
    VALUES ($1, $3, 'USD', 'Dollar kassası', 'USD', 'cash', 5000, true), ($2, $3, 'AZN', 'Əsas kassa', 'AZN', 'cash', 5000, true)`, [USD, AZN, TENANT]);
  await db.exec('BEGIN');
}, 600000);
afterAll(async () => { await db?.close(); });

it('applies on the replayed repo schema', () => {
  expect(skipped.map((row) => row.file)).not.toContain(FILE);
});

it('gives a USD order left at rate 1 the Valyutalar rate and fixes it once goods are on the way', async () => {
  expect(await order('usd', 1)).toMatchObject({ currency: 'USD', rate: 1.7 });
  expect(await order('USD', 1.72)).toMatchObject({ rate: 1.72 });
  expect(await order('AZN', 1.7)).toMatchObject({ currency: 'AZN', rate: 1 });

  const po = await order('USD', 1);
  const line = crypto.randomUUID();
  const shipment = crypto.randomUUID();
  await seed(`
    INSERT INTO public.purchase_order_lines (id, po_id, line_no, product_sku, qty_ordered, unit_price) VALUES ('${line}', '${po.id}', 1, 'S-1', 5, 10);
    INSERT INTO public.procurement_shipments (id, tenant_id, shipment_no, currency) VALUES ('${shipment}', '${TENANT}', 'SH-1', 'USD')`);
  // The browser sends whatever rate it has; the line takes the order's.
  await db.query(`INSERT INTO public.procurement_shipment_lines (tenant_id, shipment_id, po_line_id, shipped_qty, received_qty, invoice_unit_price, exchange_rate)
    VALUES ($1, $2, $3, 5, 5, 10, 9)`, [TENANT, shipment, line]);
  expect((await one('SELECT exchange_rate::float8 AS r, invoice_amount_base::float8 AS b FROM public.procurement_shipment_lines WHERE shipment_id = $1', [shipment])))
    .toEqual({ r: 1.7, b: 85 });

  expect(await error('UPDATE public.purchase_orders SET exchange_rate = 1.8 WHERE id = $1', [po.id])).toContain('purchase_order_currency_locked');
  expect(await error(`UPDATE public.purchase_orders SET currency = 'AZN' WHERE id = $1`, [po.id])).toContain('purchase_order_currency_locked');
  // Saving the order again with the form's default rate keeps the stored one.
  await db.query(`UPDATE public.purchase_orders SET exchange_rate = 1, notes = 'yeniləndi' WHERE id = $1`, [po.id]);
  expect((await one('SELECT exchange_rate::float8 AS r FROM public.purchase_orders WHERE id = $1', [po.id])).r).toBe(1.7);
});

it('pays a USD invoice from the USD cash account; a higher rate on the day is a loss in 6950', async () => {
  const po = await order('USD', 1);
  const { invoice } = await receivedInvoice(po.id);
  expect(await check('payables')).toMatchObject({ register: 1700, ledger: 1700, ok: true });

  const r = (await pay(invoice, USD, '2026-12-05')).r;
  expect(r).toMatchObject({ amount: 1000, currency: 'USD', amount_azn: 1700, fx_difference: -50 });
  expect(await lines(r.journal_entry_id)).toEqual([
    { code: '2200', d: 1700, c: 0 }, { code: '1000', d: 0, c: 1750 }, { code: '6950', d: 50, c: 0 }]);
  expect(await one('SELECT amount::float8 AS a, currency, amount_base::float8 AS b FROM public.vendor_invoice_payments WHERE invoice_id = $1', [invoice]))
    .toEqual({ a: 1000, currency: 'USD', b: 1700 });
  expect(await one('SELECT amount::float8 AS a, fx_rate::float8 AS f FROM public.cash_transactions WHERE id = $1', [r.cash_transaction_id]))
    .toEqual({ a: 1000, f: 1.75 });
  expect((await one('SELECT status FROM public.vendor_invoices WHERE id = $1', [invoice])).status).toBe('paid');
  expect(await check('payables')).toMatchObject({ register: 0, ledger: 0, ok: true });
  expect(await check('cash')).toMatchObject({ ok: true });
});

it('posts a gain to 4950 when the order rate was higher, and keeps AZN invoices as they were', async () => {
  const po = await order('USD', 1.8);
  const { invoice } = await receivedInvoice(po.id, { qty: 5, price: 100 });
  const r = (await pay(invoice, USD, '2026-12-06')).r;
  expect(r).toMatchObject({ amount: 500, amount_azn: 900, fx_difference: 25 });
  expect(await lines(r.journal_entry_id)).toEqual([
    { code: '2200', d: 900, c: 0 }, { code: '1000', d: 0, c: 875 }, { code: '4950', d: 0, c: 25 }]);

  const local = await order('AZN', 1);
  const azn = await receivedInvoice(local.id, { qty: 2, price: 50, currency: 'AZN' });
  const a = (await pay(azn.invoice, AZN, '2026-12-06')).r;
  expect(a).toMatchObject({ amount: 100, currency: 'AZN', amount_azn: 100, fx_difference: 0 });
  expect(await lines(a.journal_entry_id)).toEqual([{ code: '2200', d: 100, c: 0 }, { code: '1000', d: 0, c: 100 }]);
  expect(await check('payables')).toMatchObject({ register: 0, ledger: 0, ok: true });
  expect(await check('cash')).toMatchObject({ ok: true });
});

it('refuses VAT on a USD invoice, a cash account in another currency, and a USD invoice on an AZN order', async () => {
  const taxed = await receivedInvoice((await order('USD', 1)).id, { qty: 1, price: 10, tax: 18 });
  for (const command of ['pay_vendor_invoice_atomic', 'pay_vendor_invoice_with_tax_atomic']) {
    expect(await error(`SELECT public.${command}($1, $2, $3)`, [TENANT, `t-${command}`,
      { invoice_id: taxed.invoice, account_id: USD, payment_date: '2026-12-06', tax_account_id: USD, tax_treatment: 'recoverable' }]))
      .toContain('foreign_invoice_tax_not_supported');
  }
  const plain = await receivedInvoice((await order('USD', 1)).id, { qty: 1, price: 10 });
  expect(await error('SELECT public.pay_vendor_invoice_atomic($1, $2, $3)', [TENANT, 'azn-cash',
    { invoice_id: plain.invoice, account_id: AZN, payment_date: '2026-12-06' }])).toContain('currency_mismatch');
  const mixed = await receivedInvoice((await order('AZN', 1)).id, { qty: 1, price: 10, currency: 'USD' });
  expect(await error('SELECT public.pay_vendor_invoice_atomic($1, $2, $3)', [TENANT, 'mixed',
    { invoice_id: mixed.invoice, account_id: USD, payment_date: '2026-12-06' }])).toContain('invoice_fx_posting_required');
  expect((await one(`SELECT count(*)::int AS n FROM public.vendor_invoice_payments WHERE invoice_id = ANY($1)`,
    [[taxed.invoice, plain.invoice, mixed.invoice]])).n).toBe(0);
});
