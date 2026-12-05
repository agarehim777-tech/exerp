// @vitest-environment node
import { afterAll, beforeAll, expect, it } from 'vitest';
import { replayMigrations } from './support/migrationReplay.js';

// 20261205110000: duplicate checks look at every customer of the company, not only the 500 the page loaded.
const TENANT = '00000000-0000-4000-8000-0000000000d1';
const OTHER = '00000000-0000-4000-8000-0000000000d2';
const ADMIN = '00000000-0000-4000-8000-0000000000d3';
const STRANGER = '00000000-0000-4000-8000-0000000000d4';
const C = (n) => `00000000-0000-4000-8000-0000000001${String(n).padStart(2, '0')}`;

let db;
let skipped;
const seed = (sql) => db.exec(`SET session_replication_role = replica; ${sql}; SET session_replication_role = origin;`);
const as = async (user, fn) => {
  await db.query(`SELECT set_config('request.jwt.claim.sub', $1, false)`, [user]);
  await db.exec('SET ROLE authenticated');
  try { return await fn(); } finally { await db.exec('RESET ROLE'); }
};
const value = async (sql, params) => (await db.query(sql, params)).rows[0].v;

beforeAll(async () => {
  ({ db, skipped } = await replayMigrations());
  await seed(`INSERT INTO auth.users (id, email) VALUES ('${ADMIN}', 'dup@example.test'), ('${STRANGER}', 'dup2@example.test');
    INSERT INTO public.tenants (id, name, slug, created_by) VALUES ('${TENANT}', 'CRM', 'crm-dup', '${ADMIN}'), ('${OTHER}', 'Başqa', 'basqa-dup', '${STRANGER}');
    INSERT INTO public.tenant_members (tenant_id, user_id, role) VALUES ('${TENANT}', '${ADMIN}', 'admin'), ('${OTHER}', '${STRANGER}', 'admin');
    INSERT INTO public.customers (id, tenant_id, name, phone, email, fin, tax_id, archived_at, created_by) VALUES
      ('${C(1)}', '${TENANT}', 'Aysel', '+994 50 111 22 33', 'aysel@example.az', '5ABC123', NULL, NULL, '${ADMIN}'),
      ('${C(2)}', '${TENANT}', 'Aysel M.', '994501112233', NULL, NULL, NULL, NULL, '${ADMIN}'),
      ('${C(3)}', '${TENANT}', 'Firma', NULL, NULL, NULL, '5abc123', NULL, '${ADMIN}'),
      ('${C(4)}', '${TENANT}', 'Arxiv', '+994501112233', NULL, NULL, NULL, now(), '${ADMIN}'),
      ('${C(5)}', '${TENANT}', 'Tək', '+994 70 000 00 00', ' AYSEL2@example.az', NULL, NULL, NULL, '${ADMIN}'),
      ('${C(6)}', '${OTHER}', 'Başqa şirkət', '+994501112233', NULL, NULL, NULL, NULL, '${STRANGER}')`);
}, 600000);
afterAll(async () => { await db?.close(); });

it('applies on the replayed repo schema', () => {
  expect(skipped).toEqual([]);
});

it('finds a duplicate by FİN/VÖEN, phone or e-mail whatever the spacing, case or punctuation', async () => {
  const found = await as(ADMIN, () => value('SELECT public.find_customer_duplicates($1, $2, $3, $4) AS v',
    [TENANT, '5abc 123', '(050) 999', 'aysel2@EXAMPLE.az']));
  expect(found.map((row) => row.name).sort()).toEqual(['Aysel', 'Firma', 'Tək']);
  const byPhone = await as(ADMIN, () => value('SELECT public.find_customer_duplicates($1, NULL, $2, NULL) AS v', [TENANT, '+994-50-111-22-33']));
  // The archived customer and the other company's customer are left out.
  expect(byPhone.map((row) => row.name).sort()).toEqual(['Aysel', 'Aysel M.']);
});

it('leaves out the customer being edited and ignores empty fields', async () => {
  const edited = await as(ADMIN, () => value('SELECT public.find_customer_duplicates($1, NULL, $2, NULL, $3) AS v', [TENANT, '994501112233', C(2)]));
  expect(edited.map((row) => row.name)).toEqual(['Aysel']);
  expect(await as(ADMIN, () => value('SELECT public.find_customer_duplicates($1, $2, $2, $2) AS v', [TENANT, '  ']))).toEqual([]);
});

it('lists every duplicate pair of the company once', async () => {
  const pairs = await as(ADMIN, () => value('SELECT public.customer_duplicate_pairs($1) AS v', [TENANT]));
  const names = pairs.map((pair) => [pair.left_name, pair.right_name].sort().join(' + ')).sort();
  expect(names).toEqual(['Aysel + Aysel M.', 'Aysel + Firma']);
});

it('shows nothing of a company the caller does not belong to', async () => {
  expect(await as(STRANGER, () => value('SELECT public.customer_duplicate_pairs($1) AS v', [TENANT]))).toEqual([]);
  expect(await as(STRANGER, () => value('SELECT public.find_customer_duplicates($1, NULL, $2, NULL) AS v', [TENANT, '994501112233']))).toEqual([]);
});
