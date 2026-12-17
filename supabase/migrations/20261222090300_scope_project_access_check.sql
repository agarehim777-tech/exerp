-- Resolve project diagnostics with the caller's RLS and selected company.
CREATE OR REPLACE FUNCTION public.check_project_access(_project uuid)
RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path = ''
AS $$
DECLARE
  uid uuid := auth.uid();
  tid uuid;
  p record;
BEGIN
  IF uid IS NULL THEN
    RETURN jsonb_build_object('authenticated', false);
  END IF;

  SELECT active_tenant_id INTO tid FROM public.profiles WHERE id = uid;
  SELECT id, tenant_id, user_id, name, status INTO p
    FROM public.projects
    WHERE id = _project AND tenant_id = tid
      AND private.has_module_access(tid, 'projects', 'view');

  IF NOT FOUND THEN
    RETURN jsonb_build_object('found', false, 'project_id', _project);
  END IF;

  RETURN jsonb_build_object(
    'found', true, 'project_id', p.id, 'name', p.name, 'status', p.status,
    'tenant_id', p.tenant_id, 'owner_user_id', p.user_id,
    'is_owner', p.user_id = uid,
    'is_tenant_member', true,
    'is_tenant_admin', public.is_tenant_admin(tid, uid),
    'can_view', true,
    'can_edit', private.has_module_access(tid, 'projects', 'edit')
                AND (public.is_tenant_admin(tid, uid) OR p.user_id = uid),
    'checked_at', now()
  );
END;
$$;

REVOKE ALL ON FUNCTION public.check_project_access(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.check_project_access(uuid) TO authenticated;
