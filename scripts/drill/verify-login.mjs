import { readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { verifyStorage } from '../storage-archive.mjs';

const local = JSON.parse(await readFile('local.json', 'utf8'));
const base = 'http://127.0.0.1:54321';
if (local.API_URL !== base || !local.SERVICE_ROLE_KEY || !local.ANON_KEY) throw Error('Expected disposable local stack');
let stage = 'accounts';
async function call(path, body, token, binary = false) {
  const key = token ? local.ANON_KEY : local.SERVICE_ROLE_KEY;
  const response = await fetch(base + path, {
    method: body === undefined ? 'GET' : 'POST', redirect: 'error', signal: AbortSignal.timeout(20000),
    headers: { apikey: key, authorization: 'Bearer ' + (token || key),
      'content-type': Buffer.isBuffer(body) ? 'application/octet-stream' : 'application/json' },
    body: Buffer.isBuffer(body) ? body : JSON.stringify(body),
  });
  if (!response.ok) throw Error('HTTP ' + response.status);
  return binary ? Buffer.from(await response.arrayBuffer()) : response.json();
}

try {
  const expected = JSON.parse(await readFile('members.json', 'utf8'));
  if (!expected?.length) throw Error('No eligible members');
  for (const user of expected) {
    // Generate a local token without sending mail. No production secrets or session tokens.
    stage = 'local-link';
    const link = await call('/auth/v1/admin/generate_link', { type: 'magiclink', email: user.email });
    if (!link.hashed_token) throw Error('Missing local token');
    stage = 'local-login';
    const session = await call('/auth/v1/verify', {type:'magiclink', token_hash:link.hashed_token}, local.ANON_KEY);
    if (!session.access_token || session.user?.id !== user.id) throw Error('Unexpected account');
    stage = 'tenant-membership';
    const rows = await call('/rest/v1/tenant_members?select=tenant_id,role&user_id=eq.' + user.id, undefined, session.access_token);
    const got = rows.map(r => r.tenant_id + ':' + r.role).sort();
    if (JSON.stringify(got) !== JSON.stringify(user.roles.sort())) throw Error('Role mismatch');
  }
  console.log('Restored Auth logins and API memberships matched:', expected.length);
  if (process.argv[2] === 'fixture') {
    stage = 'fixture-password';
    const session = await call('/auth/v1/token?grant_type=password',
      {email:process.env.E2E_TEST_USER,password:process.env.E2E_TEST_PASS},local.ANON_KEY);
    if (!session.access_token) throw Error('No session');
    const rows = await call('/rest/v1/tenants?select=id',undefined,session.access_token);
    if (!rows.some(r=>r.id===process.env.E2E_TENANT_ID) || rows.some(r=>r.id===process.env.E2E_OTHER_TENANT_ID))
      throw Error('Isolation mismatch');
    console.log('Restored fixture password and tenant isolation passed');
  }
  stage = 'storage';
  await verifyStorage('backup');
  const objects = JSON.parse(await readFile('backup/storage.json', 'utf8'));
  const buckets = new Set();
  for (const {bucket,name,sha} of objects) {
    if (!buckets.has(bucket)) {
      await call('/storage/v1/bucket',{id:bucket,name:bucket,public:false});
      buckets.add(bucket);
    }
    const path = [bucket,...name.split('/')].map(encodeURIComponent).join('/');
    await call('/storage/v1/object/'+path,await readFile('backup/objects/'+sha));
    const bytes = await call('/storage/v1/object/authenticated/'+path,undefined,null,true);
    if (createHash('sha256').update(bytes).digest('hex') !== sha) throw Error('Storage mismatch');
  }
  console.log('Storage round trips:', objects.length);
} catch (error) {
  const status = /^HTTP [0-9]{3}$/.test(error.message) ? error.message : 'failed';
  console.error('Recovery check:', stage, status);
  process.exitCode = 1;
}
