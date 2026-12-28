import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { assertE2eTarget } from './e2e-target.mjs';
import { supabaseKey, supabaseUrl } from './supabase-lifecycle';

test.skip(process.env.E2E_LOCAL !== '1', 'Disposable local Supabase only');
test.use({ trace: 'off' });

test('@lifecycle four roles share a busy sales workspace without sharing protected data', async ({ browser, baseURL }) => {
  test.setTimeout(120000);
  const tenant = assertE2eTarget(process.env);
  const other = process.env.E2E_OTHER_TENANT_ID!;
  const service = process.env.SERVICE_ROLE_KEY;
  if (!service || !baseURL || !['127.0.0.1', 'localhost'].includes(new URL(baseURL).hostname))
    throw new Error('Local test stack required');

  // Setup uses only the disposable runner. Never send service credentials to a browser.
  const setup = async (path: string, data: object) => {
    const response = await fetch(supabaseUrl + path, {
      method: 'POST', redirect: 'error', headers: { apikey: service, authorization: 'Bearer ' + service, 'content-type': 'application/json' },
      body: JSON.stringify(data),
    });
    if (!response.ok) throw new Error('Local fixture setup failed: ' + response.status + ' ' + path.split('?')[0]);
    return path.startsWith('/rest/') ? null : response.json();
  };
  const tag = randomUUID();
  const roles = ['seller', 'cashier', 'storekeeper', 'accountant'];
  const operators: Array<{role: string; session: {access_token: string; user: {id: string}}}> = [];
  for (const role of roles) {
    const email = role + '-' + tag + '@example.test';
    const password = randomUUID();
    const user = await setup('/auth/v1/admin/users', { email, password, email_confirm: true });
    await setup('/rest/v1/tenant_members', { tenant_id: tenant, user_id: user.id, role });
    const login = await fetch(supabaseUrl + '/auth/v1/token?grant_type=password', {
      method: 'POST', redirect: 'error', headers: { apikey: supabaseKey, 'content-type': 'application/json' },
      body: JSON.stringify({ email, password }),
    });
    if (!login.ok) throw new Error('Local role login failed: ' + role);
    const session = await login.json();
    expect(session.user.id).toBe(user.id);
    operators.push({ role, session });
  }

  // Matched foreign rows make a missing company filter observable, even for the accountant.
  await setup('/rest/v1/employees', [tenant, other].map(tenant_id => ({
    tenant_id, record_key: tag, full_name: 'Test ' + tag, department: 'CI', salary: 987,
  })));
  const contexts = await Promise.all(operators.map(() => browser.newContext({ baseURL })));
  try {
    const elapsed: number[] = [];
    const pages = await Promise.all(contexts.map(async (context, i) => {
      const { session, role } = operators[i];
      const page = await context.newPage();
      const storageKey = 'sb-' + new URL(supabaseUrl).hostname.split('.')[0] + '-auth-token';
      await page.addInitScript(({ key, value, origin }) => {
        if (location.origin === origin) localStorage.setItem(key, value);
      }, { key: storageKey, value: JSON.stringify(session), origin: new URL(baseURL).origin });
      await page.goto('/satis/sifarisler');
      await expect(page.getByRole('heading', { name: 'Şirkəti seçin' })).toBeVisible({ timeout: 20000 });
      await expect(page.getByRole('button', { name: 'E2E Şirkət B' })).toHaveCount(0);
      await page.getByRole('button', { name: 'E2E Şirkət A', exact: true }).click();
      await expect(page.locator('.page-header h1')).toHaveText('Satışlar', { timeout: 20000 });
      const create = page.getByRole('button', { name: 'Yeni satış yarat', exact: true });
      if (role === 'seller') await expect(create).toBeEnabled();
      else await expect(create).toBeDisabled();
      return page;
    }));

    for (let round = 0; round < 10; round++) {
      await Promise.all(operators.flatMap(({ session, role }) => [
        ['employees?select=tenant_id,salary&record_key=eq.' + tag, role === 'accountant' ? 1 : 0],
        ['customers?select=tenant_id&tenant_id=eq.' + other, 0],
        ['rpc/employee_directory', 1],
        ['tenant_members?select=tenant_id,role&user_id=eq.' + session.user.id, 1],
      ].map(async ([path, expected]) => {
        const directory = path === 'rpc/employee_directory';
        const started = Date.now();
        const response = await fetch(supabaseUrl + '/rest/v1/' + path, {
          method: directory ? 'POST' : 'GET', redirect: 'error', signal: AbortSignal.timeout(10000),
          headers: { apikey: supabaseKey, authorization: 'Bearer ' + session.access_token, 'content-type': 'application/json' },
          body: directory ? JSON.stringify({ _tenant_id: tenant }) : undefined,
        });
        expect(response.status).toBe(200);
        const rows = await response.json();
        elapsed.push(Date.now() - started);
        if (directory) {
          expect(rows.filter((r: {record_key: string}) => r.record_key === tag)).toHaveLength(1);
          for (const row of rows) expect(row).not.toHaveProperty('salary');
        } else {
          expect(rows).toHaveLength(Number(expected));
          for (const row of rows) {
            expect(row.tenant_id).toBe(tenant);
            if ('role' in row) expect(row.role).toBe(role);
            if ('salary' in row) expect(Number(row.salary)).toBe(987);
          }
        }
      })));
    }
    for (const page of pages) {
      await expect(page.locator('.page-header h1')).toHaveText('Satışlar');
      await expect(page.getByRole('button', { name: 'AI köməkçini aç' })).toHaveCount(0);
    }
    expect(elapsed).toHaveLength(160);
    console.log('Role load: 4 browser sessions, 160 HTTP reads, concurrency 16, p95 ms:', elapsed.sort((a,b) => a-b)[151]);
  } finally {
    await Promise.all(contexts.map(context => context.close()));
  }
});
