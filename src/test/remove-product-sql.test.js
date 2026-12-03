// @vitest-environment node
import { afterAll, beforeAll, expect, it } from 'vitest';
import { replayMigrations } from './support/migrationReplay.js';

// "Sil" on a product (20261203110000): an unused product is deleted, one with sales or stock history is
// archived so the history keeps it, one with stock left is refused; nobody without warehouse edit removes any.
const TENANT = '00000000-0000-4000-8000-0000000000e1';
const ADMIN = '00000000-0000-4000-8000-0000000000e2';
const VIEWER = '00000000-0000-4000-8000-0000000000e3';
const WAREHOUSE = '00000000-0000-4000-8000-0000000000e4';

let db;
let skipped;
const one = async (sql, params) => (await db.query(sql, params)).rows[0];
const seed = (sql) => db.exec(`SET session_replication_role = replica; ${sql}; SET session_replication_role = origin;`);
const as = async (user) => {
  await db.exec('RESET ROLE');
  await db.query(`SELECT set_config('request.jwt.claim.sub', $1, false)`, [user]);
  await db.exec('SET ROLE authenticated');
};
let n = 0;
async function product(extraSql = (id) => '') {
  const id = crypto.randomUUID();
  n += 1;
  await db.exec('RESET ROLE');
  await seed(`INSERT INTO public.products (id, tenant_id, sku, name, created_by, is_active)
    VALUES ('${id}', '${TENANT}', 'K-${n}', 'Məhsul ${n}', '${ADMIN}', true); ${extraSql(id)}`);
  return id;
}
const remove = (id) => db.query('SELECT public.remove_product($1) AS outcome', [id]).then((r) => r.rows[0].outcome);
const state = async (id) => {
  await db.exec('RESET ROLE');
  return one('SELECT is_active FROM public.products WHERE id = $1', [id]);
};

beforeAll(async () => {
  ({ db, skipped } = await replayMigrations());
  await seed(`
    INSERT INTO auth.users (id, email) VALUES ('${ADMIN}', 'p-admin@example.test'), ('${VIEWER}', 'p-viewer@example.test');
    INSERT INTO public.tenants (id, name, slug, created_by) VALUES ('${TENANT}', 'Məhsul', 'mehsul', '${ADMIN}');
    INSERT INTO public.tenant_members (tenant_id, user_id, role) VALUES ('${TENANT}', '${ADMIN}', 'admin'), ('${TENANT}', '${VIEWER}', 'viewer');
    INSERT INTO public.warehouses (id, tenant_id, code, name, is_active, created_by) VALUES ('${WAREHOUSE}', '${TENANT}', 'W1', 'Əsas', true, '${ADMIN}')`);
}, 600000);
afterAll(async () => { await db?.close(); });

it('applies on the replayed repo schema', () => {
  expect(skipped).toEqual([]);
});

it('deletes a product nothing refers to', async () => {
  const id = await product();
  await as(ADMIN);
  expect(await remove(id)).toBe('deleted');
  expect(await state(id)).toBeUndefined();
});

it('refuses a product with stock and changes nothing', async () => {
  const id = await product((pid) => `INSERT INTO public.stock_balances (tenant_id, warehouse_id, product_id, on_hand, reserved, problem_qty, avg_cost)
    VALUES ('${TENANT}', '${WAREHOUSE}', '${pid}', 3, 0, 0, 10)`);
  await as(ADMIN);
  await expect(remove(id)).rejects.toThrow('product_has_stock');
  expect(await state(id)).toEqual({ is_active: true });
});

it('archives a product whose stock is gone but whose movements remain', async () => {
  const id = await product((pid) => `
    INSERT INTO public.stock_balances (tenant_id, warehouse_id, product_id, on_hand, reserved, problem_qty, avg_cost)
      VALUES ('${TENANT}', '${WAREHOUSE}', '${pid}', 0, 0, 0, 10);
    INSERT INTO public.stock_movements (tenant_id, warehouse_id, product_id, movement_type, quantity, created_by)
      VALUES ('${TENANT}', '${WAREHOUSE}', '${pid}', 'receipt', 2, '${ADMIN}')`);
  await as(ADMIN);
  expect(await remove(id)).toBe('archived');
  expect(await state(id)).toEqual({ is_active: false });
});

it('archives a sold product instead of cutting its order lines loose', async () => {
  const order = crypto.randomUUID();
  const id = await product((pid) => `
    INSERT INTO public.orders (id, tenant_id, order_no, status, total, created_by) VALUES ('${order}', '${TENANT}', 'SF-P1', 'confirmed', 10, '${ADMIN}');
    INSERT INTO public.order_items (order_id, tenant_id, product_id, description, qty, unit_price, line_total)
      VALUES ('${order}', '${TENANT}', '${pid}', 'Məhsul', 1, 10, 10)`);
  await as(ADMIN);
  expect(await remove(id)).toBe('archived');
  await db.exec('RESET ROLE');
  expect((await one('SELECT product_id FROM public.order_items WHERE order_id = $1', [order])).product_id).toBe(id);
});

it('lets nobody without warehouse edit remove a product', async () => {
  const id = await product();
  await as(VIEWER);
  await expect(remove(id)).rejects.toThrow('permission_denied');
  expect(await state(id)).toEqual({ is_active: true });
});
