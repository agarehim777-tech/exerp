// @vitest-environment node
import { afterAll, beforeAll, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { replayMigrations } from './support/migrationReplay.js';

// Overdue status, penalties and risk were refreshed only by the "Gecikməni hesabla" button. 20261203120000 runs
// the same refresh for every tenant each night (00:05 Baku) and keeps a collection stage set by hand.
const TENANT = '00000000-0000-4000-8000-0000000000f1';
const ADMIN = '00000000-0000-4000-8000-0000000000f2';
const VIEWER = '00000000-0000-4000-8000-0000000000f3';
const CUSTOMER = '00000000-0000-4000-8000-0000000000f4';

let db;
let skipped;
const one = async (sql, params) => (await db.query(sql, params)).rows[0];
const seed = (sql) => db.exec(`SET session_replication_role = replica; ${sql}; SET session_replication_role = origin;`);

async function credit(stage = 'current', dueDaysAgo = 10) {
  const id = crypto.randomUUID();
  await seed(`
    INSERT INTO public.credit_contracts (id, tenant_id, customer_id, contract_no, principal, initial_payment, term_months,
      start_date, status, collection_stage, daily_penalty_rate, created_by)
      VALUES ('${id}', '${TENANT}', '${CUSTOMER}', 'KR-${id.slice(0, 6)}', 600, 0, 3, current_date - 40, 'active', '${stage}', 0.001, '${ADMIN}');
    INSERT INTO public.credit_installments (tenant_id, credit_id, installment_no, due_date, principal_due, principal_paid, status)
      VALUES ('${TENANT}', '${id}', 1, current_date - ${dueDaysAgo}, 200, 0, 'pending'),
             ('${TENANT}', '${id}', 2, current_date + 20, 200, 0, 'pending')`);
  return id;
}

beforeAll(async () => {
  ({ db, skipped } = await replayMigrations());
  await seed(`
    INSERT INTO auth.users (id, email) VALUES ('${ADMIN}', 'od-admin@example.test'), ('${VIEWER}', 'od-viewer@example.test');
    INSERT INTO public.tenants (id, name, slug, created_by) VALUES ('${TENANT}', 'Gecikmə', 'gecikme', '${ADMIN}');
    INSERT INTO public.tenant_members (tenant_id, user_id, role) VALUES ('${TENANT}', '${ADMIN}', 'admin'), ('${TENANT}', '${VIEWER}', 'viewer');
    INSERT INTO public.customers (id, tenant_id, name, created_by) VALUES ('${CUSTOMER}', '${TENANT}', 'Müştəri', '${ADMIN}')`);
}, 600000);
afterAll(async () => { await db?.close(); });

it('applies on the replayed repo schema', () => {
  expect(skipped).toEqual([]);
});

it('marks late instalments, adds the penalty and sets risk for every tenant without a user', async () => {
  const id = await credit();
  await db.exec('RESET ROLE');
  await db.query(`SELECT set_config('request.jwt.claim.sub', '', false)`);
  await db.query('SELECT private.refresh_all_credit_overdue()');
  const rows = (await db.query('SELECT installment_no, status, penalty_due::float8 AS penalty FROM public.credit_installments WHERE credit_id = $1 ORDER BY installment_no', [id])).rows;
  expect(rows[0].status).toBe('overdue');
  expect(rows[0].penalty).toBeGreaterThan(0);
  expect(rows[1].status).toBe('pending');
  expect(await one('SELECT status, collection_stage FROM public.credit_contracts WHERE id = $1', [id]))
    .toEqual({ status: 'overdue', collection_stage: 'soft_collection' });
});

it('accepts a credit without a sale order (opening balance, manual) and still refuses another tenant\'s order', async () => {
  await db.exec('RESET ROLE');
  const { id } = await one(`INSERT INTO public.credit_contracts (tenant_id, customer_id, contract_no, principal, initial_payment,
    term_months, start_date, status, created_by) VALUES ($1, $2, 'KR-OPEN', 300, 0, 3, current_date, 'active', $3) RETURNING id`, [TENANT, CUSTOMER, ADMIN]);
  await db.query(`UPDATE public.credit_contracts SET risk_score = 5 WHERE id = $1`, [id]);
  const foreignOrder = crypto.randomUUID();
  const foreignTenant = crypto.randomUUID();
  await seed(`INSERT INTO public.tenants (id, name, slug, created_by) VALUES ('${foreignTenant}', 'Başqa', 'basqa-${foreignTenant.slice(0, 6)}', '${ADMIN}');
    INSERT INTO public.orders (id, tenant_id, order_no, status, total, created_by) VALUES ('${foreignOrder}', '${foreignTenant}', 'SF-X', 'confirmed', 10, '${ADMIN}')`);
  await expect(db.query(`UPDATE public.credit_contracts SET order_id = $2 WHERE id = $1`, [id, foreignOrder])).rejects.toThrow('cross_tenant_reference_denied');
});

it('keeps a collection stage set by hand', async () => {
  const id = await credit('legal', 3);
  await db.query('SELECT private.refresh_all_credit_overdue()');
  expect((await one('SELECT collection_stage FROM public.credit_contracts WHERE id = $1', [id])).collection_stage).toBe('legal');
});

it('keeps the permission check on the button and lets nobody else call the nightly job', async () => {
  await db.query(`SELECT set_config('request.jwt.claim.sub', $1, false)`, [VIEWER]);
  await db.exec('SET ROLE authenticated');
  await expect(db.query('SELECT * FROM public.refresh_credit_overdue($1)', [TENANT])).rejects.toThrow('forbidden');
  await expect(db.query('SELECT private.refresh_all_credit_overdue()')).rejects.toThrow(/permission denied/);
  await db.exec('RESET ROLE');
});

it('schedules the job at 00:05 Baku time', () => {
  const sql = readFileSync('supabase/migrations/20261203120000_daily_credit_overdue.sql', 'utf8');
  expect(sql).toContain("cron.schedule('daily-credit-overdue', '5 20 * * *', 'SELECT private.refresh_all_credit_overdue()')");
});
