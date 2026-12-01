-- The "İstifadəçilər və rollar" page could not list the company's members.
--
-- It asked PostgREST for tenant_members with an embedded profiles:user_id(email, full_name), but there is no
-- foreign key from tenant_members.user_id to profiles, so every load failed with HTTP 400 ("Could not find a
-- relationship between 'tenant_members' and 'user_id'"). profiles is also readable only by its own user, so a
-- plain second query could not return the colleagues' names either.
--
-- list_tenant_members returns the members of one company with their name and e-mail, only to a signed-in member
-- who can view that company's settings (the page's own module). Nothing else about other users is exposed.

CREATE OR REPLACE FUNCTION public.list_tenant_members(_tenant_id uuid)
RETURNS TABLE (id uuid, user_id uuid, role text, email text, full_name text, created_at timestamptz)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF auth.uid() IS NULL
    OR NOT coalesce(public.is_tenant_member(_tenant_id, auth.uid()), false)
    OR NOT coalesce(private.has_module_access(_tenant_id, 'settings', 'view'), false) THEN
    RAISE EXCEPTION 'permission_denied' USING ERRCODE = '42501';
  END IF;
  RETURN QUERY
    SELECT m.id, m.user_id, m.role::text,
      coalesce(nullif(trim(p.email), ''), u.email::text),
      nullif(trim(p.full_name), ''),
      m.created_at
    FROM public.tenant_members m
    LEFT JOIN public.profiles p ON p.id = m.user_id
    LEFT JOIN auth.users u ON u.id = m.user_id
    WHERE m.tenant_id = _tenant_id
    ORDER BY m.created_at, m.id;
END;
$$;

REVOKE ALL ON FUNCTION public.list_tenant_members(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.list_tenant_members(uuid) TO authenticated, service_role;
