// @vitest-environment node
import { PGlite } from '@electric-sql/pglite';
import { readFile } from 'node:fs/promises';
import { expect, it } from 'vitest';

const tenant = '11111111-1111-4111-8111-111111111111';
const credit = '33333333-3333-4333-8333-333333333333';
it('deduplicates deposits, rejects changed payloads and refreshes rescheduled contract risk', async () => {
  const db = new PGlite();
  try {
    await db.exec(`
      CREATE SCHEMA auth; CREATE SCHEMA private;
      CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
      CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql AS $$ SELECT '${tenant}'::uuid $$;
      CREATE FUNCTION private.has_module_access(uuid,text,text) RETURNS boolean LANGUAGE sql
        AS $$ SELECT $1='${tenant}'::uuid $$;
      CREATE TABLE operation_requests(id uuid DEFAULT gen_random_uuid(),tenant_id uuid,request_key text,
        operation text,request_hash text,status text DEFAULT 'pending',result jsonb,completed_at timestamptz,
        UNIQUE(tenant_id,request_key));
      CREATE TABLE credit_contracts(id uuid PRIMARY KEY,tenant_id uuid,status text,risk_score integer DEFAULT 0,
        collection_stage text,last_risk_calculated_at timestamptz,updated_at timestamptz);
      CREATE TABLE credit_installments(id uuid DEFAULT gen_random_uuid(),tenant_id uuid,credit_id uuid,
        installment_no integer,due_date date,principal_paid numeric DEFAULT 0,status text);
      CREATE TABLE cash_posts(amount numeric);
      CREATE FUNCTION public.post_credit_initial_payment(uuid,uuid,numeric,uuid DEFAULT NULL,text DEFAULT NULL)
        RETURNS numeric LANGUAGE plpgsql AS $$ BEGIN
          INSERT INTO public.cash_posts VALUES($3);
          RETURN 4000-(SELECT sum(amount) FROM public.cash_posts);
        END $$;
      INSERT INTO credit_contracts(id,tenant_id,status,risk_score) VALUES('${credit}','${tenant}','overdue',90);
      INSERT INTO credit_installments(tenant_id,credit_id,installment_no,due_date,principal_paid,status)
        VALUES('${tenant}','${credit}',1,'2020-01-01',5,'overdue');
    `);
    await db.exec(await readFile(new URL('../../supabase/migrations/20261128114224_credit_replay_and_reschedule_consistency.sql', import.meta.url), 'utf8'));
    const pay = (key, amount, tenantId = tenant) => db.query(
      'SELECT public.post_credit_initial_payment($1,$2,$3,$4) remaining', [tenantId, credit, amount, key]);
    expect((await pay('one', 1000)).rows[0].remaining).toBe('3000');
    expect((await pay('one', 1000)).rows[0].remaining).toBe('3000');
    expect((await db.query('SELECT count(*)::integer count FROM cash_posts')).rows[0].count).toBe(1);
    await expect(pay('one', 500)).rejects.toThrow('idempotency_key_payload_mismatch');
    await expect(pay('', 500)).rejects.toThrow('idempotency_key_required');
    await expect(pay('two', 500, credit)).rejects.toThrow('permission_denied');
    await expect(pay('two', 0.001)).rejects.toThrow('credit_payment_amount_required');
    await pay('two', 500);
    expect((await db.query('SELECT sum(amount) total FROM cash_posts')).rows[0].total).toBe('1500');
    expect((await db.query(`SELECT has_function_privilege('authenticated',
      'public.post_credit_initial_payment(uuid,uuid,numeric,uuid,text)','EXECUTE') allowed`)).rows[0].allowed).toBe(false);
    await db.query(`SELECT reschedule_credit_installment('${tenant}','${credit}',1,'2099-01-01')`);
    expect((await db.query('SELECT status,risk_score,collection_stage FROM credit_contracts')).rows[0])
      .toEqual({ status: 'active', risk_score: 0, collection_stage: 'current' });
    expect((await db.query('SELECT status FROM credit_installments')).rows[0].status).toBe('partial');
    await db.query(`SELECT reschedule_credit_installment('${tenant}','${credit}',1,'2020-01-01')`);
    expect((await db.query('SELECT status,risk_score FROM credit_contracts')).rows[0])
      .toEqual({ status: 'overdue', risk_score: 100 });
    // A stage set by hand (legal action) is not overwritten by a reschedule.
    await db.query(`UPDATE credit_contracts SET collection_stage = 'legal'`);
    await db.query(`SELECT reschedule_credit_installment('${tenant}','${credit}',1,'2099-01-01')`);
    expect((await db.query('SELECT status,collection_stage FROM credit_contracts')).rows[0])
      .toEqual({ status: 'active', collection_stage: 'legal' });
  } finally { await db.close(); }
}, 30000);
