// @vitest-environment node
import { readFile } from 'node:fs/promises';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { replayMigrations } from './support/migrationReplay.js';

const version = '20261211103557';
const uid = n => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const [company, foreign, owner, viewer, sale, expense, project, outside] = Array.from({ length: 8 }, (_, i) => uid(i + 1));
let db;
beforeAll(async () => {
  const replay = await replayMigrations({ before: version });
  db = replay.db;
  expect(replay.skipped).toEqual([]);
  await db.exec(`
    GRANT USAGE ON SCHEMA auth TO authenticated;
    SET session_replication_role = replica;
    INSERT INTO auth.users(id,email) VALUES ('${owner}','owner@example.test'), ('${viewer}','viewer@example.test');
    INSERT INTO public.tenants(id,name,slug,created_by) VALUES
      ('${company}','Alpha','project-alpha','${owner}'), ('${foreign}','Beta','project-beta','${owner}');
    INSERT INTO public.tenant_members(tenant_id,user_id,role) VALUES ('${company}','${owner}','owner'), ('${company}','${viewer}','viewer');
    INSERT INTO public.role_permissions(role,module,can_view,can_edit) VALUES
      ('owner','sales',true,true), ('owner','finance',true,true), ('owner','projects',true,true),
      ('viewer','sales',true,true), ('viewer','finance',true,true), ('viewer','projects',true,false)
      ON CONFLICT(role,module) DO UPDATE SET can_view=excluded.can_view, can_edit=excluded.can_edit;
    INSERT INTO public.projects(id,user_id,tenant_id,name) VALUES
      ('${project}','${owner}','${company}','Main'), ('${outside}','${owner}','${foreign}','Foreign');
    INSERT INTO public.project_records(tenant_id,record_key,metadata) VALUES
      ('${company}','${project}','{"name":"Old name","owner":"Operations"}'),
      ('${company}','LEGACY','{"name":"Imported","budget":2500.50,"start":"2026-12-01","end":"2026-02-31"}');
    INSERT INTO public.orders(id,tenant_id,order_no,order_date,status,total,created_by)
      VALUES ('${sale}','${company}','PROJECT-1','2026-12-01','delivered',500,'${owner}');
    INSERT INTO public.expenses(id,tenant_id,expense_no,category,amount,status,created_by)
      VALUES ('${expense}','${company}','PROJECT-EXP-1','test',25,'paid','${owner}');
    SET session_replication_role = origin;
  `);
  await db.exec(await readFile(new URL(`../../supabase/migrations/${version}_link_sales_and_expenses_to_projects.sql`, import.meta.url), 'utf8'));
}, 600000);
afterAll(async () => { await db?.close(); });

async function asUser(user, work) {
  await db.query("SELECT set_config('request.jwt.claim.sub',$1,false)", [user]);
  await db.exec('SET ROLE authenticated');
  try { return await work(); } finally {
    await db.exec("RESET ROLE; SELECT set_config('request.jwt.claim.sub','',false)");
  }
}
const assign = (kind, record, target, previous = null) =>
  db.query('SELECT public.assign_erp_project($1,$2,$3,$4,$5) AS project_id', [company, kind, record, target, previous]);

it('migrates legacy projects, merges only exact IDs and preserves metadata', async () => {
  const { rows } = await db.query('SELECT name, legacy_record_key, budget::float AS budget, start_date::text, end_date::text, roi_metadata FROM public.projects WHERE tenant_id=$1 ORDER BY name', [company]);
  expect(rows).toMatchObject([
    { name: 'Imported', legacy_record_key: 'LEGACY', budget: 2500.50, start_date: '2026-12-01', end_date: null, roi_metadata: { end: '2026-02-31' } },
    { name: 'Main', legacy_record_key: project, roi_metadata: { owner: 'Operations' } },
  ]);
});

it('links posted records without altering the money, protects deletion and logs changes only once', async () => {
  await asUser(owner, async () => {
    await assign('sale', sale, project);
    await assign('expense', expense, project);
    await assign('expense', expense, project); // Retry before the browser sees the first success.
    await expect(assign('expense', expense, null)).rejects.toThrow('project_assignment_stale');
  });
  expect((await db.query('SELECT project_id,total::float AS total FROM public.orders WHERE id=$1', [sale])).rows)
    .toEqual([{ project_id: project, total: 500 }]);
  expect((await db.query('SELECT project_id,amount::float AS amount FROM public.expenses WHERE id=$1', [expense])).rows)
    .toEqual([{ project_id: project, amount: 25 }]);
  expect((await db.query("SELECT count(*)::int AS n FROM public.audit_events WHERE tenant_id=$1 AND action='project_assignment_changed'", [company])).rows[0].n).toBe(2);
  await expect(db.query('DELETE FROM public.projects WHERE id=$1', [project])).rejects.toThrow(/foreign key/);
  await asUser(owner, () => assign('expense', expense, null, project));
});

it('enforces same-tenant references and requires project edit permission', async () => {
  await asUser(owner, () => expect(assign('expense', expense, outside)).rejects.toThrow('project_assignment_unknown_project'));
  await asUser(viewer, () => expect(assign('expense', expense, project)).rejects.toThrow('permission_denied'));
  await expect(db.query('UPDATE public.expenses SET project_id=$1 WHERE id=$2', [outside, expense]))
    .rejects.toThrow('expenses_tenant_project_fk');
  await asUser(owner, () => expect(db.query('UPDATE public.expenses SET project_id=$1 WHERE id=$2', [project, expense]))
    .rejects.toThrow('project_assignment_requires_command'));
});
