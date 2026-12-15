// @vitest-environment node
import { readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';
import { afterEach, beforeEach, expect, it } from 'vitest';

const tenant = '11111111-1111-4111-8111-111111111111';
const owner = '22222222-2222-4222-8222-222222222222';
const admin = '33333333-3333-4333-8333-333333333333';
const viewer = '44444444-4444-4444-8444-444444444444';
let db: PGlite;

beforeEach(async () => {
  db = new PGlite();
  await db.exec(`
    CREATE SCHEMA private;
    CREATE SCHEMA auth;
    CREATE ROLE anon;
    CREATE ROLE authenticated;
    CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS
      $$ SELECT nullif(current_setting('test.actor', true), '')::uuid $$;
    CREATE FUNCTION private.is_platform_admin(uuid) RETURNS boolean LANGUAGE sql AS $$ SELECT false $$;
    CREATE TYPE public.app_role AS ENUM ('owner','admin','member','viewer');
    CREATE TABLE public.tenants(id uuid PRIMARY KEY);
    CREATE TABLE public.tenant_members(
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(), tenant_id uuid REFERENCES public.tenants ON DELETE CASCADE,
      user_id uuid, role public.app_role NOT NULL, created_at timestamptz NOT NULL DEFAULT now(),
      UNIQUE(tenant_id,user_id)
    );
    CREATE TABLE auth.users(id uuid PRIMARY KEY, email text);
    CREATE TABLE public.profiles(id uuid PRIMARY KEY, active_tenant_id uuid, full_name text);
    CREATE TABLE public.tenant_invites(id uuid DEFAULT gen_random_uuid(), token text UNIQUE, email text,
      tenant_id uuid, role public.app_role, accepted_at timestamptz, expires_at timestamptz);
    CREATE FUNCTION private.is_tenant_admin(uuid,uuid) RETURNS boolean LANGUAGE sql STABLE AS
      $$ SELECT EXISTS(SELECT 1 FROM public.tenant_members WHERE tenant_id=$1 AND user_id=$2 AND role IN ('owner','admin')) $$;
    CREATE TABLE public.support_tickets(tenant_id uuid, title text);
    CREATE TABLE public.message_threads(tenant_id uuid, type text, ticket_id text, title text);
    -- As defined in 20261211094148: only a task thread with a ticket is a support conversation.
    CREATE FUNCTION private.is_support_thread(_type text, _ticket_id text) RETURNS boolean LANGUAGE sql IMMUTABLE AS
      $$ SELECT coalesce(_type = 'task' AND nullif(btrim(_ticket_id), '') IS NOT NULL, false) $$;
    GRANT EXECUTE ON FUNCTION private.is_support_thread(text, text) TO authenticated;
    GRANT USAGE ON SCHEMA private TO authenticated;
    GRANT SELECT, INSERT, UPDATE, DELETE ON public.support_tickets, public.message_threads TO authenticated;
    ALTER TABLE public.support_tickets ENABLE ROW LEVEL SECURITY;
    ALTER TABLE public.message_threads ENABLE ROW LEVEL SECURITY;
    CREATE POLICY test_base_tickets ON public.support_tickets TO authenticated USING (true) WITH CHECK (true);
    CREATE POLICY test_base_threads ON public.message_threads TO authenticated USING (true) WITH CHECK (true);
  `);
  await db.exec(await readFile(new URL('../../supabase/migrations/20261222090000_protect_tenant_owners.sql', import.meta.url), 'utf8'));
  await db.exec(await readFile(new URL('../../supabase/migrations/20261222090100_suspend_tenant_memberships.sql', import.meta.url), 'utf8'));
  await db.exec(await readFile(new URL('../../supabase/migrations/20261222090200_restrict_individual_support_access.sql', import.meta.url), 'utf8'));
  await db.query('INSERT INTO tenants VALUES ($1)', [tenant]);
  await db.query("INSERT INTO tenant_members(tenant_id,user_id,role) VALUES ($1,$2,'owner'),($1,$3,'admin')", [tenant, owner, admin]);
}, 30000);

it('limits support tickets and linked threads without changing ordinary messages or another tenant', async () => {
  const otherTenant = '55555555-5555-4555-8555-555555555555';
  await db.query('INSERT INTO tenants VALUES ($1)', [otherTenant]);
  await db.query("INSERT INTO auth.users VALUES ($1,'viewer@example.test')", [viewer]);
  const { rows: [member] } = await db.query<{ id: string }>(
    "INSERT INTO tenant_members(tenant_id,user_id,role) VALUES ($1,$3,'member'),($2,$3,'member') RETURNING id",
    [tenant, otherTenant, viewer],
  );
  await db.query("INSERT INTO support_tickets VALUES ($1,'Restricted'),($2,'Other tenant')", [tenant, otherTenant]);
  await db.query(
    "INSERT INTO message_threads VALUES ($1,'task','ticket','Linked'),($1,'direct',NULL,'Ordinary'),($1,'direct','ticket','Internal')",
    [tenant],
  );
  const restrict = (level: string) => db.query('SELECT set_support_access_restriction($1,$2,$3)', [tenant, member.id, level]);
  await signInAs(admin);
  await restrict('read_only');
  await signInAs(viewer);
  await db.exec('SET ROLE authenticated');
  expect((await db.query('SELECT title FROM support_tickets')).rows).toHaveLength(2);
  expect((await db.query("UPDATE support_tickets SET title='Edit' WHERE tenant_id=$1 RETURNING title", [tenant])).rows).toEqual([]);
  await db.exec('RESET ROLE');
  await signInAs(admin);
  await restrict('denied');
  await signInAs(viewer);
  await db.exec('SET ROLE authenticated');
  expect((await db.query('SELECT title FROM support_tickets')).rows).toEqual([{ title: 'Other tenant' }]);
  // Internal chats stay visible even when they carry a ticket reference; only the support thread is hidden.
  expect((await db.query('SELECT title FROM message_threads ORDER BY title')).rows).toEqual([{ title: 'Internal' }, { title: 'Ordinary' }]);
  await expect(restrict('role_default')).rejects.toThrow('permission_denied');
  await db.exec('RESET ROLE');
  await signInAs(admin);
  await restrict('role_default');
  await signInAs(viewer);
  await db.exec('SET ROLE authenticated');
  expect((await db.query('SELECT title FROM message_threads')).rows).toHaveLength(3);
}, 30000);

afterEach(async () => { await db?.close(); });
const signInAs = (id: string) => db.query("SELECT set_config('test.actor', $1, false)", [id]);

it('protects owner changes, preserves existing roles on invitation, and permits ordinary onboarding', async () => {
  await signInAs(admin);
  await expect(db.query("UPDATE tenant_members SET role='member' WHERE user_id=$1", [owner])).rejects.toThrow('tenant_owner_change_denied');
  await expect(db.query("DELETE FROM tenant_members WHERE user_id=$1", [owner])).rejects.toThrow('tenant_owner_change_denied');
  await signInAs(owner);
  await expect(db.query("UPDATE tenant_members SET role='member' WHERE user_id=$1", [owner])).rejects.toThrow('tenant_last_owner_required');
  await db.query("INSERT INTO auth.users VALUES ($1,'owner@example.test'),($2,'viewer@example.test')", [owner, viewer]);
  await db.query(`INSERT INTO tenant_invites(token,email,tenant_id,role,expires_at) VALUES
    ('existing','owner@example.test',$1,'viewer',now()+interval '1 day'),
    ('new','viewer@example.test',$1,'viewer',now()+interval '1 day')`, [tenant]);
  await db.query("SELECT accept_tenant_invite('existing')");
  expect((await db.query("SELECT role FROM tenant_members WHERE user_id=$1", [owner])).rows).toEqual([{ role: 'owner' }]);
  await signInAs(viewer);
  await db.query("SELECT accept_tenant_invite('new')");
  expect((await db.query("SELECT role FROM tenant_members WHERE user_id=$1", [viewer])).rows).toEqual([{ role: 'viewer' }]);
  await signInAs(owner);
  await db.query("UPDATE tenant_members SET role='owner' WHERE user_id=$1", [admin]);
  await db.query("UPDATE tenant_members SET role='member' WHERE user_id=$1", [owner]);
  await signInAs(admin);
  await expect(db.query("DELETE FROM tenant_members WHERE user_id=$1", [admin])).rejects.toThrow('tenant_last_owner_required');
  await db.query("DELETE FROM tenants WHERE id=$1", [tenant]);
  expect((await db.query("SELECT id FROM tenant_members")).rows).toEqual([]);
}, 30000);

it('suspends and restores only the selected company membership', async () => {
  const otherTenant = '55555555-5555-4555-8555-555555555555';
  await db.query('INSERT INTO tenants VALUES ($1)', [otherTenant]);
  await db.query("INSERT INTO auth.users VALUES ($1,'viewer@example.test')", [viewer]);
  await db.query("INSERT INTO profiles(id,active_tenant_id) VALUES ($1,$2)", [viewer, tenant]);
  const { rows: [member] } = await db.query<{ id: string }>(
    "INSERT INTO tenant_members(tenant_id,user_id,role) VALUES ($1,$3,'viewer'),($2,$3,'member') RETURNING id",
    [tenant, otherTenant, viewer],
  );
  const setSuspended = (value: boolean) => db.query('SELECT set_tenant_membership_suspended($1,$2,$3)', [tenant, member.id, value]);
  await signInAs(viewer);
  await expect(setSuspended(true)).rejects.toThrow('permission_denied');
  await signInAs(admin);
  await setSuspended(true);
  expect((await db.query('SELECT tenant_id,role FROM tenant_members WHERE user_id=$1', [viewer])).rows)
    .toEqual([{ tenant_id: otherTenant, role: 'member' }]);
  expect((await db.query('SELECT active_tenant_id FROM profiles WHERE id=$1', [viewer])).rows)
    .toEqual([{ active_tenant_id: otherTenant }]);
  expect((await db.query('SELECT id,role FROM list_suspended_tenant_members($1)', [tenant])).rows)
    .toEqual([{ id: member.id, role: 'viewer' }]);
  await db.query(`INSERT INTO tenant_invites(token,email,tenant_id,role,expires_at)
    VALUES ('pending','viewer@example.test',$1,'viewer',now()+interval '1 day')`, [tenant]);
  await signInAs(viewer);
  await expect(db.query("SELECT accept_tenant_invite('pending')")).rejects.toThrow('tenant_membership_suspended');
  await signInAs(admin);
  await setSuspended(false);
  expect((await db.query('SELECT id,role FROM tenant_members WHERE tenant_id=$1 AND user_id=$2', [tenant, viewer])).rows)
    .toEqual([{ id: member.id, role: 'viewer' }]);
  expect((await db.query('SELECT id FROM list_suspended_tenant_members($1)', [tenant])).rows).toEqual([]);
}, 30000);
