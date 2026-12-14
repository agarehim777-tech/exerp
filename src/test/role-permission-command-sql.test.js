// @vitest-environment node
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { replayMigrations } from './support/migrationReplay.js';

// 20261215100000: the shared role permission matrix is changed through a platform-admin command, because
// signed-in users have no write grant on role_permissions.
const T = '00000000-0000-4000-8000-0000000002a1';
const ADMIN = '00000000-0000-4000-8000-0000000002a2';
const VIEWER = '00000000-0000-4000-8000-0000000002a3';
const PLATFORM = '00000000-0000-4000-8000-0000000002a4';
const W = '00000000-0000-4000-8000-0000000002b1';
const P = '00000000-0000-4000-8000-0000000002b2';
let db;
let skipped;

const as = async (user) => {
  await db.exec('RESET ROLE');
  await db.query(`SELECT set_config('request.jwt.claim.sub', $1, false)`, [user]);
  await db.exec('SET ROLE authenticated');
};
const asOwner = async () => { await db.exec('RESET ROLE'); };
const one = async (sql, params) => (await db.query(sql, params)).rows[0];
const refuse = async (sql, params, pattern) => {
  await db.exec('SAVEPOINT s');
  await expect(db.query(sql, params)).rejects.toThrow(pattern);
  await db.exec('ROLLBACK TO SAVEPOINT s');
};

beforeAll(async () => {
  ({ db, skipped } = await replayMigrations());
  await db.query(`SELECT set_config('request.jwt.claim.sub', $1, false)`, [ADMIN]);
  await db.exec(`
    INSERT INTO auth.users (id, email) VALUES ('${ADMIN}', 'a@example.test'), ('${VIEWER}', 'v@example.test'), ('${PLATFORM}', 'p@example.test');
    ALTER TABLE public.tenants DISABLE TRIGGER USER;
    ALTER TABLE public.tenant_members DISABLE TRIGGER USER;
    INSERT INTO public.tenants (id, name, slug, created_by) VALUES ('${T}', 'Yazı', 'yazi', '${ADMIN}');
    INSERT INTO public.tenant_members (tenant_id, user_id, role) VALUES ('${T}', '${ADMIN}', 'admin'), ('${T}', '${VIEWER}', 'viewer');
    ALTER TABLE public.tenants ENABLE TRIGGER USER;
    ALTER TABLE public.tenant_members ENABLE TRIGGER USER;
    SET session_replication_role = replica;
    INSERT INTO public.warehouses (id, tenant_id, code, name) VALUES ('${W}', '${T}', 'W1', 'Əsas anbar');
    INSERT INTO public.products (id, tenant_id, sku, name) VALUES ('${P}', '${T}', 'SKU-1', 'Məhsul');
    INSERT INTO public.stock_balances (tenant_id, warehouse_id, product_id, on_hand, minimum_level) VALUES ('${T}', '${W}', '${P}', 7, 0);
    SET session_replication_role = origin;
  `);
  const platformTable = (await one(`SELECT to_regclass('public.platform_admins') t`)).t;
  if (platformTable) await db.query(`INSERT INTO public.platform_admins (user_id) VALUES ($1)`, [PLATFORM]);
  await db.exec('BEGIN');
}, 600000);
afterAll(async () => { await db?.close(); });

it('applies on the replayed repo schema', () => {
  expect(skipped).toEqual([]);
});

describe('role permissions', () => {
  it('cannot be changed by a company admin, directly or through the command', async () => {
    await as(ADMIN);
    await refuse(`INSERT INTO public.role_permissions (role, module, can_view, can_edit) VALUES ('member', 'zz', true, true)`, [], /permission denied/);
    await refuse(`SELECT public.set_role_permission('member', 'stock', true, true)`, [], 'permission_denied');
  });

  it('is changed by a platform admin, edit implies view, and the owner row is fixed', async () => {
    await as(PLATFORM);
    const isPlatform = (await one('SELECT private.is_platform_admin($1) ok', [PLATFORM])).ok;
    expect(isPlatform).toBe(true);
    await db.query(`SELECT public.set_role_permission('member', 'zz_module', false, true)`);
    await asOwner();
    expect(await one(`SELECT can_view, can_edit FROM public.role_permissions WHERE role = 'member' AND module = 'zz_module'`)).toEqual({ can_view: true, can_edit: true });
    await as(PLATFORM);
    await db.query(`SELECT public.set_role_permission('member', 'zz_module', true, false)`);
    await asOwner();
    expect(await one(`SELECT can_view, can_edit FROM public.role_permissions WHERE role = 'member' AND module = 'zz_module'`)).toEqual({ can_view: true, can_edit: false });
    await as(PLATFORM);
    await refuse(`SELECT public.set_role_permission('owner', 'stock', false, false)`, [], 'owner_permissions_fixed');
  });
});
