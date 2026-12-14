// @vitest-environment node
import { afterAll, beforeAll, expect, it } from 'vitest';
import { replayMigrations } from './support/migrationReplay.js';

const COMPANY = '00000000-0000-4000-8000-0000000000c1';
const OTHER = '00000000-0000-4000-8000-0000000000c2';
const AUTHOR = '00000000-0000-4000-8000-0000000000c3';
const PEER = '00000000-0000-4000-8000-0000000000c4';
const COLLEAGUE = '00000000-0000-4000-8000-0000000000c5';
const OUTSIDE = '00000000-0000-4000-8000-0000000000c6';
let db;

beforeAll(async () => {
  const result = await replayMigrations();
  db = result.db;
  expect(result.skipped).toEqual([]);
  await db.exec(`
    GRANT USAGE ON SCHEMA auth TO authenticated;
    INSERT INTO auth.users (id, email) VALUES
      ('${AUTHOR}','author@example.test'), ('${PEER}','peer@example.test'),
      ('${COLLEAGUE}','colleague@example.test'), ('${OUTSIDE}','outside@example.test');
    ALTER TABLE public.tenants DISABLE TRIGGER USER;
    ALTER TABLE public.tenant_members DISABLE TRIGGER USER;
    INSERT INTO public.tenants (id, name, slug, created_by) VALUES
      ('${COMPANY}', 'Company', 'message-company', '${AUTHOR}'),
      ('${OTHER}', 'Other', 'message-other', '${OUTSIDE}');
    INSERT INTO public.tenant_members (tenant_id, user_id, role) VALUES
      ('${COMPANY}','${AUTHOR}','member'), ('${COMPANY}','${PEER}','member'),
      ('${COMPANY}','${COLLEAGUE}','admin'), ('${OTHER}','${OUTSIDE}','admin');
    DELETE FROM public.tenant_modules WHERE tenant_id IN ('${COMPANY}','${OTHER}');
    INSERT INTO public.role_permissions(role,module,can_view,can_edit) VALUES
      ('member','messages',true,true), ('member','support',true,true), ('admin','messages',true,true)
    ON CONFLICT (role,module) DO UPDATE SET can_view = excluded.can_view, can_edit = excluded.can_edit;
    INSERT INTO public.message_threads(tenant_id,record_key,type,ticket_id,metadata) VALUES
      ('${COMPANY}','OLD','direct',NULL,'{"participants":["Legacy"],"messages":[{"text":"Preserved"}]}'),
      ('${COMPANY}','TASK','task','SUP-1','{}');
  `);
}, 600000);
afterAll(async () => { await db?.close(); });

async function asUser(user, work) {
  await db.query("SELECT set_config('request.jwt.claim.sub', $1, false)", [user]);
  await db.exec('SET ROLE authenticated');
  try { return await work(); } finally { await db.exec('RESET ROLE'); }
}

const upsert = (key, users, title = 'Private chat') => db.query(
  'SELECT public.apply_collection_changes($1, $2::jsonb)',
  [COMPANY, JSON.stringify([{ table: 'message_threads', operation: 'upsert', row: {
    record_key: key, type: 'direct', title, participant_user_ids: users,
  } }])],
);
const internal = () => db.query("SELECT record_key, title FROM public.message_threads WHERE type = 'direct' ORDER BY record_key").then(r => r.rows);

it('allows only the participants to read and update an internal thread', async () => {
  await asUser(AUTHOR, async () => {
    await upsert('DIRECT', [AUTHOR, PEER]);
    expect(await internal()).toEqual([{ record_key: 'DIRECT', title: 'Private chat' }]);
    expect((await db.query("SELECT record_key FROM public.message_threads WHERE type = 'task'")).rows)
      .toEqual([{ record_key: 'TASK' }]);
  });
  await asUser(PEER, async () => {
    await upsert('DIRECT', [AUTHOR, PEER], 'Reply');
    expect(await internal()).toEqual([{ record_key: 'DIRECT', title: 'Reply' }]);
  });
  await asUser(COLLEAGUE, async () => {
    expect(await internal()).toEqual([]);
    expect((await db.query("DELETE FROM public.message_threads WHERE record_key='DIRECT' RETURNING record_key")).rows).toEqual([]);
  });
  await asUser(OUTSIDE, async () => expect(await internal()).toEqual([]));
  expect((await db.query("SELECT metadata->'messages' AS data FROM public.message_threads WHERE record_key='OLD'")).rows)
    .toEqual([{ data: [{ text: 'Preserved' }] }]);
});

it('requires a two-account direct chat in the same company and keeps the roster fixed', async () => {
  await asUser(AUTHOR, async () => {
    await expect(upsert('OUTSIDE', [AUTHOR, OUTSIDE])).rejects.toThrow(/row-level security/);
    await expect(upsert('ABSENT', [COLLEAGUE, PEER])).rejects.toThrow(/row-level security/);
    await expect(upsert('DUPLICATE', [AUTHOR, AUTHOR])).rejects.toThrow(/row-level security/);
    await upsert('FIXED', [AUTHOR, PEER]);
    await expect(upsert('FIXED', [AUTHOR, COLLEAGUE])).rejects.toThrow('MESSAGE_THREAD_ROSTER_IMMUTABLE');
  });
});

it('returns only colleagues in the requested company and never exposes an email', async () => {
  await asUser(AUTHOR, async () => {
    const result = await db.query('SELECT * FROM public.list_message_participants($1) ORDER BY user_id', [COMPANY]);
    expect(result.rows).toEqual([{ user_id: PEER, full_name: null }, { user_id: COLLEAGUE, full_name: null }]);
    expect((await db.query('SELECT * FROM public.list_message_participants($1)', [OTHER])).rows).toEqual([]);
  });
});

it('lets all three verified group participants see the same thread', async () => {
  await asUser(AUTHOR, () => db.query(
    "INSERT INTO public.message_threads(tenant_id,record_key,type,participant_user_ids) VALUES ($1,'GROUP','group',$2)",
    [COMPANY, [AUTHOR, PEER, COLLEAGUE]],
  ));
  await asUser(COLLEAGUE, async () => {
    expect((await db.query("SELECT record_key FROM public.message_threads WHERE type='group'")).rows)
      .toEqual([{ record_key: 'GROUP' }]);
  });
});

it('lets the remaining participant continue posting when the other account leaves', async () => {
  await asUser(AUTHOR, () => upsert('DEPARTURE', [AUTHOR, PEER]));
  await db.query('DELETE FROM public.tenant_members WHERE tenant_id=$1 AND user_id=$2', [COMPANY, PEER]);
  await asUser(AUTHOR, () => upsert('DEPARTURE', [AUTHOR, PEER], 'Still open'));
  await asUser(PEER, async () => expect(await internal()).toEqual([]));
});
