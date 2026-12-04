// @vitest-environment node
import { afterAll, beforeAll, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { replayMigrations } from './support/migrationReplay.js';

// 20261204100000: one-time reconciliation of 2050 Mal ehtiyatları with the stock on hand (live: 2050 was 0 ₼
// while the Anbar page valued stock at 25.391,80 ₼, because old purchasing receipts and untyped count
// corrections had no journal entries).
const ADMIN = '00000000-0000-4000-8000-0000000000d1';
const UNDER = '00000000-0000-4000-8000-0000000000d2';
const OVER = '00000000-0000-4000-8000-0000000000d3';
const LOCKED = '00000000-0000-4000-8000-0000000000d4';
const MATCHED = '00000000-0000-4000-8000-0000000000d5';

let db;
let skipped;
const seed = (sql) => db.exec(`SET session_replication_role = replica; ${sql}; SET session_replication_role = origin;`);
const balance = async (tenant, code) => Number((await db.query(`SELECT coalesce(sum(l.debit - l.credit), 0)::float8 AS b
  FROM public.journal_lines l JOIN public.journal_entries e ON e.id = l.entry_id JOIN public.chart_of_accounts a ON a.id = l.account_id
  WHERE e.tenant_id = $1 AND e.posted AND a.code = $2`, [tenant, code])).rows[0].b);
const reconciliations = async (tenant) => Number((await db.query(`SELECT count(*)::int AS n FROM public.journal_entries
  WHERE tenant_id = $1 AND source_type = 'inventory_reconciliation'`, [tenant])).rows[0].n);

beforeAll(async () => {
  ({ db, skipped } = await replayMigrations());
  const tenants = [UNDER, OVER, LOCKED, MATCHED];
  await seed(`INSERT INTO auth.users (id, email) VALUES ('${ADMIN}', 'recon@example.test');
    ${tenants.map((t, i) => `INSERT INTO public.tenants (id, name, slug, created_by) VALUES ('${t}', 'T${i}', 'recon-${i}', '${ADMIN}');
      INSERT INTO public.tenant_members (tenant_id, user_id, role) VALUES ('${t}', '${ADMIN}', 'admin');
      INSERT INTO public.warehouses (id, tenant_id, code, name, is_active, created_by) VALUES (gen_random_uuid(), '${t}', 'W', 'Anbar', true, '${ADMIN}');
      INSERT INTO public.products (id, tenant_id, sku, name, created_by) VALUES (gen_random_uuid(), '${t}', 'P', 'Mal', '${ADMIN}');
      INSERT INTO public.stock_balances (tenant_id, warehouse_id, product_id, on_hand, reserved, problem_qty, avg_cost)
        SELECT '${t}', w.id, p.id, 3, 1, 0, 10.5 FROM public.warehouses w, public.products p WHERE w.tenant_id = '${t}' AND p.tenant_id = '${t}';`).join('\n')}
    INSERT INTO public.accounting_period_locks (tenant_id, period_start, period_end, status, locked_by)
      VALUES ('${LOCKED}', (now() AT TIME ZONE 'Asia/Baku')::date - 1, (now() AT TIME ZONE 'Asia/Baku')::date + 1, 'locked', '${ADMIN}')`);
  await db.query(`SELECT set_config('request.jwt.claim.sub', $1, false)`, [ADMIN]);
  // Ledger before reconciliation: UNDER has 2050 at 5, OVER at 50, MATCHED exactly at the stock value 31.5.
  for (const [tenant, amount] of [[UNDER, 5], [OVER, 50], [MATCHED, 31.5]]) {
    await db.query(`SELECT private.post_ledger_lines($1, (now() AT TIME ZONE 'Asia/Baku')::date, 'seed', 'seed', 'seed', gen_random_uuid(),
      jsonb_build_array(jsonb_build_object('account_id', private.ledger_account($1, '2050'), 'debit', $2::numeric, 'credit', 0, 'memo', 'x'),
                        jsonb_build_object('account_id', private.ledger_account($1, '3000'), 'debit', 0, 'credit', $2::numeric, 'memo', 'x')))`,
    [tenant, amount]);
  }
}, 600000);
afterAll(async () => { await db?.close(); });

it('applies on the replayed repo schema', () => {
  expect(skipped).toEqual([]);
});

it('brings 2050 to the stock value once, in either direction, and skips locked or matched tenants', async () => {
  const sql = readFileSync('supabase/migrations/20261204100000_inventory_gl_reconciliation.sql', 'utf8');
  await db.exec(sql);
  await db.exec(sql);
  // Stock value is on hand × average cost, reserved included: 3 × 10,5 = 31,5.
  expect(await balance(UNDER, '2050')).toBeCloseTo(31.5, 2);
  expect(await balance(UNDER, '3000')).toBeCloseTo(-31.5, 2);
  expect(await balance(OVER, '2050')).toBeCloseTo(31.5, 2);
  expect(await balance(OVER, '3000')).toBeCloseTo(-31.5, 2);
  expect(await reconciliations(UNDER)).toBe(1);
  expect(await reconciliations(OVER)).toBe(1);
  expect(await reconciliations(MATCHED)).toBe(0);
  expect(await reconciliations(LOCKED)).toBe(0);
  expect(await balance(LOCKED, '2050')).toBe(0);
  const entry = (await db.query(`SELECT description, reference FROM public.journal_entries WHERE tenant_id = $1 AND source_type = 'inventory_reconciliation'`, [UNDER])).rows[0];
  expect(entry).toEqual({ description: 'Anbar qalığının mühasibatla tutuşdurulması', reference: 'Anbar tutuşdurması' });
});
