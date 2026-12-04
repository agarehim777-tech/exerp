// @vitest-environment node
import { afterAll, beforeAll, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { replayMigrations } from './support/migrationReplay.js';

// 20261204090000: manual receipts, the CSV stock import and count corrections post to the general ledger
// (live: 2050 Mal ehtiyatları was 0 while the Anbar page valued stock at 25.391,80 ₼); low-stock risk rows are
// valued at cost; the credit payment Kassa note is Azerbaijani.
const TENANT = '00000000-0000-4000-8000-0000000000c1';
const ADMIN = '00000000-0000-4000-8000-0000000000c2';
const WAREHOUSE = '00000000-0000-4000-8000-0000000000c3';
const PRODUCT = '00000000-0000-4000-8000-0000000000c4';
const CASH = '00000000-0000-4000-8000-0000000000c5';

let db;
let skipped;
const one = async (sql, params) => (await db.query(sql, params)).rows[0];
const seed = (sql) => db.exec(`SET session_replication_role = replica; ${sql}; SET session_replication_role = origin;`);
const linesFor = async (sourceId) => (await db.query(`
  SELECT a.code, l.debit::float8 AS d, l.credit::float8 AS c FROM public.journal_lines l
    JOIN public.journal_entries e ON e.id = l.entry_id JOIN public.chart_of_accounts a ON a.id = l.account_id
   WHERE e.source_id = $1 AND e.source_type IN ('stock_receipt', 'stock_adjustment') AND e.posted
   ORDER BY a.code, l.debit, l.credit`, [sourceId])).rows.map((r) => `${r.code}:${r.d}/${r.c}`);

beforeAll(async () => {
  ({ db, skipped } = await replayMigrations());
  await seed(`
    INSERT INTO auth.users (id, email) VALUES ('${ADMIN}', 'stock-gl@example.test');
    INSERT INTO public.tenants (id, name, slug, created_by) VALUES ('${TENANT}', 'Anbar GL', 'anbar-gl', '${ADMIN}');
    INSERT INTO public.tenant_members (tenant_id, user_id, role) VALUES ('${TENANT}', '${ADMIN}', 'admin');
    INSERT INTO public.warehouses (id, tenant_id, code, name, is_active, created_by) VALUES ('${WAREHOUSE}', '${TENANT}', 'W', 'Anbar', true, '${ADMIN}');
    INSERT INTO public.products (id, tenant_id, sku, name, price, cost_price, minimum_stock, created_by)
      VALUES ('${PRODUCT}', '${TENANT}', 'P-GL', 'Divan', 100, 40, 50, '${ADMIN}');
    INSERT INTO public.cash_accounts (id, tenant_id, code, name, currency, type, opening_balance, is_active)
      VALUES ('${CASH}', '${TENANT}', 'K', 'Kassa', 'AZN', 'cash', 0, true)`);
  await db.query(`SELECT set_config('request.jwt.claim.sub', $1, false)`, [ADMIN]);
}, 600000);
afterAll(async () => { await db?.close(); });

it('applies on the replayed repo schema', () => {
  expect(skipped).toEqual([]);
});

it('posts a manual receipt to inventory against capital', async () => {
  const { id } = await one(`SELECT public.receive_stock($1, $2, $3, 3, 10, 'manual_receipt', NULL, 'Q-1') AS id`, [TENANT, WAREHOUSE, PRODUCT]);
  expect(await linesFor(id)).toEqual(['2050:30/0', '3000:0/30']);
  const entry = await one(`SELECT description, reference FROM public.journal_entries WHERE source_id = $1`, [id]);
  expect(entry).toEqual({ description: 'Anbara mədaxil', reference: 'Q-1' });
});

it('posts count corrections to other income and stock loss', async () => {
  const surplus = (await one(`SELECT public.post_manual_stock_movement($1, $2, $3, 'adjust', 2, 5) AS id`, [TENANT, WAREHOUSE, PRODUCT])).id;
  expect(await linesFor(surplus)).toEqual(['2050:10/0', '4900:0/10']);
  const shortage = (await one(`SELECT public.post_manual_stock_movement($1, $2, $3, 'adjust', -1) AS id`, [TENANT, WAREHOUSE, PRODUCT])).id;
  const lines = await linesFor(shortage);
  expect(lines).toHaveLength(2);
  expect(lines[0]).toMatch(/^2050:0\//);
  expect(lines[1]).toMatch(/^6300:/);
  expect(lines[1].split(':')[1].split('/')[0]).toBe(lines[0].split('/')[1]);
});

it('leaves purchasing and write-offs to their own postings', async () => {
  const { id } = await one(`SELECT public.receive_stock($1, $2, $3, 1, 10, 'production_batch', gen_random_uuid(), 'Hazır') AS id`, [TENANT, WAREHOUSE, PRODUCT]);
  expect(await linesFor(id)).toEqual([]);
});

it('values low-stock risk rows at cost', async () => {
  const rows = (await one('SELECT public.report_risk_rows($1, 20) AS r', [TENANT])).r;
  const stock = (Array.isArray(rows) ? rows : rows?.rows || []).find((row) => row.area === 'Anbar');
  const balance = await one('SELECT (on_hand - reserved - problem_qty)::float8 AS qty, avg_cost::float8 AS cost FROM public.stock_balances WHERE product_id = $1', [PRODUCT]);
  expect(Number(stock.amount)).toBeCloseTo(balance.qty * balance.cost, 2);
  expect(Number(stock.amount)).toBeLessThan(balance.qty * 100);
});

it('writes the credit payment note in Azerbaijani', async () => {
  const definition = (await one(`SELECT pg_get_functiondef('public.post_credit_payment(uuid,uuid,text,numeric,numeric,uuid,text,text)'::regprocedure) AS d`)).d;
  expect(definition).toContain("' kredit ödənişi'");
  expect(definition).not.toContain('credit payment');
});

it('backfills history once, skips locked periods, renames old notes and keeps the ledger balanced', async () => {
  const old = crypto.randomUUID();
  const locked = crypto.randomUUID();
  const imported = crypto.randomUUID();
  const note = crypto.randomUUID();
  await seed(`INSERT INTO public.stock_movements (id, tenant_id, warehouse_id, product_id, movement_type, quantity, unit_cost, reference_type, note, created_by, created_at)
    VALUES ('${old}', '${TENANT}', '${WAREHOUSE}', '${PRODUCT}', 'receipt', 4, 2.5, 'manual_receipt', 'Köhnə', '${ADMIN}', '2026-11-20'),
           ('${imported}', '${TENANT}', '${WAREHOUSE}', '${PRODUCT}', 'receipt', 10, 7, 'csv_import', 'İdxal', '${ADMIN}', '2026-11-21'),
           ('${locked}', '${TENANT}', '${WAREHOUSE}', '${PRODUCT}', 'receipt', 1, 9, 'manual_receipt', 'Bağlı', '${ADMIN}', '2026-06-10');
    INSERT INTO public.accounting_period_locks (tenant_id, period_start, period_end, status, locked_by)
      VALUES ('${TENANT}', '2026-06-01', '2026-06-30', 'locked', '${ADMIN}');
    INSERT INTO public.cash_transactions (id, tenant_id, account_id, direction, amount, currency, category, description, created_by)
      VALUES ('${note}', '${TENANT}', '${CASH}', 'in', 5, 'AZN', 'credit_payment', 'KR-7 credit payment', '${ADMIN}')`);
  const sql = readFileSync('supabase/migrations/20261204090000_inventory_ledger_posting.sql', 'utf8');
  const backfill = sql.slice(sql.indexOf('-- History:'));
  await db.exec(backfill);
  await db.exec(backfill);
  expect(await linesFor(old)).toEqual(['2050:10/0', '3000:0/10']);
  expect(await linesFor(imported)).toEqual(['2050:70/0', '3000:0/70']);
  expect(await linesFor(locked)).toEqual([]);
  expect((await one('SELECT description FROM public.cash_transactions WHERE id = $1', [note])).description).toBe('KR-7 kredit ödənişi');
  const totals = await one(`SELECT sum(l.debit)::float8 d, sum(l.credit)::float8 c FROM public.journal_lines l
    JOIN public.journal_entries e ON e.id = l.entry_id WHERE e.tenant_id = $1 AND e.posted`, [TENANT]);
  expect(totals.d).toBeCloseTo(totals.c, 2);
});
