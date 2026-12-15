// @vitest-environment node
import { afterAll, beforeAll, expect, it } from 'vitest';
import { replayMigrations } from './support/migrationReplay.js';

// 20261212090000: the receipt credits 2200 with the shipment's extra costs and the rate-based customs duty, but
// nothing paid them (a cash expense debited 6000 instead). pay_shipment_cost pays them against 2200.
const FILE = '20261212090000_shipment_cost_payment.sql';
const TENANT = '00000000-0000-4000-8000-0000000004e1';
const ADMIN = '00000000-0000-4000-8000-0000000004e2';
const VIEWER = '00000000-0000-4000-8000-0000000004e3';
const CASH = '00000000-0000-4000-8000-0000000004e4';
const SMALL = '00000000-0000-4000-8000-0000000004e5';
const USD = '00000000-0000-4000-8000-0000000004e6';
const SHIP = '00000000-0000-4000-8000-0000000004e7';
const DRAFT = '00000000-0000-4000-8000-0000000004e8';
const LINE = '00000000-0000-4000-8000-0000000004e9';
const FREIGHT = '00000000-0000-4000-8000-0000000004ea';
const BROKER = '00000000-0000-4000-8000-0000000004eb';
const DRAFT_COST = '00000000-0000-4000-8000-0000000004ec';

let db;
let skipped;
const one = async (sql, params) => (await db.query(sql, params)).rows[0];
const seed = (sql) => db.exec(`SET session_replication_role = replica; ${sql}; SET session_replication_role = origin;`);
const as = async (user, fn) => {
  await db.query(`SELECT set_config('request.jwt.claim.sub', $1, false)`, [user]);
  await db.exec('SET ROLE authenticated');
  try { return await fn(); } finally { await db.exec('RESET ROLE'); }
};
const pay = async (cost, account = CASH, shipment = SHIP) =>
  (await as(ADMIN, () => one('SELECT public.pay_shipment_cost($1, $2, $3, $4) AS r', [TENANT, shipment, cost, account]))).r;
const payables = async () => (await as(ADMIN, () => one('SELECT public.shipment_cost_payables($1, $2) AS r', [TENANT, SHIP]))).r;
const balance = async (code) => Number((await one(`
  SELECT coalesce(sum(l.credit - l.debit), 0) AS b FROM public.journal_lines l
    JOIN public.journal_entries e ON e.id = l.entry_id JOIN public.chart_of_accounts a ON a.id = l.account_id
   WHERE e.tenant_id = $1 AND e.posted AND a.code = $2`, [TENANT, code])).b);

beforeAll(async () => {
  ({ db, skipped } = await replayMigrations());
  await seed(`INSERT INTO auth.users (id, email) VALUES ('${ADMIN}', 'ship@example.test'), ('${VIEWER}', 'shipviewer@example.test');
    INSERT INTO public.tenants (id, name, slug, created_by) VALUES ('${TENANT}', 'Yük', 'yuk', '${ADMIN}');
    INSERT INTO public.tenant_members (tenant_id, user_id, role) VALUES ('${TENANT}', '${ADMIN}', 'admin'), ('${TENANT}', '${VIEWER}', 'viewer');
    INSERT INTO public.procurement_shipments (id, tenant_id, shipment_no, status, costing_version, costing_approved_at)
      VALUES ('${SHIP}', '${TENANT}', 'SHP-1', 'costed', 1, now()), ('${DRAFT}', '${TENANT}', 'SHP-2', 'costing', 1, NULL);
    INSERT INTO public.procurement_shipment_lines (id, tenant_id, shipment_id, po_line_id, shipped_qty, received_qty,
        invoice_unit_price, exchange_rate, duty_rate)
      VALUES ('${LINE}', '${TENANT}', '${SHIP}', gen_random_uuid(), 10, 10, 100, 1, 0.15);
    INSERT INTO public.procurement_shipment_costs (id, tenant_id, shipment_id, cost_type, amount, currency, exchange_rate,
        allocation_method, document_no, created_at)
      VALUES ('${FREIGHT}', '${TENANT}', '${SHIP}', 'international_freight', 100, 'USD', 1.7, 'volume', 'CMR-7', now() - interval '1 minute'),
             ('${BROKER}', '${TENANT}', '${SHIP}', 'broker', 40, 'AZN', 1, 'invoice_value', NULL, now()),
             ('${DRAFT_COST}', '${TENANT}', '${DRAFT}', 'broker', 25, 'AZN', 1, 'invoice_value', NULL, now())`);
  await db.query(`SELECT set_config('request.jwt.claim.sub', $1, false)`, [ADMIN]);
  await db.query(`SELECT public.ensure_inventory_accounts($1)`, [TENANT]);
  await db.query(`INSERT INTO public.cash_accounts (id, tenant_id, code, name, currency, type, opening_balance, is_active)
    VALUES ($1, $4, 'K', 'Kassa', 'AZN', 'cash', 1000, true), ($2, $4, 'S', 'Kiçik kassa', 'AZN', 'cash', 5, true),
           ($3, $4, 'U', 'Dollar', 'USD', 'bank', 1000, true)`, [CASH, SMALL, USD, TENANT]);
  // What the receipt booked: goods 1000 + freight 170 + broker 40 + duty 150.
  await db.query(`SELECT private.post_ledger_lines($1, '2026-12-01'::date, 'SHP-1', 'Qəbul', 'procurement_receipt', NULL,
    jsonb_build_array(jsonb_build_object('account_id', private.ledger_account($1, '2050'), 'debit', 1360, 'credit', 0, 'memo', 'Mal'),
      jsonb_build_object('account_id', private.ledger_account($1, '2200'), 'debit', 0, 'credit', 1360, 'memo', 'Borc')))`, [TENANT]);
}, 600000);
afterAll(async () => { await db?.close(); });

