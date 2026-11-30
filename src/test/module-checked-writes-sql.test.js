// @vitest-environment node
import { afterAll, beforeAll, expect, it } from 'vitest';
import { replayMigrations } from './support/migrationReplay.js';

// 20261130090000: procurement, CRM, product, expense-category, shipment and collection-event writes need edit
// on the owning module, not just membership. Reads are unchanged.
const T = '00000000-0000-4000-8000-0000000000c1';
const ADMIN = '00000000-0000-4000-8000-0000000000c2';
const MEMBER = '00000000-0000-4000-8000-0000000000c3';
const VIEWER = '00000000-0000-4000-8000-0000000000c4';
let db;
let skipped;

const as = async (user) => {
  await db.exec('RESET ROLE');
  await db.query(`SELECT set_config('request.jwt.claim.sub', $1, false)`, [user]);
  await db.exec('SET ROLE authenticated');
};

beforeAll(async () => {
  ({ db, skipped } = await replayMigrations());
  await db.query(`SELECT set_config('request.jwt.claim.sub', $1, false)`, [ADMIN]);
  await db.exec(`
    INSERT INTO auth.users (id, email) VALUES ('${ADMIN}', 'a@example.test'), ('${MEMBER}', 'm@example.test'), ('${VIEWER}', 'v@example.test');
    ALTER TABLE public.tenants DISABLE TRIGGER USER;
    ALTER TABLE public.tenant_members DISABLE TRIGGER USER;
    INSERT INTO public.tenants (id, name, slug, created_by) VALUES ('${T}', 'Modules', 'modules', '${ADMIN}');
    INSERT INTO public.tenant_members (tenant_id, user_id, role) VALUES ('${T}', '${ADMIN}', 'admin'), ('${T}', '${MEMBER}', 'member'), ('${T}', '${VIEWER}', 'viewer');
    ALTER TABLE public.tenants ENABLE TRIGGER USER;
    ALTER TABLE public.tenant_members ENABLE TRIGGER USER;
  `);
}, 600000);
afterAll(async () => { await db?.close(); });

it('applies on the replayed repo schema and adds a restrictive policy per write command', async () => {
  expect(skipped).toEqual([]);
  const { rows } = await db.query(`SELECT count(*)::int n, count(DISTINCT tablename)::int t FROM pg_policies
    WHERE schemaname = 'public' AND policyname LIKE '%\\_module\\_%' AND permissive = 'RESTRICTIVE'`);
  expect(rows[0]).toEqual({ n: 81, t: 27 });
  const { rows: grant } = await db.query(`SELECT has_function_privilege('authenticated', 'private.can_edit_any_module(uuid,text[])', 'EXECUTE') a,
    has_function_privilege('anon', 'private.can_edit_any_module(uuid,text[])', 'EXECUTE') n`);
  expect(grant[0]).toEqual({ a: true, n: false });
});

it('lets a member write what their role edits and refuses finance-only records', async () => {
  await as(MEMBER);
  await db.query(`INSERT INTO public.customers (tenant_id, name) VALUES ($1, 'Əli')`, [T]);
  const vendor = (await db.query(`INSERT INTO public.vendors (tenant_id, name) VALUES ($1, 'Təchizatçı') RETURNING id`, [T])).rows[0].id;
  await db.query(`INSERT INTO public.purchase_orders (tenant_id, vendor_id, po_number) VALUES ($1, $2, 'PO-1')`, [T, vendor]);
  await db.query(`INSERT INTO public.crm_tasks (tenant_id, title) VALUES ($1, 'Zəng et')`, [T]);
  await expect(db.query(`INSERT INTO public.expense_categories (tenant_id, name) VALUES ($1, 'Kirayə')`, [T]))
    .rejects.toThrow(/row-level security/);
  // The member still reads the finance list it cannot write (reads are unchanged).
  await db.exec('RESET ROLE');
  await db.query(`INSERT INTO public.expense_categories (tenant_id, name) VALUES ($1, 'İcarə')`, [T]);
  await as(MEMBER);
  expect((await db.query(`SELECT count(*)::int n FROM public.expense_categories WHERE tenant_id = $1`, [T])).rows[0].n).toBe(1);
  expect((await db.query(`UPDATE public.expense_categories SET name = 'X' WHERE tenant_id = $1 RETURNING id`, [T])).rows).toEqual([]);
});

it('lets an admin write finance records and keeps a viewer read-only', async () => {
  await as(ADMIN);
  await db.query(`INSERT INTO public.expense_categories (tenant_id, name) VALUES ($1, 'Kommunal')`, [T]);
  await as(VIEWER);
  expect((await db.query(`SELECT count(*)::int n FROM public.customers WHERE tenant_id = $1`, [T])).rows[0].n).toBe(1);
  await expect(db.query(`INSERT INTO public.customers (tenant_id, name) VALUES ($1, 'Vəli')`, [T])).rejects.toThrow();
});

it('checks line tables through their parent and honours the company module list', async () => {
  await as(MEMBER);
  const po = (await db.query(`SELECT id FROM public.purchase_orders WHERE tenant_id = $1`, [T])).rows[0].id;
  await db.query(`UPDATE public.purchase_orders SET notes = 'yoxlandı' WHERE id = $1`, [po]);
  await db.exec('RESET ROLE');
  // The company switches modules on explicitly and leaves CRM and sales off: customer writes stop.
  await db.query(`INSERT INTO public.tenant_modules (tenant_id, module) VALUES ($1, 'procurement'), ($1, 'vendors')`, [T]);
  await as(MEMBER);
  await expect(db.query(`INSERT INTO public.customers (tenant_id, name) VALUES ($1, 'Rəna')`, [T])).rejects.toThrow(/row-level security/);
  await db.query(`UPDATE public.purchase_orders SET notes = 'hələ icazə var' WHERE id = $1`, [po]);
  await db.exec('RESET ROLE');
  await db.query(`DELETE FROM public.tenant_modules WHERE tenant_id = $1`, [T]);
});
