// @vitest-environment node
import { afterAll, beforeAll, expect, it } from 'vitest';
import { replayMigrations } from './support/migrationReplay.js';

// 20261214090000: a stocktake document copies a warehouse's book quantities, takes the counted quantities and,
// once posted, books each difference like a manual count correction (surplus 2050/4900, shortage 6300/2050).
const FILE = '20261214090000_stock_counts.sql';
const TENANT = '00000000-0000-4000-8000-0000000003c1';
const ADMIN = '00000000-0000-4000-8000-0000000003c2';
const VIEWER = '00000000-0000-4000-8000-0000000003c3';
const WAREHOUSE = '00000000-0000-4000-8000-0000000003c4';
const OTHER = '00000000-0000-4000-8000-0000000003c5';
const CHAIR = '00000000-0000-4000-8000-0000000003d1';
const TABLE = '00000000-0000-4000-8000-0000000003d2';
const LAMP = '00000000-0000-4000-8000-0000000003d3';
const SOFA = '00000000-0000-4000-8000-0000000003d4';

let db;
let skipped;
let countId;
const one = async (sql, params) => (await db.query(sql, params)).rows[0];
const seed = (sql) => db.exec(`SET session_replication_role = replica; ${sql}; SET session_replication_role = origin;`);
const as = (user) => db.query(`SELECT set_config('request.jwt.claim.sub', $1, false)`, [user]);
const error = async (sql, params) => {
  await db.exec('SAVEPOINT attempt');
  try { await db.query(sql, params); await db.exec('RELEASE SAVEPOINT attempt'); return null; } catch (e) {
    await db.exec('ROLLBACK TO SAVEPOINT attempt'); return e.message;
  }
};
const onHand = async (product, warehouse = WAREHOUSE) => Number((await one(
  'SELECT on_hand FROM public.stock_balances WHERE tenant_id = $1 AND warehouse_id = $2 AND product_id = $3',
  [TENANT, warehouse, product]))?.on_hand ?? 0);
const balance = async (code) => Number((await one(`SELECT coalesce(sum(l.debit - l.credit), 0) AS b FROM public.journal_lines l
  JOIN public.journal_entries e ON e.id = l.entry_id JOIN public.chart_of_accounts a ON a.id = l.account_id
  WHERE e.tenant_id = $1 AND e.posted AND a.code = $2`, [TENANT, code])).b);
const inventoryCheck = async () => (await one('SELECT private.ledger_reconciliation($1) AS r', [TENANT])).r
  .find((item) => item.key === 'inventory');
const save = (product, qty) => db.query('SELECT public.save_stock_count_line($1, $2, $3, $4)', [TENANT, countId, product, qty]);

