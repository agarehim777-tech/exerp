// @vitest-environment node
import { afterAll, beforeAll, expect, it } from 'vitest';
import { replayMigrations } from './support/migrationReplay.js';

// 20261215110000: customers.credit_limit is stored, and customer_credit_exposure returns the customer's open
// amount from documents (unpaid sales without a credit contract + unpaid principal of active credit contracts).
const T = '00000000-0000-4000-8000-0000000003a1';
const OTHER = '00000000-0000-4000-8000-0000000003a9';
const ADMIN = '00000000-0000-4000-8000-0000000003a2';
const OUTSIDER = '00000000-0000-4000-8000-0000000003a3';
const C = '00000000-0000-4000-8000-0000000003b1';
const C_OTHER = '00000000-0000-4000-8000-0000000003b2';
let db;
let skipped;

const as = async (user) => {
  await db.exec('RESET ROLE');
  await db.query(`SELECT set_config('request.jwt.claim.sub', $1, false)`, [user]);
  await db.exec('SET ROLE authenticated');
};
const exposure = async (customer = C, tenant = T) => (await db.query('SELECT public.customer_credit_exposure($1, $2) r', [tenant, customer])).rows[0].r;

beforeAll(async () => {
  ({ db, skipped } = await replayMigrations());
  await db.query(`SELECT set_config('request.jwt.claim.sub', $1, false)`, [ADMIN]);
  await db.exec(`
    INSERT INTO auth.users (id, email) VALUES ('${ADMIN}', 'a@example.test'), ('${OUTSIDER}', 'o@example.test');
    ALTER TABLE public.tenants DISABLE TRIGGER USER;
    ALTER TABLE public.tenant_members DISABLE TRIGGER USER;
    INSERT INTO public.tenants (id, name, slug, created_by) VALUES ('${T}', 'Limit', 'limit', '${ADMIN}'), ('${OTHER}', 'Başqa', 'basqa', '${OUTSIDER}');
    INSERT INTO public.tenant_members (tenant_id, user_id, role) VALUES ('${T}', '${ADMIN}', 'admin'), ('${OTHER}', '${OUTSIDER}', 'admin');
    ALTER TABLE public.tenants ENABLE TRIGGER USER;
    ALTER TABLE public.tenant_members ENABLE TRIGGER USER;
    SET session_replication_role = replica;
    INSERT INTO public.customers (id, tenant_id, name) VALUES ('${C}', '${T}', 'Müştəri'), ('${C_OTHER}', '${T}', 'Digər');
    INSERT INTO public.orders (id, tenant_id, order_no, customer_id, status, total, paid_amount) VALUES
      ('00000000-0000-4000-8000-0000000003c1', '${T}', 'S-1', '${C}', 'delivered', 500, 200),
      ('00000000-0000-4000-8000-0000000003c2', '${T}', 'S-2', '${C}', 'confirmed', 300, 0),
      ('00000000-0000-4000-8000-0000000003c3', '${T}', 'S-3', '${C}', 'cancelled', 900, 0),
      ('00000000-0000-4000-8000-0000000003c4', '${T}', 'S-4', '${C}', 'delivered', 1200, 0),
      ('00000000-0000-4000-8000-0000000003c5', '${T}', 'S-5', '${C_OTHER}', 'confirmed', 700, 0);
    INSERT INTO public.credit_contracts (id, tenant_id, contract_no, customer_id, order_id, status, principal, term_months, start_date, created_by) VALUES
      ('00000000-0000-4000-8000-0000000003d1', '${T}', 'KR-1', '${C}', '00000000-0000-4000-8000-0000000003c4', 'active', 1000, 2, '2026-11-01', '${ADMIN}'),
      ('00000000-0000-4000-8000-0000000003d2', '${T}', 'KR-2', '${C}', NULL, 'closed', 400, 2, '2026-09-01', '${ADMIN}');
    INSERT INTO public.credit_installments (tenant_id, credit_id, installment_no, due_date, principal_due, principal_paid, status) VALUES
      ('${T}', '00000000-0000-4000-8000-0000000003d1', 1, '2026-12-01', 500, 500, 'paid'),
      ('${T}', '00000000-0000-4000-8000-0000000003d1', 2, '2027-01-01', 500, 120, 'partial'),
      ('${T}', '00000000-0000-4000-8000-0000000003d2', 1, '2026-10-01', 400, 0, 'pending');
    SET session_replication_role = origin;
  `);
}, 600000);
afterAll(async () => { await db?.close(); });

it('applies on the replayed repo schema', () => {
  expect(skipped).toEqual([]);
});

it('stores a limit and refuses a negative one', async () => {
  await as(ADMIN);
  await db.query('UPDATE public.customers SET credit_limit = 1500 WHERE id = $1', [C]);
  await expect(db.query('UPDATE public.customers SET credit_limit = -1 WHERE id = $1', [C])).rejects.toThrow(/credit_limit_nonnegative/);
});

it('counts unpaid sales without a contract and unpaid principal of active contracts', async () => {
  await as(ADMIN);
  // S-1 300 + S-2 300 (S-3 cancelled, S-4 is on a contract) + contract instalment 380 (closed contract ignored)
  expect(await exposure()).toEqual({ credit_limit: 1500, exposure: 980, available: 520 });
  expect(await exposure(C_OTHER)).toEqual({ credit_limit: 0, exposure: 700, available: null });
});

it('is refused outside the company', async () => {
  await as(OUTSIDER);
  await expect(exposure()).rejects.toThrow(/permission_denied/);
  await expect(exposure(C, OTHER)).rejects.toThrow(/customer_not_found/);
});
