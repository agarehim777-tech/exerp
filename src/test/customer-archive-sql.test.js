// @vitest-environment node
import { afterAll, beforeAll, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { replayMigrations } from './support/migrationReplay.js';

// 20261203130000: "Sil" on a customer archives one with any history (sales kept their customer, CRM history
// was deleted with it before) and deletes only an unused one; the FİN moves from the CRM's JSON note into
// customers.fin, the one column every screen reads.
const TENANT = '00000000-0000-4000-8000-0000000000a1';
const ADMIN = '00000000-0000-4000-8000-0000000000a2';
const VIEWER = '00000000-0000-4000-8000-0000000000a3';

let db;
let skipped;
const one = async (sql, params) => (await db.query(sql, params)).rows[0];
const seed = (sql) => db.exec(`SET session_replication_role = replica; ${sql}; SET session_replication_role = origin;`);
const as = async (user) => {
  await db.exec('RESET ROLE');
  await db.query(`SELECT set_config('request.jwt.claim.sub', $1, false)`, [user]);
  await db.exec('SET ROLE authenticated');
};
async function customer(extra = (/** @type {string} */ _id) => '') {
  const id = crypto.randomUUID();
  await db.exec('RESET ROLE');
  await seed(`INSERT INTO public.customers (id, tenant_id, name, created_by) VALUES ('${id}', '${TENANT}', 'Müştəri ${id.slice(0, 4)}', '${ADMIN}'); ${extra(id)}`);
  return id;
}
const remove = (id) => db.query('SELECT public.remove_customer($1) AS outcome', [id]).then((r) => r.rows[0].outcome);
const row = async (id) => { await db.exec('RESET ROLE'); return one('SELECT archived_at IS NOT NULL AS archived FROM public.customers WHERE id = $1', [id]); };

beforeAll(async () => {
  ({ db, skipped } = await replayMigrations());
  await seed(`
    INSERT INTO auth.users (id, email) VALUES ('${ADMIN}', 'c-admin@example.test'), ('${VIEWER}', 'c-viewer@example.test');
    INSERT INTO public.tenants (id, name, slug, created_by) VALUES ('${TENANT}', 'Müştəri', 'musteri', '${ADMIN}');
    INSERT INTO public.tenant_members (tenant_id, user_id, role) VALUES ('${TENANT}', '${ADMIN}', 'admin'), ('${TENANT}', '${VIEWER}', 'viewer')`);
}, 600000);
afterAll(async () => { await db?.close(); });

it('applies on the replayed repo schema', () => {
  expect(skipped).toEqual([]);
});

it('deletes a customer nothing refers to', async () => {
  const id = await customer();
  await as(ADMIN);
  expect(await remove(id)).toBe('deleted');
  expect(await row(id)).toBeUndefined();
});

it('archives a customer with a sale and keeps the sale linked', async () => {
  const order = crypto.randomUUID();
  const id = await customer((cid) => `INSERT INTO public.orders (id, tenant_id, order_no, status, total, customer_id, created_by)
    VALUES ('${order}', '${TENANT}', 'SF-C1', 'confirmed', 10, '${cid}', '${ADMIN}')`);
  await as(ADMIN);
  expect(await remove(id)).toBe('archived');
  expect(await row(id)).toEqual({ archived: true });
  expect((await one('SELECT customer_id FROM public.orders WHERE id = $1', [order])).customer_id).toBe(id);
});

it('archives a customer with only CRM history instead of deleting the history', async () => {
  const id = await customer((cid) => `INSERT INTO public.crm_activities (tenant_id, customer_id, type, subject)
    VALUES ('${TENANT}', '${cid}', 'call', 'Zəng')`);
  await as(ADMIN);
  expect(await remove(id)).toBe('archived');
  await db.exec('RESET ROLE');
  expect((await one('SELECT count(*)::int AS n FROM public.crm_activities WHERE customer_id = $1', [id])).n).toBe(1);
});

it('lets nobody without CRM edit remove a customer', async () => {
  const id = await customer();
  await as(VIEWER);
  await expect(remove(id)).rejects.toThrow('permission_denied');
  expect(await row(id)).toEqual({ archived: false });
});

it('moves the FİN out of the CRM note into customers.fin and survives a broken note', async () => {
  const sql = readFileSync('supabase/migrations/20261203130000_customer_archive_and_fin.sql', 'utf8');
  await db.exec('RESET ROLE');
  await db.query(`SELECT set_config('request.jwt.claim.sub', $1, false)`, [ADMIN]);
  const good = await customer((cid) => `UPDATE public.customers SET notes = '__crm_meta__:{"fin_code":"ab12cd3"}' WHERE id = '${cid}'`);
  const kept = await customer((cid) => `UPDATE public.customers SET fin = 'OLD1234', notes = '__crm_meta__:{"fin_code":"NEW5678"}' WHERE id = '${cid}'`);
  const broken = await customer((cid) => `UPDATE public.customers SET notes = '__crm_meta__:{broken' WHERE id = '${cid}'`);
  await db.exec(sql.slice(sql.indexOf('UPDATE public.customers'), sql.indexOf('CREATE OR REPLACE FUNCTION public.remove_customer')));
  const fins = async (id) => (await one('SELECT fin FROM public.customers WHERE id = $1', [id])).fin;
  expect(await fins(good)).toBe('AB12CD3');
  expect(await fins(kept)).toBe('OLD1234');
  expect(await fins(broken)).toBeNull();
});