beforeAll(async () => {
  ({ db, skipped } = await replayMigrations());
  await seed(`
    INSERT INTO auth.users (id, email) VALUES ('${ADMIN}', 'count@example.test'), ('${VIEWER}', 'countviewer@example.test');
    INSERT INTO public.tenants (id, name, slug, created_by) VALUES ('${TENANT}', 'Sayım', 'sayim', '${ADMIN}');
    INSERT INTO public.tenant_members (tenant_id, user_id, role) VALUES ('${TENANT}', '${ADMIN}', 'admin'), ('${TENANT}', '${VIEWER}', 'viewer');
    INSERT INTO public.warehouses (id, tenant_id, code, name, is_active, created_by) VALUES
      ('${WAREHOUSE}', '${TENANT}', 'W1', 'Əsas anbar', true, '${ADMIN}'), ('${OTHER}', '${TENANT}', 'W2', 'İkinci anbar', true, '${ADMIN}');
    INSERT INTO public.products (id, tenant_id, sku, name, price, cost_price, minimum_stock, created_by) VALUES
      ('${CHAIR}', '${TENANT}', 'C-1', 'Stul', 20, 5, 0, '${ADMIN}'),
      ('${TABLE}', '${TENANT}', 'T-1', 'Masa', 50, 20, 0, '${ADMIN}'),
      ('${LAMP}', '${TENANT}', 'L-1', 'Lampa', 15, 7, 0, '${ADMIN}'),
      ('${SOFA}', '${TENANT}', 'S-1', 'Divan', 300, 100, 0, '${ADMIN}')`);
  await as(ADMIN);
  await db.query(`SELECT public.receive_stock($1, $2, $3, 10, 5, 'manual_receipt', NULL, 'Q-1')`, [TENANT, WAREHOUSE, CHAIR]);
  await db.query(`SELECT public.receive_stock($1, $2, $3, 4, 20, 'manual_receipt', NULL, 'Q-2')`, [TENANT, WAREHOUSE, TABLE]);
  await db.query(`SELECT public.receive_stock($1, $2, $3, 5, 100, 'manual_receipt', NULL, 'Q-3')`, [TENANT, WAREHOUSE, SOFA]);
  await db.query(`SELECT public.receive_stock($1, $2, $3, 2, 5, 'manual_receipt', NULL, 'Q-4')`, [TENANT, OTHER, CHAIR]);
  await db.exec('BEGIN');
}, 600000);
afterAll(async () => { await db?.close(); });

it('applies on the replayed repo schema', () => {
  expect(skipped.map((row) => row.file)).not.toContain(FILE);
});

it('opens one draft per warehouse with its book quantities', async () => {
  countId = (await one('SELECT public.start_stock_count($1, $2, $3) AS id', [TENANT, WAREHOUSE, 'İl sonu'])).id;
  const header = await one('SELECT count_no, status, note FROM public.stock_counts WHERE id = $1', [countId]);
  expect(header).toEqual({ count_no: 'SAY-0001', status: 'draft', note: 'İl sonu' });
  const lines = (await db.query('SELECT product_id, system_qty::float8 AS q, counted_qty FROM public.stock_count_lines WHERE count_id = $1 ORDER BY product_id', [countId])).rows;
  expect(lines).toEqual([
    { product_id: CHAIR, q: 10, counted_qty: null },
    { product_id: TABLE, q: 4, counted_qty: null },
    { product_id: SOFA, q: 5, counted_qty: null },
  ]);
  expect(await error('SELECT public.start_stock_count($1, $2)', [TENANT, WAREHOUSE])).toMatch(/stock_count_open/);
  expect(await error('SELECT public.post_stock_count($1, $2)', [TENANT, countId])).toMatch(/stock_count_empty/);
});

it('posts surplus and shortage at cost and leaves uncounted products alone', async () => {
  const stockBefore = await inventoryCheck();
  await save(CHAIR, 12); // +2 at the average cost 5
  await save(TABLE, 1); //  −3 at the FIFO cost 20
  await save(LAMP, 3); //   new line, +3 at the cost price 7 (no balance yet)
  await save(TABLE, null);
  await save(TABLE, 1);
  expect(Number((await one('SELECT system_qty FROM public.stock_count_lines WHERE count_id = $1 AND product_id = $2', [countId, LAMP])).system_qty)).toBe(0);

  const result = (await one('SELECT public.post_stock_count($1, $2) AS r', [TENANT, countId])).r;
  expect(result).toMatchObject({ counted: 3, changed: 3, surplus_value: 31, shortage_value: 60 });
  expect([await onHand(CHAIR), await onHand(TABLE), await onHand(LAMP), await onHand(SOFA), await onHand(CHAIR, OTHER)])
    .toEqual([12, 1, 3, 5, 2]);
  expect(await balance('4900')).toBe(-31);
  expect(await balance('6300')).toBe(60);

  const moves = (await db.query(`SELECT product_id, quantity::float8 AS q, reference_type, note FROM public.stock_movements
    WHERE reference_id = $1 ORDER BY product_id`, [countId])).rows;
  expect(moves).toEqual([
    { product_id: CHAIR, q: 2, reference_type: 'manual_adjustment', note: 'Sayım SAY-0001' },
    { product_id: TABLE, q: -3, reference_type: 'manual_adjustment', note: 'Sayım SAY-0001' },
    { product_id: LAMP, q: 3, reference_type: 'manual_adjustment', note: 'Sayım SAY-0001' },
  ]);
  const line = await one('SELECT book_qty::float8 AS b, difference::float8 AS d, movement_id IS NOT NULL AS moved FROM public.stock_count_lines WHERE count_id = $1 AND product_id = $2', [countId, TABLE]);
  expect(line).toEqual({ b: 4, d: -3, moved: true });

  // Stock and 2050 moved by the same amount.
  const stockAfter = await inventoryCheck();
  expect(stockAfter.difference).toBe(stockBefore.difference);
  expect(stockAfter.register - stockBefore.register).toBe(-29);
});

