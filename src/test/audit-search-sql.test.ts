// @vitest-environment node
import { readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';
import { expect, it } from 'vitest';

it('finds older audit records, paginates, respects Baku dates and applies caller RLS', async () => {
  const db = new PGlite();
  const company = '11111111-1111-4111-8111-111111111111';
  const otherCompany = '22222222-2222-4222-8222-222222222222';
  try {
    await db.exec(`
      CREATE ROLE anon;
      CREATE ROLE authenticated;
      CREATE TABLE public.audit_logs (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(), tenant_id uuid NOT NULL,
        record_id text, table_name text NOT NULL, action text NOT NULL,
        old_data jsonb, new_data jsonb, created_at timestamptz NOT NULL
      );
      ALTER TABLE public.audit_logs ENABLE ROW LEVEL SECURITY;
      GRANT SELECT ON public.audit_logs TO authenticated;
      CREATE POLICY company_access ON public.audit_logs FOR SELECT TO authenticated
        USING (tenant_id::text = current_setting('test.tenant', true));
    `);
    await db.exec(await readFile(new URL('../../supabase/migrations/20261207061233_search_company_audit_logs.sql', import.meta.url), 'utf8'));
    await db.query(`INSERT INTO public.audit_logs(tenant_id,table_name,action,new_data,created_at)
      SELECT $1,'orders','UPDATE',jsonb_build_object('n',n),'2026-12-02T12:00:00Z' FROM generate_series(1, 220) n`, [company]);
    await db.query(`INSERT INTO public.audit_logs(tenant_id,table_name,action,old_data,created_at)
      VALUES ($1,'customers','DELETE','{"name":"Old literal 100%"}','2026-11-30T21:00:00Z'),
             ($2,'customers','DELETE','{"name":"Old literal 100%"}','2026-12-01T12:00:00Z')`, [company, otherCompany]);
    await db.query("SELECT set_config('test.tenant', $1, false)", [company]);
    await db.exec('SET ROLE authenticated');
    const run = async (query: string, tenantId = company, date: string | null = null, offset = 0) =>
      (await db.query<{ result: { rows: { id: string }[]; stats: { total: number } } }>(
        "SELECT public.search_company_audit_logs($1,$2,'','',$3,$3,$4) result", [tenantId, query, date, offset],
      )).rows[0].result;
    const first = await run('');
    const second = await run('', company, null, 100);
    expect(first.stats.total).toBe(221);
    expect(first.rows).toHaveLength(100);
    expect(second.rows).toHaveLength(100);
    expect(new Set([...first.rows, ...second.rows].map(row => row.id)).size).toBe(200);
    const found = await run('literal 100%', company, '2026-12-01');
    expect(found.stats).toMatchObject({ total: 1, deletes: 1 });
    expect(await run('literal 100%', company, '2026-11-30')).toMatchObject({ rows: [], stats: { total: 0 } });
    expect(await run('', otherCompany)).toMatchObject({ rows: [], stats: { total: 0 } });
  } finally {
    await db.close();
  }
}, 30000);
