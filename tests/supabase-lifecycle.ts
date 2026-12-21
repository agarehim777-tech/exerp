import type { APIRequestContext } from "@playwright/test";
import { assertE2eTarget } from './e2e-target.mjs';

export const supabaseUrl = process.env.VITE_SUPABASE_URL || "";
export const supabaseKey = process.env.VITE_SUPABASE_PUBLISHABLE_KEY || "";
const email = process.env.E2E_TEST_USER || process.env.TEST_USER || "";
const password = process.env.E2E_TEST_PASS || process.env.TEST_PASS || "";

export const hasLifecycleEnvironment = Boolean(supabaseUrl && supabaseKey && email && password);

export async function authenticatedApi(request: APIRequestContext, peer = false) {
  const tenantId = assertE2eTarget(process.env);
  if (peer && process.env.E2E_LOCAL !== '1') throw new Error('Peer credentials are local-only');
  const login = await request.post(`${supabaseUrl}/auth/v1/token?grant_type=password`, {
    headers: { apikey: supabaseKey, "content-type": "application/json" },
    data: { email: peer ? 'e2e-peer@example.test' : email, password },
  });
  if (!login.ok()) throw new Error(`Lifecycle login failed (${login.status()}): ${await login.text()}`);
  const session = await login.json();
  const headers = {
    apikey: supabaseKey,
    authorization: `Bearer ${session.access_token}`,
    "content-type": "application/json",
  };
  const call = async (method: "get" | "post" | "patch" | "delete", path: string, data?: unknown, extraHeaders = {}) => {
    const response = await request[method](`${supabaseUrl}/rest/v1/${path}`, { headers: { ...headers, ...extraHeaders }, data });
    if (!response.ok()) throw new Error(`${method.toUpperCase()} ${path} failed (${response.status()}): ${await response.text()}`);
    const text = await response.text();
    return text ? JSON.parse(text) : null;
  };
  const memberships = await call("get", `tenant_members?select=tenant_id,role&tenant_id=eq.${tenantId}&user_id=eq.${session.user.id}`);
  if (memberships?.length !== 1 || memberships[0].tenant_id !== tenantId) throw new Error("E2E test şirkətinə üzvlük yoxdur.");
  if (['owner', 'super_admin', 'platform_admin'].includes(memberships[0].role)) throw new Error('E2E requires a restricted test user.');
  return { call, tenantId, userId: session.user.id as string, accessToken: session.access_token as string };
}

export async function concurrentOperators(request: APIRequestContext) {
  const first = await authenticatedApi(request);
  // Hosted test projects only provide a single restricted identity.
  if (process.env.E2E_LOCAL !== '1') return { ...first, peerCall: first.call };
  const peer = await authenticatedApi(request, true);
  if (peer.userId === first.userId || peer.tenantId !== first.tenantId)
    throw new Error('Expected two distinct operators in one test company');
  return { ...first, peerCall: peer.call };
}

export const runId = (prefix: string) => `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
