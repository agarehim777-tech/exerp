import { expect, test } from "@playwright/test";
import {
  authenticatedApi,
  hasLifecycleEnvironment,
  supabaseKey,
  supabaseUrl,
} from "./supabase-lifecycle";

import { restoreAuthenticatedSession } from "./auth-session";
import { assertE2eTarget } from "./e2e-target.mjs";

test.skip(process.env.E2E_LOCAL !== "1", "Requires disposable Supabase and two seeded companies");
test.use({ trace: "off" }); // Do not retain login responses or bearer tokens.
test.beforeAll(() => {
  assertE2eTarget(process.env);
});

const question = "Neçə müştərimiz var?";
const endpoint = supabaseUrl + "/functions/v1/erp-chat";

test("@ai report is scoped to company and role without a model provider", async ({ request }) => {
  test.setTimeout(90000);
  expect(hasLifecycleEnvironment).toBe(true);
  const { tenantId, accessToken } = await authenticatedApi(request);
  const report = (tenant: string, token: string) => request.post(endpoint, {
    headers: { apikey: supabaseKey, authorization: "Bearer " + token },
    data: { tenantId: tenant, messages: [{ id: "customer-count", role: "user", parts: [{ type: "text", text: question }] }] },
    timeout: 60000,
  });
  const allowed = await report(tenantId, accessToken);
  expect(allowed.status()).toBe(200);
  expect(await allowed.text()).toContain("Aktiv müştəri sayı: 1.");

  const foreign = await report(process.env.E2E_OTHER_TENANT_ID!, accessToken);
  expect(foreign.status()).toBe(403);
  expect(await foreign.json()).toEqual({ code: "TENANT_FORBIDDEN", error: "Bu şirkətə giriş icazəniz yoxdur." });

  const login = await request.post(supabaseUrl + "/auth/v1/token?grant_type=password", {
    headers: { apikey: supabaseKey },
    data: { email: process.env.E2E_READONLY_USER, password: process.env.E2E_READONLY_PASS },
  });
  expect(login.ok()).toBe(true);
  const denied = await report(tenantId, (await login.json()).access_token);
  expect(denied.status()).toBe(403);
  expect((await denied.json()).code).toBe("REPORT_FORBIDDEN");

  // Mixed reads must not reuse the allowed tenant's response for the denied tenant.
  const durations: number[] = [];
  for (let round = 0; round < 3; round++) {
    await Promise.all(Array.from({ length: 8 }, async (_, i) => {
      const started = Date.now();
      const own = i % 2 === 0;
      const response = await report(own ? tenantId : process.env.E2E_OTHER_TENANT_ID!, accessToken);
      expect(response.status()).toBe(own ? 200 : 403);
      const text = await response.text();
      if (own) expect(text).toContain("Aktiv müştəri sayı: 1.");
      else {
        expect(text).toContain("TENANT_FORBIDDEN");
        expect(text).not.toContain("Aktiv müştəri sayı");
      }
      durations.push(Date.now() - started);
    }));
  }
  console.log("Report requests: 24, concurrency: 8, p95 ms:", durations.sort((a, b) => a - b)[22]);
});

test("@ai browser recovers after losing connectivity", async ({ page, context }) => {
  await restoreAuthenticatedSession(page);
  await page.goto("/ai-komekci");
  const input = page.getByPlaceholder("Sual yazın…");
  await expect(input).toBeEnabled({ timeout: 15000 });
  await context.setOffline(true);
  try {
    await input.fill(question);
    await input.press("Enter");
    await expect(page.getByRole("alert").filter({ hasText: "İnternet bağlantınızı" })).toBeVisible();
  } finally {
    await context.setOffline(false);
  }
  await input.fill(question);
  await input.press("Enter");
  await expect(page.getByText("Hesabat rejimi · Aktiv müştəri sayı: 1.", { exact: true })).toBeVisible();
  await expect(page.getByRole("alert").filter({ hasText: "İnternet bağlantınızı" })).toHaveCount(0);
});
