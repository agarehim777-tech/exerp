import { randomUUID } from "node:crypto";
import { test, expect } from "@playwright/test";
import { assertLocalSupabase } from "../scripts/local-e2e-seed.mjs";
import { authenticatedApi, supabaseKey, supabaseUrl } from "./supabase-lifecycle";

test("member restrictions and suspension are company-specific @lifecycle", async ({ request }) => {
  test.skip(process.env.E2E_LOCAL !== "1", "Requires an isolated local Supabase.");
  assertLocalSupabase(supabaseUrl);
  const serviceKey = process.env.SERVICE_ROLE_KEY;
  const otherTenant = process.env.E2E_OTHER_TENANT_ID;
  if (!serviceKey || !otherTenant) throw new Error("Local E2E seed is incomplete");
  const admin = await authenticatedApi(request);
  const tenant = admin.tenantId;
  expect(otherTenant).not.toBe(tenant);

  const call = async (method: string, path: string, key: string, token: string, data?: unknown) => {
    const response = await request.fetch(`${supabaseUrl}${path}`, {
      method, data, headers: { apikey: key, authorization: `Bearer ${token}`, prefer: "return=representation" },
    });
    const body = await response.text();
    if (!response.ok()) throw new Error(`${method} ${path.split("?")[0]} returned ${response.status()}`);
    return body ? JSON.parse(body) : null;
  };
  const seed = (method: string, path: string, data?: unknown) => call(method, path, serviceKey, serviceKey, data);
  const marker = randomUUID();
  const email = `membership-${marker}@example.test`;
  const password = randomUUID();
  const { id: userId } = await seed("POST", "/auth/v1/admin/users", { email, password, email_confirm: true });
  let memberId: string | undefined;
  let suspended = false;
  try {
    const memberships = await seed("POST", "/rest/v1/tenant_members", [tenant, otherTenant].map(tenant_id => ({
      tenant_id, user_id: userId, role: "member",
    })));
    memberId = memberships.find((row: { tenant_id: string }) => row.tenant_id === tenant)?.id;
    if (!memberId) throw new Error("Local test membership was not created");
    await seed("PATCH", `/rest/v1/profiles?id=eq.${userId}`, { active_tenant_id: tenant });
    await seed("POST", "/rest/v1/support_tickets", [tenant, otherTenant].map(tenant_id => ({
      tenant_id, record_key: marker, title: "Lifecycle ticket",
    })));
    // A support conversation is a task thread with a ticket and no roster; an internal chat is seen only by its
    // participants (20261211094148, 20261211095721). A Support restriction must hide only the former.
    await seed("POST", "/rest/v1/message_threads", [
      { tenant_id: tenant, record_key: `${marker}-linked`, type: "task", ticket_id: marker, title: "Linked",
        participant_user_ids: [] },
      { tenant_id: tenant, record_key: `${marker}-plain`, type: "direct", ticket_id: null, title: "Ordinary",
        participant_user_ids: [userId] },
    ]);
    const session = await call("POST", "/auth/v1/token?grant_type=password", supabaseKey, supabaseKey, { email, password });
    const member = (method: string, path: string, data?: unknown) => call(method, path, supabaseKey, session.access_token, data);
    const ticket = (company: string) => `/rest/v1/support_tickets?tenant_id=eq.${company}&record_key=eq.${marker}`;
    const threads = `/rest/v1/message_threads?tenant_id=eq.${tenant}&record_key=in.(${marker}-linked,${marker}-plain)&select=title`;
    const restriction = (_access_level: string) => admin.call("post", "rpc/set_support_access_restriction", {
      _tenant_id: tenant, _member_id: memberId, _access_level,
    });
    const suspension = (_suspended: boolean) => admin.call("post", "rpc/set_tenant_membership_suspended", {
      _tenant_id: tenant, _member_id: memberId, _suspended,
    });
    await expect(member("GET", ticket(tenant))).resolves.toHaveLength(1);
    await expect(member("GET", ticket(otherTenant))).resolves.toHaveLength(1);
    await expect(member("GET", `${threads}&order=title`)).resolves.toEqual([{ title: "Linked" }, { title: "Ordinary" }]);
    await restriction("read_only");
    await expect(member("GET", ticket(tenant))).resolves.toHaveLength(1);
    await expect(member("PATCH", ticket(tenant), { title: "Must not change" })).resolves.toEqual([]);
    await restriction("denied");
    await expect(member("GET", ticket(tenant))).resolves.toEqual([]);
    await expect(member("GET", threads)).resolves.toEqual([{ title: "Ordinary" }]);
    await expect(member("GET", ticket(otherTenant))).resolves.toHaveLength(1);
    await restriction("role_default");
    await expect(member("GET", ticket(tenant))).resolves.toHaveLength(1);
    await suspension(true);
    suspended = true;
    await expect(member("GET", ticket(tenant))).resolves.toEqual([]);
    await expect(member("GET", ticket(otherTenant))).resolves.toHaveLength(1);
    await expect(member("GET", `/rest/v1/profiles?id=eq.${userId}&select=active_tenant_id`))
      .resolves.toEqual([{ active_tenant_id: otherTenant }]);
    await suspension(false);
    suspended = false;
    await expect(member("GET", ticket(tenant))).resolves.toHaveLength(1);
  } finally {
    if (suspended && memberId) await admin.call("post", "rpc/set_tenant_membership_suspended", {
      _tenant_id: tenant, _member_id: memberId, _suspended: false,
    });
    await seed("DELETE", `/rest/v1/message_threads?tenant_id=eq.${tenant}&record_key=in.(${marker}-linked,${marker}-plain)`);
    await seed("DELETE", `/rest/v1/support_tickets?tenant_id=in.(${tenant},${otherTenant})&record_key=eq.${marker}`);
    await seed("DELETE", `/rest/v1/tenant_members?tenant_id=in.(${tenant},${otherTenant})&user_id=eq.${userId}`);
    await seed("DELETE", `/auth/v1/admin/users/${userId}`);
  }
});