it('applies on the replayed repo schema', () => {
  expect(skipped.map((row) => row.file)).not.toContain(FILE);
});

it('lists the cost lines in AZN and the rate-based customs duty as unpaid', async () => {
  expect(await payables()).toEqual([
    expect.objectContaining({ cost_id: FREIGHT, kind: 'international_freight', document_no: 'CMR-7', amount: 170, paid: false }),
    expect.objectContaining({ cost_id: BROKER, kind: 'broker', amount: 40, paid: false }),
    expect.objectContaining({ cost_id: null, kind: 'customs_duty_rate', amount: 150, paid: false }),
  ]);
});

it('pays a cost line and the duty against 2200, once each', async () => {
  const cashBefore = await balance('1000');
  expect(await pay(FREIGHT)).toMatchObject({ cost_id: FREIGHT, amount: 170 });
  expect(await pay(null)).toMatchObject({ cost_id: null, amount: 150 });
  expect(await balance('2200')).toBe(1040);
  expect(await balance('1000') - cashBefore).toBe(320);
  expect(await balance('6000')).toBe(0);
  const tx = await one(`SELECT category, reference_type, reference, description FROM public.cash_transactions
    WHERE reference_id = $1`, [FREIGHT]);
  expect(tx).toEqual({ category: 'shipment_cost_payment', reference_type: 'procurement_shipment_cost', reference: 'SHP-1',
    description: 'Yükləmə xərci · SHP-1' });
  await expect(pay(FREIGHT)).rejects.toThrow(/shipment_cost_already_paid/);
  await expect(pay(null)).rejects.toThrow(/shipment_cost_already_paid/);
  expect((await payables()).map((row) => row.paid)).toEqual([true, false, true]);
});

// Costs are paid once the costing is approved, often before the goods are received (a received shipment is
// locked by its own trigger).
it('keeps a paid cost and the lines behind a paid duty from changing', async () => {
  await expect(db.query(`UPDATE public.procurement_shipment_costs SET amount = 120 WHERE id = $1`, [FREIGHT]))
    .rejects.toThrow(/shipment_cost_paid/);
  await expect(db.query(`DELETE FROM public.procurement_shipment_costs WHERE id = $1`, [FREIGHT]))
    .rejects.toThrow(/shipment_cost_paid/);
  await expect(db.query(`UPDATE public.procurement_shipment_lines SET duty_rate = 0.2 WHERE id = $1`, [LINE]))
    .rejects.toThrow(/shipment_duty_paid/);
  // Not paid yet: still editable; other fields of paid rows too.
  await db.query(`UPDATE public.procurement_shipment_costs SET amount = 50 WHERE id = $1`, [BROKER]);
  await db.query(`UPDATE public.procurement_shipment_costs SET notes = 'qeyd' WHERE id = $1`, [FREIGHT]);
  await db.query(`UPDATE public.procurement_shipment_costs SET amount = 40 WHERE id = $1`, [BROKER]);
  // Changing a cost sends the shipment back to costing (an existing trigger); approve it again.
  expect((await one(`SELECT status FROM public.procurement_shipments WHERE id = $1`, [SHIP])).status).toBe('costing');
  await seed(`UPDATE public.procurement_shipments SET status = 'costed', costing_approved_at = now() WHERE id = '${SHIP}'`);
});

it('owes a cost again once its payment is reversed', async () => {
  const paid = await one(`SELECT * FROM public.cash_transactions WHERE reference_id = $1`, [FREIGHT]);
  await db.query(`INSERT INTO public.cash_transactions (tenant_id, transaction_no, account_id, direction, amount, currency,
      category, reversal_of, description, occurred_at, created_by)
    VALUES ($1, 'REV-1', $2, 'in', 170, 'AZN', 'transaction_reversal', $3, 'Ləğv', now(), $4)`, [TENANT, CASH, paid.id, ADMIN]);
  expect(await balance('2200')).toBe(1210);
  expect((await payables())[0]).toMatchObject({ cost_id: FREIGHT, paid: false });
  expect(await pay(FREIGHT)).toMatchObject({ amount: 170 });
  expect(await balance('2200')).toBe(1040);
});

it('refuses what it cannot pay', async () => {
  await expect(pay(BROKER, SMALL)).rejects.toThrow(/insufficient_funds/);
  await expect(pay(BROKER, USD)).rejects.toThrow(/currency_mismatch/);
  await expect(pay(DRAFT_COST, CASH, DRAFT)).rejects.toThrow(/shipment_costing_not_approved/);
  await expect(pay(DRAFT_COST)).rejects.toThrow(/shipment_cost_not_found/);
  await expect(as(VIEWER, () => db.query('SELECT public.pay_shipment_cost($1, $2, $3, $4)', [TENANT, SHIP, BROKER, CASH])))
    .rejects.toThrow(/permission_denied/);
  for (const category of ['shipment_cost_payment', 'vendor_invoice_payment']) {
    await expect(as(ADMIN, () => db.query(`SELECT public.post_manual_cash_transaction($1, $2, $3, 'out', 5, $4)`,
      [TENANT, `MAN-${category}`, CASH, category]))).rejects.toThrow(/cash_category_reserved/);
  }
  await expect(as(ADMIN, () => db.query('SELECT * FROM private.shipment_payables($1, $2)', [TENANT, SHIP])))
    .rejects.toThrow(/permission denied/);
  expect(await balance('2200')).toBe(1040);
});
