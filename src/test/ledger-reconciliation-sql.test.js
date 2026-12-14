// @vitest-environment node
import { afterAll, beforeAll, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { replayMigrations } from './support/migrationReplay.js';

// 20261204110000: the ledger is checked against Kassa and Anbar every day (2026-12-04: 2050 showed 0 ₼ against
// 25.391,80 ₼ of stock and it was found only by reading both pages by hand).
const TENANT = '00000000-0000-4000-8000-0000000000e1';
const OTHER = '00000000-0000-4000-8000-0000000000e2';
const ADMIN = '00000000-0000-4000-8000-0000000000e3';
const STRANGER = '00000000-0000-4000-8000-0000000000e4';
const CASH = '00000000-0000-4000-8000-0000000000e5';

let db;
let skipped;
const one = async (sql, params) => (await db.query(sql, params)).rows[0];
const seed = (sql) => db.exec(`SET session_replication_role = replica; ${sql}; SET session_replication_role = origin;`);
const as = async (user, fn) => {
  await db.query(`SELECT set_config('request.jwt.claim.sub', $1, false)`, [user]);
  await db.exec('SET ROLE authenticated');
  try { return await fn(); } finally { await db.exec('RESET ROLE'); }
};
const checks = async (tenant) => Object.fromEntries((await one('SELECT private.ledger_reconciliation($1) AS r', [tenant])).r
  .map((check) => [check.key, check]));

beforeAll(async () => {
  ({ db, skipped } = await replayMigrations());
  await seed(`INSERT INTO auth.users (id, email) VALUES ('${ADMIN}', 'recon-admin@example.test'), ('${STRANGER}', 'recon-other@example.test');
    INSERT INTO public.tenants (id, name, slug, created_by) VALUES ('${TENANT}', 'Tutuşdurma', 'tutusdurma', '${ADMIN}'), ('${OTHER}', 'Başqa', 'basqa', '${STRANGER}');
    INSERT INTO public.tenant_members (tenant_id, user_id, role) VALUES ('${TENANT}', '${ADMIN}', 'admin'), ('${OTHER}', '${STRANGER}', 'admin');`);
  await db.query(`SELECT set_config('request.jwt.claim.sub', $1, false)`, [ADMIN]);
  // Kassa opening 100 posts Dr 1000 / Cr 3000 through the cash triggers; a receipt of 40 posts too.
  await db.query(`INSERT INTO public.cash_accounts (id, tenant_id, code, name, currency, type, opening_balance, is_active)
    VALUES ($1, $2, 'K', 'Kassa', 'AZN', 'cash', 100, true)`, [CASH, TENANT]);
  await db.query(`INSERT INTO public.cash_transactions (tenant_id, account_id, direction, amount, currency, category, created_by)
    VALUES ($1, $2, 'in', 40, 'AZN', 'other_income', $3)`, [TENANT, CASH, ADMIN]);
}, 600000);
afterAll(async () => { await db?.close(); });

it('applies on the replayed repo schema', () => {
  expect(skipped).toEqual([]);
});

it('matches when Kassa, Anbar and the journal agree', async () => {
  const result = await checks(TENANT);
  expect(Object.keys(result)).toEqual(['cash', 'inventory', 'balance', 'entries', 'advances', 'receivables', 'payables', 'fixed_assets']);
  expect(result.cash).toMatchObject({ register: 140, ledger: 140, difference: 0, ok: true });
  expect(result.inventory).toMatchObject({ register: 0, ledger: 0, ok: true });
  expect(result.balance.ok).toBe(true);
  expect(result.entries).toMatchObject({ register: 0, ledger: 0, ok: true });
});

it('reports stock the ledger does not know about and an unposted cash line', async () => {
  await seed(`INSERT INTO public.warehouses (id, tenant_id, code, name, is_active, created_by) VALUES (gen_random_uuid(), '${TENANT}', 'W', 'Anbar', true, '${ADMIN}');
    INSERT INTO public.products (id, tenant_id, sku, name, created_by) VALUES (gen_random_uuid(), '${TENANT}', 'P', 'Mal', '${ADMIN}');
    INSERT INTO public.stock_balances (tenant_id, warehouse_id, product_id, on_hand, reserved, problem_qty, avg_cost)
      SELECT '${TENANT}', w.id, p.id, 4, 0, 0, 12.5 FROM public.warehouses w, public.products p WHERE w.tenant_id = '${TENANT}' AND p.tenant_id = '${TENANT}';
    INSERT INTO public.cash_transactions (tenant_id, account_id, direction, amount, currency, category, created_by)
      VALUES ('${TENANT}', '${CASH}', 'out', 15, 'AZN', 'other_expense', '${ADMIN}')`);
  const result = await checks(TENANT);
  expect(result.inventory).toMatchObject({ register: 50, ledger: 0, difference: 50, ok: false });
  expect(result.cash).toMatchObject({ register: 125, ledger: 140, difference: -15, ok: false });
  expect(result.balance.ok).toBe(true);
});

it('records manual runs for finance viewers only and keeps them tenant-scoped', async () => {
  const run = await as(ADMIN, async () => (await one('SELECT public.run_ledger_reconciliation($1) AS r', [TENANT])).r);
  expect(run).toMatchObject({ tenant_id: TENANT, source: 'manual', mismatch_count: 2 });
  await expect(as(STRANGER, () => db.query('SELECT public.run_ledger_reconciliation($1)', [TENANT]))).rejects.toThrow(/permission_denied/);
  const seen = await as(STRANGER, async () => (await db.query('SELECT tenant_id FROM public.ledger_reconciliation_runs')).rows);
  expect(seen.every((row) => row.tenant_id === OTHER)).toBe(true);
  await expect(as(ADMIN, () => db.query(`INSERT INTO public.ledger_reconciliation_runs (tenant_id) VALUES ($1)`, [TENANT]))).rejects.toThrow();
});

it('runs every tenant nightly and prunes runs older than 180 days', async () => {
  await seed(`INSERT INTO public.ledger_reconciliation_runs (tenant_id, checked_at) VALUES ('${TENANT}', now() - interval '200 days')`);
  const mismatched = (await one('SELECT private.run_all_ledger_reconciliations() AS n')).n;
  expect(mismatched).toBe(1);
  const daily = await db.query(`SELECT tenant_id, mismatch_count FROM public.ledger_reconciliation_runs WHERE source = 'daily' ORDER BY tenant_id`);
  expect(daily.rows).toEqual([{ tenant_id: TENANT, mismatch_count: 2 }, { tenant_id: OTHER, mismatch_count: 0 }]);
  expect(Number((await one(`SELECT count(*) AS n FROM public.ledger_reconciliation_runs WHERE checked_at < now() - interval '180 days'`)).n)).toBe(0);
});

it('the nightly GitHub check reads only and prints no company names or amounts', () => {
  const workflow = readFileSync('.github/workflows/operational-health.yml', 'utf8');
  const job = workflow.slice(workflow.indexOf('ledger-reconciliation:'));
  expect(job).toContain('BEGIN READ ONLY');
  expect(job).toContain("SELECT c->>'key', count(*)");
  expect(job).not.toMatch(/t\.name|->>'register'|->>'ledger'|->>'difference'/);
});
