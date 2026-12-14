// @vitest-environment node
import { readFile } from 'node:fs/promises';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { replayMigrations } from './support/migrationReplay.js';

const VERSION = '20261211094148';
const TENANT = '00000000-0000-4000-8000-0000000000b1';
const SUPPORT = '00000000-0000-4000-8000-0000000000b2';
const MESSAGES = '00000000-0000-4000-8000-0000000000b3';
const ADMIN = '00000000-0000-4000-8000-0000000000b4';
const MIRROR = '00000000-0000-4000-8000-0000000000b5';
let db;

beforeAll(async () => {
  ({ db } = await replayMigrations({ before: VERSION }));
  await db.exec(`
    GRANT USAGE ON SCHEMA auth TO authenticated;
    INSERT INTO auth.users(id,email) VALUES
      ('${SUPPORT}','support-scope@example.test'), ('${MESSAGES}','messages-scope@example.test'), ('${ADMIN}','admin-scope@example.test');
    ALTER TABLE public.tenants DISABLE TRIGGER USER;
    ALTER TABLE public.tenant_members DISABLE TRIGGER USER;
    INSERT INTO public.tenants(id,name,slug,created_by) VALUES ('${TENANT}','Scope','scope-test','${ADMIN}');
    INSERT INTO public.tenant_members(tenant_id,user_id,role) VALUES
      ('${TENANT}','${SUPPORT}','member'), ('${TENANT}','${MESSAGES}','viewer'), ('${TENANT}','${ADMIN}','admin');
    DELETE FROM public.tenant_modules WHERE tenant_id = '${TENANT}';
    INSERT INTO public.role_permissions(role,module,can_view,can_edit) VALUES
      ('member','support',true,true), ('member','messages',false,false),
      ('viewer','messages',true,true), ('viewer','support',false,false),
      ('admin','messages',true,true), ('admin','support',true,true)
    ON CONFLICT (role,module) DO UPDATE SET can_view = excluded.can_view, can_edit = excluded.can_edit;
    INSERT INTO public.message_threads(tenant_id,record_key,type,ticket_id) VALUES
      ('${TENANT}','MSG-DIRECT','direct','SUP-1'), ('${TENANT}','MSG-SUP-1','task','SUP-1');
    INSERT INTO public.support_tickets(tenant_id,record_key,title) VALUES ('${TENANT}','SUP-1','Support');
    INSERT INTO public.tenant_state_snapshots(tenant_id,state) VALUES
      ('${TENANT}','{"theme":"light","conversations":[{"id":"OLD-MSG"}],"supportTickets":[{"id":"OLD-SUP"}]}');
    INSERT INTO public.workflow_records(id,tenant_id,module,record_type,record_no,title,created_by) VALUES
      ('${MIRROR}','${TENANT}','communications','direct_thread','OLD-MSG','Legacy mirror','${ADMIN}'),
      (gen_random_uuid(),'${TENANT}','hr','employment','HR-1','Unrelated','${ADMIN}');
    INSERT INTO public.workflow_lines(tenant_id,workflow_id,line_no,description) VALUES
      ('${TENANT}','${MIRROR}',1,'Old line');
    INSERT INTO public.workflow_approvals(tenant_id,workflow_id,step_no,comment) VALUES
      ('${TENANT}','${MIRROR}',1,'Old approval');
  `);
  await db.exec(await readFile(new URL(
    `../../supabase/migrations/${VERSION}_separate_support_and_internal_threads.sql`, import.meta.url
  ), 'utf8'));
}, 600000);

afterAll(async () => { await db?.close(); });

async function asUser(user, work) {
  await db.query("SELECT set_config('request.jwt.claim.sub', $1, false)", [user]);
  await db.exec('SET ROLE authenticated');
  try { return await work(); } finally { await db.exec('RESET ROLE'); }
}

it('keeps linked internal chat separate from the support thread and ticket', async () => {
  await asUser(SUPPORT, async () => {
    expect((await db.query('SELECT record_key FROM public.message_threads')).rows).toEqual([{ record_key: 'MSG-SUP-1' }]);
    expect((await db.query('SELECT record_key FROM public.support_tickets')).rows).toEqual([{ record_key: 'SUP-1' }]);
    expect((await db.query("UPDATE public.message_threads SET title = 'Updated' WHERE record_key = 'MSG-SUP-1' RETURNING record_key")).rows)
      .toEqual([{ record_key: 'MSG-SUP-1' }]);
  });
  await asUser(MESSAGES, async () => {
    expect((await db.query('SELECT record_key FROM public.message_threads')).rows).toEqual([{ record_key: 'MSG-DIRECT' }]);
    expect((await db.query('SELECT record_key FROM public.support_tickets')).rows).toEqual([]);
    expect((await db.query("UPDATE public.message_threads SET title = 'Updated' WHERE record_key = 'MSG-DIRECT' RETURNING record_key")).rows)
      .toEqual([{ record_key: 'MSG-DIRECT' }]);
  });
});

it('keeps the scope fixed even when an editor has permissions for both modules', async () => {
  await asUser(ADMIN, async () => {
    expect((await db.query('SELECT record_key FROM public.message_threads')).rows).toHaveLength(2);
    await expect(db.query("UPDATE public.message_threads SET type = 'task' WHERE record_key = 'MSG-DIRECT'"))
      .rejects.toThrow('MESSAGE_THREAD_SCOPE_IMMUTABLE');
  });
});

it('archives the legacy copies without exposing them or admitting stale snapshot writes', async () => {
  expect((await db.query('SELECT payload FROM private.legacy_message_snapshot_archive')).rows).toEqual([
    { payload: { conversations: [{ id: 'OLD-MSG' }], supportTickets: [{ id: 'OLD-SUP' }] } },
  ]);
  await asUser(ADMIN, async () => {
    expect((await db.query('SELECT state FROM public.tenant_state_snapshots')).rows).toEqual([{ state: { theme: 'light' } }]);
    await expect(db.query('SELECT payload FROM private.legacy_message_snapshot_archive')).rejects.toThrow(/permission denied/);
  });
  await expect(db.query(`UPDATE public.tenant_state_snapshots SET state = '{"conversations":[]}' WHERE tenant_id = $1`, [TENANT]))
    .rejects.toThrow('tenant_snapshot_no_conversations');
});

it('archives only old workflow mirrors and preserves their children', async () => {
  const { rows: [{ payload }] } = await db.query('SELECT payload FROM private.legacy_message_workflow_archive WHERE id = $1', [MIRROR]);
  expect(payload).toMatchObject({
    record: { record_no: 'OLD-MSG' },
    lines: [{ description: 'Old line' }],
    approvals: [{ comment: 'Old approval' }],
  });
  expect((await db.query('SELECT record_no FROM public.workflow_records WHERE tenant_id = $1', [TENANT])).rows)
    .toEqual([{ record_no: 'HR-1' }]);
  await asUser(ADMIN, async () => {
    await expect(db.query('SELECT payload FROM private.legacy_message_workflow_archive')).rejects.toThrow(/permission denied/);
    await expect(db.query(`INSERT INTO public.workflow_records(tenant_id,module,record_type,record_no,title)
      VALUES ($1,'communications','direct_thread','STALE','Stale write')`, [TENANT]))
      .rejects.toThrow('workflow_records_no_message_threads');
  });
});