it('is final once posted', async () => {
  expect(await one('SELECT status FROM public.stock_counts WHERE id = $1', [countId])).toEqual({ status: 'posted' });
  expect(await error('SELECT public.post_stock_count($1, $2)', [TENANT, countId])).toMatch(/stock_count_closed/);
  expect(await error('SELECT public.save_stock_count_line($1, $2, $3, 1)', [TENANT, countId, CHAIR])).toMatch(/stock_count_closed/);
  expect(await error('SELECT public.cancel_stock_count($1, $2)', [TENANT, countId])).toMatch(/stock_count_closed/);
});

it('compares with the book quantity at posting time', async () => {
  const second = (await one('SELECT public.start_stock_count($1, $2) AS id', [TENANT, WAREHOUSE])).id;
  expect((await one('SELECT count_no FROM public.stock_counts WHERE id = $1', [second])).count_no).toBe('SAY-0002');
  await db.query('SELECT public.save_stock_count_line($1, $2, $3, 12)', [TENANT, second, CHAIR]);
  // A sale or receipt during the count: 3 more chairs arrive after the list was made.
  await db.query(`SELECT public.receive_stock($1, $2, $3, 3, 5, 'manual_receipt', NULL, 'Q-5')`, [TENANT, WAREHOUSE, CHAIR]);
  const result = (await one('SELECT public.post_stock_count($1, $2) AS r', [TENANT, second])).r;
  expect(result).toMatchObject({ counted: 1, changed: 1, shortage_value: 15 });
  expect(await onHand(CHAIR)).toBe(12);
});

it('cancels a draft and refuses bad input and other users', async () => {
  const third = (await one('SELECT public.start_stock_count($1, $2) AS id', [TENANT, OTHER])).id;
  expect(await error('SELECT public.save_stock_count_line($1, $2, $3, -1)', [TENANT, third, CHAIR])).toMatch(/invalid_stock_quantity/);
  expect(await error('SELECT public.save_stock_count_line($1, $2, $3, 1)', [TENANT, third, crypto.randomUUID()])).toMatch(/invalid_stock_scope/);
  await as(VIEWER);
  expect(await error('SELECT public.save_stock_count_line($1, $2, $3, 1)', [TENANT, third, CHAIR])).toMatch(/permission_denied/);
  expect(await error('SELECT public.start_stock_count($1, $2)', [TENANT, WAREHOUSE])).toMatch(/permission_denied/);
  await as(ADMIN);
  await db.query('SELECT public.cancel_stock_count($1, $2)', [TENANT, third]);
  expect(await one('SELECT status FROM public.stock_counts WHERE id = $1', [third])).toEqual({ status: 'cancelled' });
  expect(await onHand(CHAIR, OTHER)).toBe(2);
  // A cancelled draft frees the warehouse for a new count.
  expect(await error('SELECT public.start_stock_count($1, $2)', [TENANT, OTHER])).toBeNull();
});
