import { createClient } from "@supabase/supabase-js";
import { randomUUID } from "node:crypto";
const { API_URL, SERVICE_ROLE_KEY, ANON_KEY } = process.env;
if (!/^http:\/\/(localhost|127\.0\.0\.1):54321\/?$/.test(API_URL)) throw new Error("Local Supabase only");
const client = (key = ANON_KEY) => createClient(API_URL, key, { auth: { persistSession:false, autoRefreshToken:false } });
const root = client(SERVICE_ROLE_KEY);
const ids = [];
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
const profile = db => db.from("profiles").select("id").limit(1);

try {
  const login = await account();
  const secondLogin = await account();
  const owner = await login();
  const other = await login();
  const outsider = await secondLogin();
  const sessions = await read(owner.rpc("list_my_sessions"), "devices");
  expect(sessions.length === 2 && sessions.filter(s => s.is_current).length === 1, "device isolation");
  const current = sessions.find(s => s.is_current).id;
  const remote = sessions.find(s => !s.is_current).id;
  const end = (db,id) => db.rpc("revoke_my_session", {_session_id:id});
  expect((await end(owner,current)).error?.message === "CURRENT_SESSION", "self protection");
  expect(await read(end(outsider,remote), "foreign") === false, "foreign session revoked");
  await read(profile(other), "second session before revoke");
  expect(await read(end(owner,remote), "revoke"), "remote missing");
  expect((await profile(other)).error?.message === "SESSION_REVOKED", "old bearer accepted");
  expect((await other.auth.refreshSession()).error, "refresh accepted");
  await read(profile(owner), "current session");
  console.log("Device isolation, remote revocation and refresh rejection passed.");
} finally {
  for (const id of ids.reverse()) await read(root.auth.admin.deleteUser(id), "delete temporary user");
}
