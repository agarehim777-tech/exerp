ALTER TABLE public.projects
  ADD COLUMN legacy_record_key text,
  ADD COLUMN roi_metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  ADD CONSTRAINT projects_tenant_project_unique UNIQUE (tenant_id, id),
  ADD CONSTRAINT projects_tenant_legacy_key_unique UNIQUE (tenant_id, legacy_record_key);

-- Merge only an exact legacy identifier in the same company. Preserve the old
-- metadata and keep the old table available for rollback and reconciliation.
UPDATE public.projects p
SET legacy_record_key = r.record_key, roi_metadata = r.metadata
FROM public.project_records r
WHERE r.tenant_id = p.tenant_id AND r.record_key = p.id::text;

INSERT INTO public.projects (tenant_id, user_id, name, description, budget, start_date, end_date, legacy_record_key, roi_metadata)
SELECT r.tenant_id,
  coalesce((SELECT u.id FROM auth.users u WHERE u.id = t.created_by),
    (SELECT u.id FROM public.tenant_members m JOIN auth.users u ON u.id = m.user_id
     WHERE m.tenant_id = r.tenant_id ORDER BY (m.role IN ('owner','admin')) DESC, m.created_at, m.id LIMIT 1)),
  coalesce(nullif(btrim(r.metadata->>'name'), ''), r.record_key),
  r.metadata->>'description',
  CASE WHEN r.metadata->>'budget' ~ '^[0-9]{1,12}(\.[0-9]{1,2})?$' THEN (r.metadata->>'budget')::numeric ELSE 0 END,
  CASE WHEN r.metadata->>'start' ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' AND pg_input_is_valid(r.metadata->>'start', 'date')
    THEN (r.metadata->>'start')::date END,
  CASE WHEN r.metadata->>'end' ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' AND pg_input_is_valid(r.metadata->>'end', 'date')
    THEN (r.metadata->>'end')::date END,
  r.record_key, r.metadata
FROM public.project_records r
JOIN public.tenants t ON t.id = r.tenant_id
WHERE NOT EXISTS (SELECT 1 FROM public.projects p WHERE p.tenant_id = r.tenant_id AND p.legacy_record_key = r.record_key);

ALTER TABLE public.orders ADD COLUMN project_id uuid;
ALTER TABLE public.expenses ADD COLUMN project_id uuid;
ALTER TABLE public.orders ADD CONSTRAINT orders_tenant_project_fk
  FOREIGN KEY (tenant_id, project_id) REFERENCES public.projects (tenant_id, id) ON DELETE RESTRICT;
ALTER TABLE public.expenses ADD CONSTRAINT expenses_tenant_project_fk
  FOREIGN KEY (tenant_id, project_id) REFERENCES public.projects (tenant_id, id) ON DELETE RESTRICT;
CREATE INDEX orders_tenant_project_idx ON public.orders (tenant_id, project_id) WHERE project_id IS NOT NULL;
CREATE INDEX expenses_tenant_project_idx ON public.expenses (tenant_id, project_id) WHERE project_id IS NOT NULL;

CREATE POLICY projects_current_company ON public.projects AS RESTRICTIVE FOR ALL TO authenticated
USING (tenant_id IN (SELECT private.member_tenant_ids()))
WITH CHECK (tenant_id IN (SELECT private.member_tenant_ids()));
CREATE POLICY projects_create_permission ON public.projects AS RESTRICTIVE FOR INSERT TO authenticated
WITH CHECK (private.has_module_access(tenant_id, 'projects', 'edit'));

CREATE FUNCTION private.guard_erp_project_assignment()
RETURNS trigger LANGUAGE plpgsql SET search_path = ''
AS $$
BEGIN
  IF current_user IN ('authenticated', 'anon') AND
     (CASE WHEN TG_OP = 'INSERT' THEN NEW.project_id IS NOT NULL ELSE NEW.project_id IS DISTINCT FROM OLD.project_id END)
  THEN
    RAISE EXCEPTION 'project_assignment_requires_command' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION private.guard_erp_project_assignment() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER orders_project_assignment_guard BEFORE INSERT OR UPDATE OF project_id ON public.orders
