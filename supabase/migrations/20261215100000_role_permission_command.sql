-- Settings → role permissions upserted role_permissions directly, but signed-in users have only SELECT on it,
-- so every toggle failed. The table is shared by every company, so a company admin must not change it; only a
-- platform admin can, through set_role_permission. The page shows the matrix read-only to everyone else.

CREATE OR REPLACE FUNCTION public.set_role_permission(_role public.app_role, _module text, _can_view boolean, _can_edit boolean)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $$
BEGIN
  IF auth.uid() IS NULL OR NOT coalesce(private.is_platform_admin(auth.uid()), false) THEN
    RAISE EXCEPTION 'permission_denied';
  END IF;
  IF _role::text = 'owner' THEN RAISE EXCEPTION 'owner_permissions_fixed'; END IF;
  IF nullif(trim(coalesce(_module, '')), '') IS NULL OR length(_module) > 64 THEN RAISE EXCEPTION 'invalid_module'; END IF;
  INSERT INTO public.role_permissions (role, module, can_view, can_edit)
  VALUES (_role, trim(_module), coalesce(_can_view, false) OR coalesce(_can_edit, false), coalesce(_can_edit, false))
  ON CONFLICT (role, module) DO UPDATE
    SET can_view = EXCLUDED.can_view, can_edit = EXCLUDED.can_edit;
END;
$$;
REVOKE ALL ON FUNCTION public.set_role_permission(public.app_role, text, boolean, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_role_permission(public.app_role, text, boolean, boolean) TO authenticated, service_role;

NOTIFY pgrst, 'reload schema';
