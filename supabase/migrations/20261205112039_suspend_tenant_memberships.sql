CREATE TABLE private.suspended_tenant_members (
  id uuid PRIMARY KEY,
  tenant_id uuid NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  role public.app_role NOT NULL CHECK (role <> 'owner'),
  created_at timestamptz NOT NULL,
  UNIQUE (tenant_id, user_id)
);

REVOKE ALL ON private.suspended_tenant_members FROM PUBLIC, anon, authenticated;

CREATE FUNCTION private.enforce_membership_suspension()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
BEGIN
  PERFORM pg_advisory_xact_lock(hashtextextended('tenant-members:' || NEW.tenant_id::text, 0));
  IF EXISTS (SELECT 1 FROM private.suspended_tenant_members s
    WHERE s.tenant_id = NEW.tenant_id AND s.user_id = NEW.user_id) THEN
    RAISE EXCEPTION 'tenant_membership_suspended' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION private.enforce_membership_suspension() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER enforce_membership_suspension
BEFORE INSERT ON public.tenant_members
FOR EACH ROW EXECUTE FUNCTION private.enforce_membership_suspension();

CREATE FUNCTION public.set_tenant_membership_suspended(_tenant_id uuid, _member_id uuid, _suspended boolean)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
  actor uuid := auth.uid();
  actor_role public.app_role;
  target public.tenant_members%ROWTYPE;
BEGIN
  IF actor IS NULL OR _suspended IS NULL THEN
    RAISE EXCEPTION 'permission_denied' USING ERRCODE = '42501';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('tenant-members:' || _tenant_id::text, 0));
  SELECT m.role INTO actor_role FROM public.tenant_members m
    WHERE m.tenant_id = _tenant_id AND m.user_id = actor FOR SHARE;
  IF actor_role IS NULL OR actor_role NOT IN ('owner', 'admin') THEN
    RAISE EXCEPTION 'permission_denied' USING ERRCODE = '42501';
  END IF;

  IF _suspended THEN
    SELECT * INTO target FROM public.tenant_members
      WHERE tenant_id = _tenant_id AND id = _member_id FOR UPDATE;
  ELSE
    SELECT s.id, s.tenant_id, s.user_id, s.role, s.created_at INTO target
      FROM private.suspended_tenant_members s WHERE s.tenant_id = _tenant_id AND s.id = _member_id;
  END IF;
  IF NOT FOUND OR target.user_id = actor OR target.role = 'owner'
    OR (target.role = 'admin' AND actor_role <> 'owner')
    OR (_suspended AND private.is_platform_admin(target.user_id)) THEN
    RAISE EXCEPTION 'permission_denied' USING ERRCODE = '42501';
  END IF;

  IF _suspended THEN
    INSERT INTO private.suspended_tenant_members(id, tenant_id, user_id, role, created_at)
      VALUES (target.id, target.tenant_id, target.user_id, target.role, target.created_at);
    DELETE FROM public.tenant_members WHERE id = target.id AND tenant_id = _tenant_id;
    UPDATE public.profiles p SET active_tenant_id = (
      SELECT m.tenant_id FROM public.tenant_members m
      WHERE m.user_id = target.user_id ORDER BY m.created_at, m.id LIMIT 1
    ) WHERE p.id = target.user_id AND p.active_tenant_id = _tenant_id;
  ELSE
    DELETE FROM private.suspended_tenant_members WHERE id = target.id AND tenant_id = _tenant_id;
    INSERT INTO public.tenant_members(id, tenant_id, user_id, role, created_at)
      VALUES (target.id, target.tenant_id, target.user_id, target.role, target.created_at);
    UPDATE public.profiles SET active_tenant_id = _tenant_id
      WHERE id = target.user_id AND active_tenant_id IS NULL;
  END IF;
END;
$$;

CREATE FUNCTION public.list_suspended_tenant_members(_tenant_id uuid)
RETURNS TABLE (id uuid, user_id uuid, role text, email text, full_name text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $$
BEGIN
  IF auth.uid() IS NULL OR NOT private.is_tenant_admin(_tenant_id, auth.uid()) THEN
    RAISE EXCEPTION 'permission_denied' USING ERRCODE = '42501';
  END IF;
  RETURN QUERY SELECT s.id, s.user_id, s.role::text, u.email::text, p.full_name
    FROM private.suspended_tenant_members s
    JOIN auth.users u ON u.id = s.user_id
    LEFT JOIN public.profiles p ON p.id = s.user_id
    WHERE s.tenant_id = _tenant_id ORDER BY s.created_at, s.id;
END;
$$;

REVOKE ALL ON FUNCTION public.set_tenant_membership_suspended(uuid, uuid, boolean) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.list_suspended_tenant_members(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_tenant_membership_suspended(uuid, uuid, boolean) TO authenticated;
GRANT EXECUTE ON FUNCTION public.list_suspended_tenant_members(uuid) TO authenticated;
