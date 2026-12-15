// @vitest-environment node
import { afterAll, beforeAll, expect, it } from 'vitest';
import { replayMigrations } from './support/migrationReplay.js';

// 20261209110000: a cancelled vendor invoice is final. The page hid the actions, but the server let a
// procurement user set it back to draft/matched/approved and rewrite its lines, so it could be reopened and paid.
const FILE = '20261209110000_cancelled_vendor_invoice_terminal.sql';
const TENANT = '00000000-0000-4000-8000-0000000000f1';
const USER = '00000000-0000-4000-8000-0000000000f2';
const VENDOR = '00000000-0000-4000-8000-0000000000f3';
const PO = '00000000-0000-4000-8000-0000000000f4';
const LINE1 = '00000000-0000-4000-8000-0000000000f5';
const LINE2 = '00000000-0000-4000-8000-0000000000f6';

let db;
let skipped;
const header = (number) => JSON.stringify({ vendor_id: VENDOR, po_id: PO, invoice_number: number, invoice_date: '2026-12-09' });
const lines = (price = 5) => JSON.stringify([{ po_line_id: LINE1, qty_invoiced: 2, unit_price: price, tax_rate: 0 }]);
const newInvoice = async (number) => (await db.query(`SELECT public.save_vendor_invoice($1, NULL, $2, $3) AS r`,
  [TENANT, header(number), lines()])).rows[0].r.invoice_id;
const status = async (id) => (await db.query(`SELECT status::text AS s FROM public.vendor_invoices WHERE id = $1`, [id])).rows[0]?.s;

beforeAll(async () => {
  ({ db, skipped } = await replayMigrations());
  await db.exec(`
    SET session_replication_role = replica;
    INSERT INTO auth.users (id, email) VALUES ('${USER}', 'invoice@example.test');
    INSERT INTO public.tenants (id, name, slug, created_by) VALUES ('${TENANT}', 'Faktura', 'faktura', '${USER}');
    INSERT INTO public.vendors (id, tenant_id, name) VALUES ('${VENDOR}', '${TENANT}', 'Zavod');
    INSERT INTO public.purchase_orders (id, tenant_id, vendor_id, po_number, status, created_by)
      VALUES ('${PO}', '${TENANT}', '${VENDOR}', 'PO-F1', 'approved', '${USER}');
    INSERT INTO public.purchase_order_lines (id, po_id, line_no, product_sku, qty_ordered, unit_price)
      VALUES ('${LINE1}', '${PO}', 1, 'SKU-1', 10, 5), ('${LINE2}', '${PO}', 2, 'SKU-2', 4, 8);
    SET session_replication_role = origin;
    CREATE OR REPLACE FUNCTION private.has_module_access(_tenant uuid, _module text, _action text DEFAULT 'view')
      RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT true $$;
    CREATE OR REPLACE FUNCTION public.is_tenant_member(_tenant uuid, _user uuid) RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT true $$;
  `);
  await db.query(`SELECT set_config('request.jwt.claim.sub', $1, false)`, [USER]);
}, 240000);
afterAll(async () => { await db?.close(); });

it('applies on the replayed repo schema', () => {
  expect(skipped.map((row) => row.file)).not.toContain(FILE);
});

it('lets an open invoice change status and lines, then cancel', async () => {
  const id = await newInvoice('VF-1');
  await db.query(`UPDATE public.vendor_invoices SET status = 'matched' WHERE id = $1`, [id]);
  await db.query(`SELECT public.save_vendor_invoice($1, $2, $3, $4)`, [TENANT, id, header('VF-1A'), lines(6)]);
  await db.query(`UPDATE public.vendor_invoices SET status = 'cancelled' WHERE id = $1`, [id]);
  expect(await status(id)).toBe('cancelled');
  globalThis.cancelled = id;
});

it('refuses to reopen or edit a cancelled invoice', async () => {
  const id = globalThis.cancelled;
  for (const next of ['draft', 'matched', 'approved']) {
    await expect(db.query(`UPDATE public.vendor_invoices SET status = $2 WHERE id = $1`, [id, next]))
      .rejects.toThrow('cancelled_invoice_is_terminal');
  }
  await expect(db.query(`UPDATE public.vendor_invoices SET match_notes = 'x' WHERE id = $1`, [id]))
    .rejects.toThrow('cancelled_invoice_is_terminal');
  await expect(db.query(`SELECT public.save_vendor_invoice($1, $2, $3, $4)`, [TENANT, id, header('VF-1B'), lines(1)]))
    .rejects.toThrow('cancelled_invoice_is_terminal');
  await expect(db.query(`UPDATE public.vendor_invoice_lines SET unit_price = 1 WHERE invoice_id = $1`, [id]))
    .rejects.toThrow('cancelled_invoice_is_terminal');
  await expect(db.query(`INSERT INTO public.vendor_invoice_lines (invoice_id, po_line_id, qty_invoiced, unit_price) VALUES ($1, $2, 1, 1)`, [id, LINE2]))
    .rejects.toThrow('cancelled_invoice_is_terminal');
  await expect(db.query(`DELETE FROM public.vendor_invoice_lines WHERE invoice_id = $1`, [id]))
    .rejects.toThrow('cancelled_invoice_is_terminal');
  expect(await status(id)).toBe('cancelled');
});

it('still lets the purchase order line go (SET NULL) and the cancelled invoice be deleted', async () => {
  const id = globalThis.cancelled;
  await db.exec(`SET session_replication_role = origin`);
  await db.query(`DELETE FROM public.purchase_order_lines WHERE id = $1`, [LINE1]);
  const left = (await db.query(`SELECT po_line_id FROM public.vendor_invoice_lines WHERE invoice_id = $1`, [id])).rows;
  expect(left).toEqual([{ po_line_id: null }]);
  await db.query(`DELETE FROM public.vendor_invoices WHERE id = $1`, [id]);
  expect(await status(id)).toBeUndefined();
  expect((await db.query(`SELECT count(*)::int AS n FROM public.vendor_invoice_lines WHERE invoice_id = $1`, [id])).rows[0].n).toBe(0);
});
