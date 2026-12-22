import { createClient } from "@supabase/supabase-js";
import { randomUUID } from "node:crypto";
import { TOTP } from "otpauth";
import { setTimeout as sleep } from "node:timers/promises";

const { API_URL, SERVICE_ROLE_KEY, ANON_KEY } = process.env;
if (!/^http:\/\/(localhost|127\.0\.0\.1):54321\/?$/.test(API_URL)) throw new Error("Local Supabase only");
const client = (key = ANON_KEY) => createClient(API_URL, key, { auth: { persistSession:false, autoRefreshToken:false } });
const root = client(SERVICE_ROLE_KEY);
const ids = [];
let tenant;
function expect(ok, stage) {
  if (!ok) throw new Error(stage);
}
async function read(request, stage) {
  const {data, error} = await request;
  expect(!error, stage + ": " + (error?.code || "request failed"));
  return data;
}
async function account() {
  const credentials = { email: randomUUID() + "@example.test", password: randomUUID() };
  const {user} = await read(root.auth.admin.createUser({...credentials, email_confirm:true}), "create");
  ids.push(user.id);
  return async () => {
    const db = client();
    await read(db.auth.signInWithPassword(credentials), "login");
    return db;
  };
}
const status = db => read(db.rpc("my_session_security"), "session status");
const profile = db => db.from("profiles").select("id").limit(1);

try {
  const login = await account();
  const secondLogin = await account();
  const owner = await login();
  const other = await login();
  const admin = await secondLogin();
  tenant = await read(owner.rpc("create_tenant", {_name:"Session test", _slug:"session-test"}), "tenant");
  await read(root.from("tenant_members").insert({tenant_id:tenant,user_id:ids[1],role:"admin"}), "membership");
  const sessions = await read(owner.rpc("list_my_sessions"), "devices");
  expect(sessions.length === 2 && sessions.filter(s => s.is_current).length === 1, "device isolation");
  const current = sessions.find(s => s.is_current).id;
  const remote = sessions.find(s => !s.is_current).id;
  const end = (db,id) => db.rpc("revoke_my_session", {_session_id:id});
  expect((await end(owner,current)).error?.message === "CURRENT_SESSION", "self protection");
  expect(await read(end(admin,remote), "foreign") === false, "foreign session revoked");
  await read(profile(other), "second session before revoke");
  expect(await read(end(owner,remote), "revoke"), "remote missing");
  expect((await profile(other)).error?.message === "SESSION_REVOKED", "old bearer accepted");
  expect((await other.auth.refreshSession()).error, "refresh accepted");
  await read(profile(owner), "current session");
  const policy = (db,required) => db.rpc("set_admin_mfa", {_tenant_id:tenant,_required:required});
  expect((await policy(owner,true)).error, "AAL1 changed policy");
  const factor = await read(owner.auth.mfa.enroll({factorType:"totp"}), "enroll");
  const otp = new TOTP({secret:factor.totp.secret});
  if (otp.remaining() < 3000) await sleep(otp.remaining()+100);
  await read(owner.auth.mfa.challengeAndVerify({factorId:factor.id, code:otp.generate()}), "verify");
  expect((await status(owner)).elevated, "missing AAL2");
  await read(policy(owner,true), "enable MFA");
  expect((await status(admin)).blocked, "admin enrollment not enforced");
  expect((await profile(admin)).error?.message === "MFA_REQUIRED", "admin data exposed");
  const next = await login();
  expect((await status(next)).blocked, "new login skipped MFA");
  expect((await profile(next)).error?.message === "MFA_REQUIRED", "password-only access");
  await sleep(otp.remaining()+300);
  await read(next.auth.mfa.challengeAndVerify({factorId:factor.id,code:otp.generate()}), "repeat MFA");
  await read(profile(next), "MFA access");
  await read(policy(next,false), "disable policy");
  expect(!(await status(admin)).blocked, "policy still active");
  console.log("Two logins, remote revocation, tenant policy and repeat TOTP passed.");
} finally {
  if (tenant) await read(root.from("tenants").delete().eq("id",tenant), "remove test company");
  for (const id of ids.reverse()) await read(root.auth.admin.deleteUser(id), "delete temporary user");
}