FOR EACH ROW EXECUTE FUNCTION private.guard_erp_project_assignment();
CREATE TRIGGER expenses_project_assignment_guard BEFORE INSERT OR UPDATE OF project_id ON public.expenses
FOR EACH ROW EXECUTE FUNCTION private.guard_erp_project_assignment();

CREATE FUNCTION private.assign_erp_project(_tenant_id uuid, _kind text, _record_id uuid, _project_id uuid, _expected_project_id uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
  actor uuid := auth.uid();
  permission_module text;
  before_project uuid;
  record_status text;
  seller uuid;
BEGIN
  permission_module := CASE _kind WHEN 'sale' THEN 'sales' WHEN 'expense' THEN 'finance' END;
  IF actor IS NULL OR permission_module IS NULL
    OR NOT coalesce(private.has_module_access(_tenant_id, permission_module, 'edit'), false)
    OR NOT coalesce(private.has_module_access(_tenant_id, 'projects', 'edit'), false)
  THEN RAISE EXCEPTION 'permission_denied' USING ERRCODE = '42501'; END IF;

  IF _kind = 'sale' THEN
    SELECT project_id, status::text, created_by INTO before_project, record_status, seller
    FROM public.orders WHERE tenant_id = _tenant_id AND id = _record_id FOR UPDATE;
  ELSE
    SELECT project_id, status::text INTO before_project, record_status
    FROM public.expenses WHERE tenant_id = _tenant_id AND id = _record_id FOR UPDATE;
  END IF;
  IF NOT FOUND THEN RAISE EXCEPTION 'project_assignment_record_not_found'; END IF;
  IF _kind = 'sale' AND seller IS DISTINCT FROM actor
    AND NOT coalesce(private.is_tenant_admin(_tenant_id, actor), false)
  THEN RAISE EXCEPTION 'permission_denied' USING ERRCODE = '42501'; END IF;
  IF record_status IN ('cancelled', 'rejected') THEN RAISE EXCEPTION 'project_assignment_record_cancelled'; END IF;
  IF before_project IS NOT DISTINCT FROM _project_id THEN RETURN before_project; END IF;
  IF before_project IS DISTINCT FROM _expected_project_id THEN RAISE EXCEPTION 'project_assignment_stale'; END IF;
  IF _project_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.projects WHERE tenant_id = _tenant_id AND id = _project_id
  ) THEN RAISE EXCEPTION 'project_assignment_unknown_project'; END IF;

  IF _kind = 'sale' THEN
    UPDATE public.orders SET project_id = _project_id WHERE tenant_id = _tenant_id AND id = _record_id;
  ELSE
    UPDATE public.expenses SET project_id = _project_id WHERE tenant_id = _tenant_id AND id = _record_id;
  END IF;
  INSERT INTO public.audit_events (id, tenant_id, actor_id, module, action, detail, payload)
  VALUES (gen_random_uuid()::text, _tenant_id, actor, 'projects', 'project_assignment_changed',
    'Layihə əlaqəsi yeniləndi', jsonb_build_object('kind', _kind, 'record_id', _record_id,
      'previous_project_id', before_project, 'project_id', _project_id));
  RETURN _project_id;
END;
$$;
REVOKE ALL ON FUNCTION private.assign_erp_project(uuid,text,uuid,uuid,uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.assign_erp_project(uuid,text,uuid,uuid,uuid) TO authenticated;

CREATE FUNCTION public.assign_erp_project(_tenant_id uuid, _kind text, _record_id uuid, _project_id uuid, _expected_project_id uuid)
RETURNS uuid LANGUAGE sql SECURITY INVOKER SET search_path = ''
AS $$
  SELECT private.assign_erp_project(_tenant_id, _kind, _record_id, _project_id, _expected_project_id)
$$;
REVOKE ALL ON FUNCTION public.assign_erp_project(uuid,text,uuid,uuid,uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.assign_erp_project(uuid,text,uuid,uuid,uuid) TO authenticated;
