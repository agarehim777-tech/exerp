// @vitest-environment node
import { afterAll, beforeAll, expect, it } from 'vitest';
import { replayMigrations } from './support/migrationReplay.js';

// 20261203150000: Satış paneli dates sales by their order_date (it used created_at in UTC, unlike the
// dashboard and Hesabatlar), counts shipped orders as open, and the database calendar is Asia/Baku.
const TENANT = '00000000-0000-4000-8000-0000000000c7';
const ADMIN = '00000000-0000-4000-8000-0000000000c8';

let db;
let skipped;
const seed = (sql) => db.exec(`SET session_replication_role = replica; ${sql}; SET session_replication_role = origin;`);

beforeAll(async () => {
  ({ db, skipped } = await replayMigrations());
  await seed(`
    INSERT INTO auth.users (id, email) VALUES ('${ADMIN}', 'sd@example.test');
    INSERT INTO public.tenants (id, name, slug, created_by) VALUES ('${TENANT}', 'Satış', 'satis-sd', '${ADMIN}');
    INSERT INTO public.tenant_members (tenant_id, user_id, role) VALUES ('${TENANT}', '${ADMIN}', 'admin');
    INSERT INTO public.orders (tenant_id, order_no, status, total, order_date, created_at, created_by) VALUES
      ('${TENANT}', 'SF-B', 'confirmed', 100, '2026-10-31', '2026-11-03 10:00+04', '${ADMIN}'),
      ('${TENANT}', 'SF-N', 'shipped', 50, '2026-11-02', '2026-11-02 10:00+04', '${ADMIN}'),
      ('${TENANT}', 'SF-D', 'delivered', 70, '2026-11-02', '2026-11-02 10:00+04', '${ADMIN}'),
      ('${TENANT}', 'SF-X', 'cancelled', 30, '2026-11-02', '2026-11-02 10:00+04', '${ADMIN}')`);
  await db.query(`SELECT set_config('request.jwt.claim.sub', $1, false)`, [ADMIN]);
}, 600000);
afterAll(async () => { await db?.close(); });

it('applies on the replayed repo schema', () => {
  expect(skipped).toEqual([]);
});

it('dates sales by order_date and counts shipped orders as open', async () => {
  const november = (await db.query('SELECT public.sales_dashboard($1, $2, $3) AS d', [TENANT, '2026-11-01', '2026-11-30'])).rows[0].d;
  // SF-B was entered in November but belongs to October.
  expect(Number(november.revenue)).toBe(120);
  // 20261205100000: the cancelled SF-X is counted apart, like the revenue leaves it out.
  expect(november.orders_count).toBe(2);
  expect(november.cancelled_count).toBe(1);
  const october = (await db.query('SELECT public.sales_dashboard($1, $2, $3) AS d', [TENANT, '2026-10-01', '2026-10-31'])).rows[0].d;
  expect(Number(october.revenue)).toBe(100);
  expect(november.open_orders).toBe(2);
});

it('sets the database calendar to Baku time', async () => {
  const { rows } = await db.query(`SELECT setting FROM pg_db_role_setting s JOIN pg_database d ON d.oid = s.setdatabase,
    unnest(s.setconfig) setting WHERE d.datname = current_database()`);
  expect(rows.map((r) => r.setting)).toContain('TimeZone=Asia/Baku');
});
