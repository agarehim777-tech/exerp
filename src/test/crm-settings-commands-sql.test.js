// @vitest-environment node
import { afterAll, beforeAll, expect, it } from 'vitest';
import { replayMigrations } from './support/migrationReplay.js';

// Server commands behind the CRM and settings pages: quote conversion (sales edit since 20261201090000),
// the customer card and sales metrics (company members only), and module switching (platform admins only).
const T = '00000000-0000-4000-8000-0000000000a1';
const OTHER = '00000000-0000-4000-8000-0000000000a9';
const ADMIN = '00000000-0000-4000-8000-0000000000a2';
const MEMBER = '00000000-0000-4000-8000-0000000000a3';
const VIEWER = '00000000-0000-4000-8000-0000000000a4';
const OUTSIDER = '00000000-0000-4000-8000-0000000000a5';
let db;
let skipped;
let customer;

const as = async (user) => {
  await db.exec('RESET ROLE');
  await db.query(`SELECT set_config('request.jwt.claim.sub', $1, false)`, [user]);
  await db.exec('SET ROLE authenticated');
};
const asOwner = async () => { await db.exec('RESET ROLE'); };
const one = async (sql, params) => (await db.query(sql, params)).rows[0];
const quote = async (no) => {
  await asOwner();
  const { id } = await one(`INSERT INTO public.quotes (tenant_id, number, customer_id, subtotal, total) VALUES ($1, $2, $3, 120, 120) RETURNING id`, [T, no, customer]);
  await db.query(`INSERT INTO public.quote_items (quote_id, description, qty, unit_price, line_total, sort_order) VALUES
    ($1, 'Quraşdırma', 1, 100, 100, 0), ($1, 'Çatdırılma', 2, 10, 20, 1)`, [id]);
  return id;
};
const convert = (id) => db.query('SELECT public.convert_quote_to_order($1) id', [id]).then((r) => r.rows[0].id);

beforeAll(async () => {
  ({ db, skipped } = await replayMigrations());
  await db.query(`SELECT set_config('request.jwt.claim.sub', $1, false)`, [ADMIN]);
  await db.exec(`
    INSERT INTO auth.users (id, email) VALUES ('${ADMIN}', 'a@example.test'), ('${MEMBER}', 'm@example.test'),
      ('${VIEWER}', 'v@example.test'), ('${OUTSIDER}', 'o@example.test');
    ALTER TABLE public.tenants DISABLE TRIGGER USER;
    ALTER TABLE public.tenant_members DISABLE TRIGGER USER;
    INSERT INTO public.tenants (id, name, slug, created_by) VALUES ('${T}', 'CRM', 'crm', '${ADMIN}'),
      ('${OTHER}', 'Başqa', 'basqa', '${OUTSIDER}');
    INSERT INTO public.tenant_members (tenant_id, user_id, role) VALUES ('${T}', '${ADMIN}', 'admin'),
      ('${T}', '${MEMBER}', 'member'), ('${T}', '${VIEWER}', 'viewer'), ('${OTHER}', '${OUTSIDER}', 'owner');
    ALTER TABLE public.tenants ENABLE TRIGGER USER;
    ALTER TABLE public.tenant_members ENABLE TRIGGER USER;
  `);
  customer = (await one(`INSERT INTO public.customers (tenant_id, name) VALUES ($1, 'Əli Məmmədov') RETURNING id`, [T])).id;
}, 600000);
afterAll(async () => { await db?.close(); });

it('applies on the replayed repo schema', () => {
  expect(skipped).toEqual([]);
});

it('converts a quote into one order with its lines, and a retry returns the same order', async () => {
  const id = await quote('Q-1');
  await as(MEMBER);
  const order = await convert(id);
  expect(await convert(id)).toBe(order);
  await asOwner();
  expect(await one(`SELECT customer_id, total::float total, quote_id FROM public.orders WHERE id = $1`, [order]))
    .toEqual({ customer_id: customer, total: 120, quote_id: id });
  const { rows } = await db.query(`SELECT description, qty::float qty, line_total::float line_total FROM public.order_items WHERE order_id = $1 ORDER BY line_no`, [order]);
  expect(rows).toEqual([{ description: 'Quraşdırma', qty: 1, line_total: 100 }, { description: 'Çatdırılma', qty: 2, line_total: 20 }]);
  expect((await one('SELECT status FROM public.quotes WHERE id = $1', [id])).status).toBe('accepted');
});

it('refuses quote conversion to viewers, outsiders and members without sales edit', async () => {
  const id = await quote('Q-2');
  await as(VIEWER);
  await expect(convert(id)).rejects.toThrow();
  await as(OUTSIDER);
  await expect(convert(id)).rejects.toThrow('forbidden');
  await asOwner();
  await db.query(`UPDATE public.role_permissions SET can_edit = false WHERE role = 'member' AND module = 'sales'`);
  try {
    await as(MEMBER);
    await expect(convert(id)).rejects.toThrow('permission_denied');
  } finally {
    await asOwner();
    await db.query(`UPDATE public.role_permissions SET can_edit = true WHERE role = 'member' AND module = 'sales'`);
  }
  expect((await one('SELECT count(*)::int n FROM public.orders WHERE quote_id = $1', [id])).n).toBe(0);
});

it('shows the customer card and sales metrics to the company only', async () => {
  await as(VIEWER);
  const card = (await one('SELECT public.customer_360($1) c', [customer])).c;
  expect(card.customer).toMatchObject({ id: customer, name: 'Əli Məmmədov' });
  await db.query('SELECT * FROM public.customer_sales_metrics($1)', [T]);
  await as(OUTSIDER);
  await expect(db.query('SELECT public.customer_360($1)', [customer])).rejects.toThrow('forbidden');
  await expect(db.query('SELECT * FROM public.customer_sales_metrics($1)', [T])).rejects.toThrow('permission_denied');
  // The older snapshot command is not callable from the app at all.
  await expect(db.query('SELECT public.customer_360_snapshot($1, $2)', [T, customer])).rejects.toThrow(/permission denied/);
});

it('lets only platform admins switch company modules', async () => {
  await as(ADMIN);
  await expect(db.query(`SELECT public.platform_set_tenant_modules($1, ARRAY['crm'])`, [T])).rejects.toThrow('forbidden');
  await as(OUTSIDER);
  await expect(db.query(`SELECT public.platform_set_tenant_modules($1, ARRAY['crm'])`, [T])).rejects.toThrow('forbidden');
  await asOwner();
  expect((await one('SELECT count(*)::int n FROM public.tenant_modules WHERE tenant_id = $1', [T])).n).toBe(0);
});
