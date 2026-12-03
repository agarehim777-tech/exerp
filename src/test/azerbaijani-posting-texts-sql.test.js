// @vitest-environment node
import { afterAll, beforeAll, expect, it } from 'vitest';
import { replayMigrations } from './support/migrationReplay.js';

// Journal entries, journal lines, cash and stock movements and audit events written by server functions read
// in Azerbaijani (20261203090000): "Materialların hazır məhsula çevrilməsi", not "Material conversion to
// finished goods". Error codes (RAISE EXCEPTION) and lookup keys stay as they are.
const TENANT = '00000000-0000-4000-8000-0000000000c1';
const ADMIN = '00000000-0000-4000-8000-0000000000c2';
const WAREHOUSE = '00000000-0000-4000-8000-0000000000c3';
const PRODUCT = '00000000-0000-4000-8000-0000000000c4';
const ACCOUNT = '00000000-0000-4000-8000-0000000000c5';
// Not prose: the webhook endpoint name looked up by prepare_webhook_audit.
const KEYS = new Set(["'ERP HTTP audit'"]);
const ENGLISH = /\b(receipt|invoice|payment|payable|receivable|reversal|cancel\w*|stock|cash|vendor|order|reservation|released|expense|goods|materials?|production|batch|transfer|movement|settle\w*|revenue|inventory|import|payout|tax|delivery|creation|acceptance|edit|audit|rotated|signed|accounts?|consumed|conversion|finished|recoverable|manual|completed?)\b/i;

let db;
let skipped;
const one = async (sql, params) => (await db.query(sql, params)).rows[0];
const seed = (sql) => db.exec(`SET session_replication_role = replica; ${sql}; SET session_replication_role = origin;`);

beforeAll(async () => {
  ({ db, skipped } = await replayMigrations());
  await seed(`
    INSERT INTO auth.users (id, email) VALUES ('${ADMIN}', 'texts@example.test');
    INSERT INTO public.tenants (id, name, slug, created_by) VALUES ('${TENANT}', 'Mətnlər', 'metnler', '${ADMIN}');
    INSERT INTO public.tenant_members (tenant_id, user_id, role) VALUES ('${TENANT}', '${ADMIN}', 'admin');
    INSERT INTO public.warehouses (id, tenant_id, code, name, is_active, created_by) VALUES ('${WAREHOUSE}', '${TENANT}', 'W1', 'Əsas', true, '${ADMIN}');
    INSERT INTO public.products (id, tenant_id, sku, name, created_by) VALUES ('${PRODUCT}', '${TENANT}', 'K-1', 'Un', '${ADMIN}');
    INSERT INTO public.cash_accounts (id, tenant_id, code, name, currency, opening_balance, is_active)
      VALUES ('${ACCOUNT}', '${TENANT}', 'K1', 'Kassa', 'AZN', 100, true)`);
  await db.query(`SELECT set_config('request.jwt.claim.sub', $1, false)`, [ADMIN]);
}, 600000);
afterAll(async () => { await db?.close(); });

it('applies on the replayed repo schema', () => {
  expect(skipped).toEqual([]);
});

it('leaves no English text in functions that write journal, cash, stock or audit rows', async () => {
  const { rows } = await db.query(`SELECT n.nspname || '.' || p.proname AS name, p.prosrc FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace WHERE n.nspname IN ('public', 'private')
      AND p.prosrc ~* 'insert into (public\\.)?(journal_entries|journal_lines|cash_transactions|stock_movements|audit_events)'`);
  const english = {};
  for (const { name, prosrc } of rows) {
    // Error codes are translated by the app (src/services/openingImport.js and friends).
    const body = prosrc.replace(/RAISE\s+EXCEPTION\s+'(?:[^']|'')*'/gi, '').replace(/private\.opening_(import_fail|amount)\([^;]*/g, '');
    const found = (body.match(/'[A-Za-z][A-Za-z /:&-]*'/g) || [])
      .filter((text) => / /.test(text) || /^'[A-Z][a-z]/.test(text))
      .filter((text) => ENGLISH.test(text) && !KEYS.has(text));
    if (found.length) english[name] = [...new Set(found)];
  }
  expect(english).toEqual({});
});

it('writes Azerbaijani texts for the production, invoice and vendor payment journals', async () => {
  const src = async (name) => (await one('SELECT prosrc FROM pg_proc WHERE proname = $1', [name])).prosrc;
  expect(await src('post_material_production')).toContain("'Materialların hazır məhsula çevrilməsi'");
  expect(await src('reverse_material_production')).toContain("'İstehsal partiyası ləğv edildi: '||reason");
  expect(await src('post_invoice_to_gl')).toContain("'Satış fakturası'");
  expect(await src('post_payment_to_gl')).toContain("'Faktura ödənişi'");
  expect(await src('pay_vendor_invoice_atomic')).toContain("'Təchizatçı borcunun ödənişi'");
});

it('records a stock receipt and a cash expense with Azerbaijani audit texts', async () => {
  await db.query('SELECT public.receive_stock($1, $2, $3, 5, 2, NULL, NULL, $4)', [TENANT, WAREHOUSE, PRODUCT, 'Əl ilə mədaxil']);
  await db.query('SELECT public.create_cash_expense_atomic($1, $2, $3::jsonb)', [TENANT, 'texts-expense',
    JSON.stringify({ account_id: ACCOUNT, amount: 10, expense_date: '2026-12-03', description: 'Su' })]);
  const details = (await db.query('SELECT detail FROM public.audit_events WHERE tenant_id = $1 ORDER BY detail', [TENANT])).rows;
  expect(details.map((row) => row.detail)).toEqual(expect.arrayContaining(['Anbara mədaxil', 'Kassa xərci yaradıldı']));
});
