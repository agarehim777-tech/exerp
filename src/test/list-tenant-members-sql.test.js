// @vitest-environment node
import { afterAll, beforeAll, expect, it } from 'vitest';
import { replayMigrations } from './support/migrationReplay.js';

// 20261201110000: the roles page lists the company's members (name, e-mail, role) through list_tenant_members,
// because tenant_members cannot embed profiles and profiles are readable only by their own user.
const T = '00000000-0000-4000-8000-0000000000d1';
const OTHER = '00000000-0000-4000-8000-0000000000d9';
const ADMIN = '00000000-0000-4000-8000-0000000000d2';
const MEMBER = '00000000-0000-4000-8000-0000000000d3';
const OUTSIDER = '00000000-0000-4000-8000-0000000000d4';
let db;
let skipped;

const as = async (user) => {
  await db.exec('RESET ROLE');
  await db.query(`SELECT set_config('request.jwt.claim.sub', $1, false)`, [user]);
  await db.exec('SET ROLE authenticated');
};
const list = (tenant = T) => db.query('SELECT * FROM public.list_tenant_members($1)', [tenant]).then((r) => r.rows);

beforeAll(async () => {
  ({ db, skipped } = await replayMigrations());
  await db.query(`SELECT set_config('request.jwt.claim.sub', $1, false)`, [ADMIN]);
  await db.exec(`
    INSERT INTO auth.users (id, email) VALUES ('${ADMIN}', 'admin@example.test'), ('${MEMBER}', 'member@example.test'),
      ('${OUTSIDER}', 'outsider@example.test');
    ALTER TABLE public.tenants DISABLE TRIGGER USER;
    ALTER TABLE public.tenant_members DISABLE TRIGGER USER;
    INSERT INTO public.tenants (id, name, slug, created_by) VALUES ('${T}', 'Üzvlər', 'uzvler', '${ADMIN}'),
      ('${OTHER}', 'Başqa', 'basqa-uzv', '${OUTSIDER}');
    INSERT INTO public.tenant_members (tenant_id, user_id, role) VALUES ('${T}', '${ADMIN}', 'admin'),
      ('${T}', '${MEMBER}', 'member'), ('${OTHER}', '${OUTSIDER}', 'owner');
    ALTER TABLE public.tenants ENABLE TRIGGER USER;
    ALTER TABLE public.tenant_members ENABLE TRIGGER USER;
    INSERT INTO public.profiles (id, email, full_name) VALUES ('${ADMIN}', 'admin@example.test', 'Aysel Admin')
      ON CONFLICT (id) DO UPDATE SET full_name = EXCLUDED.full_name;
  `);
}, 600000);
afterAll(async () => { await db?.close(); });

it('applies on the replayed repo schema and is not callable anonymously', async () => {
  expect(skipped).toEqual([]);
  const { rows } = await db.query(`SELECT has_function_privilege('anon', 'public.list_tenant_members(uuid)', 'EXECUTE') n,
    has_function_privilege('authenticated', 'public.list_tenant_members(uuid)', 'EXECUTE') a`);
  expect(rows[0]).toEqual({ n: false, a: true });
});

it('lists the company members with name, e-mail and role for a settings viewer', async () => {
  await as(ADMIN);
  const rows = (await list()).sort((a, b) => a.user_id.localeCompare(b.user_id));
  expect(rows.map(({ user_id, role, email }) => ({ user_id, role, email }))).toEqual([
    { user_id: ADMIN, role: 'admin', email: 'admin@example.test' },
    { user_id: MEMBER, role: 'member', email: 'member@example.test' },
  ]);
  expect(rows[0].full_name).toBe('Aysel Admin');
  // A member without a profile row still shows with the sign-in e-mail.
  expect(rows[1].email).toBe('member@example.test');
});

it('refuses another company and users without settings access', async () => {
  await as(OUTSIDER);
  await expect(list()).rejects.toThrow('permission_denied');
  await as(ADMIN);
  await expect(list(OTHER)).rejects.toThrow('permission_denied');
  await db.exec('RESET ROLE');
  await db.query(`UPDATE public.role_permissions SET can_view = false WHERE role = 'member' AND module = 'settings'`);
  await as(MEMBER);
  await expect(list()).rejects.toThrow('permission_denied');
});
