-- Manual journal entries may no longer touch the control accounts that the nightly ledger reconciliation
-- compares with their registers: cash (1000/1010/1090 and every cash account's GL account), 1200 receivables,
-- 2050 inventory, 2200 payables and 2300 customer advances. Those balances change only through the documents
-- that own them (cash book, sales, stock, purchasing), so the reconciliation can treat any difference as an error.
--
-- Also:
-- * clients can no longer insert or update journal rows directly; every journal is written by a server command
--   (all of them SECURITY DEFINER), so the lock cannot be bypassed with a hand-made draft;
-- * reverse_journal_entry only reverses manual entries; system postings are undone through their documents;
-- * delete_manual_journal_draft replaces the page's direct delete, which has failed since direct deletes on
--   journal tables were revoked (20260812090000).
-- Posted entries are left as they are.

CREATE OR REPLACE FUNCTION private.is_control_account(_tenant uuid, _account uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO ''
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.chart_of_accounts c
     WHERE c.id = _account AND c.tenant_id = _tenant
       AND (c.code IN ('1000', '1010', '1090', '1200', '2050', '2200', '2300')
            OR c.id IN (SELECT a.gl_account_id FROM public.cash_accounts a
                         WHERE a.tenant_id = _tenant AND a.gl_account_id IS NOT NULL)));
$$;
REVOKE ALL ON FUNCTION private.is_control_account(uuid, uuid) FROM PUBLIC, anon, authenticated;

-- The journal form greys these accounts out.
CREATE OR REPLACE FUNCTION public.manual_journal_control_accounts(_tenant uuid)
RETURNS SETOF uuid
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO ''
AS $$
  SELECT c.id FROM public.chart_of_accounts c
   WHERE c.tenant_id = _tenant
     AND private.has_module_access(_tenant, 'accounting', 'view')
     AND private.is_control_account(_tenant, c.id);
$$;
REVOKE ALL ON FUNCTION public.manual_journal_control_accounts(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.manual_journal_control_accounts(uuid) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.create_manual_journal_entry(_tenant uuid, _entry_date date, _reference text, _description text, _lines jsonb)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'private'
AS $function$
DECLARE entry_id uuid; debit_total numeric; credit_total numeric;
BEGIN
  IF NOT private.has_module_access(_tenant, 'accounting', 'edit') THEN RAISE EXCEPTION 'permission_denied'; END IF;
  IF jsonb_typeof(_lines) <> 'array' OR jsonb_array_length(_lines) < 2 THEN RAISE EXCEPTION 'Ən azı iki jurnal sətri tələb olunur'; END IF;
  IF EXISTS (SELECT 1 FROM jsonb_array_elements(_lines) line
              WHERE COALESCE((line->>'debit')::numeric, 0) < 0 OR COALESCE((line->>'credit')::numeric, 0) < 0) THEN
    RAISE EXCEPTION 'Jurnal məbləği mənfi ola bilməz';
  END IF;
  SELECT COALESCE(sum((line->>'debit')::numeric),0), COALESCE(sum((line->>'credit')::numeric),0)
    INTO debit_total, credit_total FROM jsonb_array_elements(_lines) line;
  IF debit_total <= 0 OR abs(debit_total-credit_total) > 0.009 THEN RAISE EXCEPTION 'Jurnal balanslı deyil'; END IF;
  IF EXISTS (SELECT 1 FROM jsonb_array_elements(_lines) line LEFT JOIN public.chart_of_accounts a ON a.id=(line->>'account_id')::uuid AND a.tenant_id=_tenant WHERE a.id IS NULL) THEN
    RAISE EXCEPTION 'Jurnal hesabı şirkətə aid deyil';
  END IF;
  IF EXISTS (SELECT 1 FROM jsonb_array_elements(_lines) line WHERE private.is_control_account(_tenant, (line->>'account_id')::uuid)) THEN
    RAISE EXCEPTION 'Kassa, debitor (1200), anbar (2050), təchizatçı (2200) və avans (2300) hesablarına əl ilə jurnal yazılışı edilə bilməz; bu qalıqlar yalnız sənədlərlə dəyişir';
  END IF;
  INSERT INTO public.journal_entries(tenant_id,entry_date,reference,description,source_type,created_by)
  VALUES(_tenant,_entry_date,nullif(trim(_reference),''),nullif(trim(_description),''),'manual',auth.uid()) RETURNING id INTO entry_id;
  INSERT INTO public.journal_lines(entry_id,account_id,debit,credit,memo,line_no)
  SELECT entry_id,(line->>'account_id')::uuid,COALESCE((line->>'debit')::numeric,0),COALESCE((line->>'credit')::numeric,0),nullif(line->>'memo',''),ordinality
  FROM jsonb_array_elements(_lines) WITH ORDINALITY AS rows(line,ordinality);
  RETURN entry_id;
END $function$;
REVOKE ALL ON FUNCTION public.create_manual_journal_entry(uuid,date,text,text,jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_manual_journal_entry(uuid,date,text,text,jsonb) TO authenticated, service_role;

-- A draft saved before this migration may still name a control account; it cannot be posted.
CREATE OR REPLACE FUNCTION public.post_manual_journal_entry(_entry uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'private'
AS $function$
DECLARE row public.journal_entries%rowtype;
BEGIN
  SELECT * INTO row FROM public.journal_entries WHERE id=_entry FOR UPDATE;
  IF row.id IS NULL OR NOT private.has_module_access(row.tenant_id,'accounting','edit') THEN RAISE EXCEPTION 'permission_denied'; END IF;
  IF row.posted THEN RETURN; END IF;
  IF COALESCE(row.source_type, 'manual') <> 'manual' THEN RAISE EXCEPTION 'Yalnız əl ilə jurnal yazılışı bu əmrlə postlanır'; END IF;
  IF EXISTS (SELECT 1 FROM public.journal_lines l WHERE l.entry_id = row.id AND private.is_control_account(row.tenant_id, l.account_id)) THEN
    RAISE EXCEPTION 'Kassa, debitor (1200), anbar (2050), təchizatçı (2200) və avans (2300) hesablarına əl ilə jurnal yazılışı edilə bilməz; bu qalıqlar yalnız sənədlərlə dəyişir';
  END IF;
  UPDATE public.journal_entries SET posted=true,updated_at=now() WHERE id=row.id;
END $function$;
REVOKE ALL ON FUNCTION public.post_manual_journal_entry(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.post_manual_journal_entry(uuid) TO authenticated, service_role;

-- Reversing an older manual entry is still allowed even when it touched a control account: that only undoes it.
CREATE OR REPLACE FUNCTION public.reverse_journal_entry(_entry uuid, _reason text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'private'
AS $function$
DECLARE original public.journal_entries%rowtype; reversal uuid;
BEGIN
  SELECT * INTO original FROM public.journal_entries WHERE id=_entry FOR UPDATE;
  IF original.id IS NULL OR NOT private.has_module_access(original.tenant_id,'accounting','edit') THEN RAISE EXCEPTION 'permission_denied'; END IF;
  IF NOT original.posted THEN RAISE EXCEPTION 'Yalnız post edilmiş jurnal əks yazılışla ləğv edilir'; END IF;
  IF COALESCE(original.source_type, 'manual') <> 'manual' THEN
    RAISE EXCEPTION 'Sistem yazılışı jurnaldan ləğv edilmir; onu yaradan sənədi ləğv edin';
  END IF;
  IF length(trim(coalesce(_reason,''))) < 3 THEN RAISE EXCEPTION 'Ləğv səbəbini daxil edin'; END IF;
  SELECT id INTO reversal FROM public.journal_entries WHERE source_type='journal_reversal' AND source_id=original.id LIMIT 1;
  IF reversal IS NOT NULL THEN RETURN reversal; END IF;
  INSERT INTO public.journal_entries(tenant_id,entry_date,reference,description,source_type,source_id,created_by)
  VALUES(original.tenant_id,current_date,coalesce(original.reference,original.id::text)||'-R','Əks yazılış: '||trim(_reason),'journal_reversal',original.id,auth.uid()) RETURNING id INTO reversal;
  INSERT INTO public.journal_lines(entry_id,account_id,debit,credit,memo,line_no)
  SELECT reversal,account_id,credit,debit,'Əks: '||coalesce(memo,''),line_no FROM public.journal_lines WHERE entry_id=original.id ORDER BY line_no;
  UPDATE public.journal_entries SET posted=true WHERE id=reversal;
  RETURN reversal;
END $function$;
REVOKE ALL ON FUNCTION public.reverse_journal_entry(uuid,text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.reverse_journal_entry(uuid,text) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.delete_manual_journal_draft(_entry uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE row public.journal_entries%rowtype;
BEGIN
  SELECT * INTO row FROM public.journal_entries WHERE id = _entry FOR UPDATE;
  IF row.id IS NULL OR NOT private.has_module_access(row.tenant_id, 'accounting', 'edit') THEN RAISE EXCEPTION 'permission_denied'; END IF;
  IF row.posted THEN RAISE EXCEPTION 'Post edilmiş jurnal silinə bilməz; əks yazılış yaradın'; END IF;
  IF COALESCE(row.source_type, 'manual') <> 'manual' THEN RAISE EXCEPTION 'Yalnız əl ilə jurnal layihəsi silinir'; END IF;
  DELETE FROM public.journal_lines WHERE entry_id = row.id;
  DELETE FROM public.journal_entries WHERE id = row.id;
END $function$;
REVOKE ALL ON FUNCTION public.delete_manual_journal_draft(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.delete_manual_journal_draft(uuid) TO authenticated, service_role;

REVOKE INSERT, UPDATE, DELETE ON public.journal_entries FROM anon, authenticated;
REVOKE INSERT, UPDATE, DELETE ON public.journal_lines FROM anon, authenticated;

NOTIFY pgrst, 'reload schema';
