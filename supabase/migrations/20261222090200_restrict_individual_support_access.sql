CREATE TABLE private.support_access_restrictions (
  tenant_id uuid NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  access_level text NOT NULL CHECK (access_level IN ('read_only', 'denied')),
  PRIMARY KEY (tenant_id, user_id)
);
REVOKE ALL ON private.support_access_restrictions FROM PUBLIC, anon, authenticated;

CREATE FUNCTION private.support_access_allows(_tenant_id uuid, _action text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $$
  SELECT NOT EXISTS (
    SELECT 1 FROM private.support_access_restrictions r
    JOIN public.tenant_members m USING (tenant_id, user_id)
    WHERE r.tenant_id = _tenant_id AND r.user_id = auth.uid()
      AND m.role IN ('member', 'viewer')
      AND (r.access_level = 'denied' OR _action = 'edit')
  );
$$;
REVOKE ALL ON FUNCTION private.support_access_allows(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.support_access_allows(uuid, text) TO authenticated;

CREATE POLICY individual_support_select ON public.support_tickets
  AS RESTRICTIVE FOR SELECT TO authenticated
  USING (private.support_access_allows(tenant_id, 'view'));
CREATE POLICY individual_support_insert ON public.support_tickets
  AS RESTRICTIVE FOR INSERT TO authenticated
  WITH CHECK (private.support_access_allows(tenant_id, 'edit'));
CREATE POLICY individual_support_update ON public.support_tickets
  AS RESTRICTIVE FOR UPDATE TO authenticated
  USING (private.support_access_allows(tenant_id, 'edit'))
  WITH CHECK (private.support_access_allows(tenant_id, 'edit'));
CREATE POLICY individual_support_delete ON public.support_tickets
  AS RESTRICTIVE FOR DELETE TO authenticated
  USING (private.support_access_allows(tenant_id, 'edit'));
-- Internal chats are not support conversations; only threads that private.is_support_thread marks as one
-- (20261211094148) follow the per-member Support restriction.
CREATE POLICY individual_support_select ON public.message_threads
  AS RESTRICTIVE FOR SELECT TO authenticated
  USING (NOT private.is_support_thread(type, ticket_id) OR private.support_access_allows(tenant_id, 'view'));
CREATE POLICY individual_support_insert ON public.message_threads
  AS RESTRICTIVE FOR INSERT TO authenticated
  WITH CHECK (NOT private.is_support_thread(type, ticket_id) OR private.support_access_allows(tenant_id, 'edit'));
CREATE POLICY individual_support_update ON public.message_threads
  AS RESTRICTIVE FOR UPDATE TO authenticated
  USING (NOT private.is_support_thread(type, ticket_id) OR private.support_access_allows(tenant_id, 'edit'))
  WITH CHECK (NOT private.is_support_thread(type, ticket_id) OR private.support_access_allows(tenant_id, 'edit'));
CREATE POLICY individual_support_delete ON public.message_threads
  AS RESTRICTIVE FOR DELETE TO authenticated
  USING (NOT private.is_support_thread(type, ticket_id) OR private.support_access_allows(tenant_id, 'edit'));

CREATE FUNCTION public.list_support_access_restrictions(_tenant_id uuid)
RETURNS TABLE (user_id uuid, access_level text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $$
  SELECT r.user_id, r.access_level
  FROM private.support_access_restrictions r
  JOIN public.tenant_members m USING (tenant_id, user_id)
  WHERE r.tenant_id = _tenant_id AND m.role IN ('member', 'viewer')
    AND (r.user_id = auth.uid() OR private.is_tenant_admin(_tenant_id, auth.uid()));
$$;

CREATE FUNCTION public.set_support_access_restriction(_tenant_id uuid, _member_id uuid, _access_level text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
  target_user uuid;
BEGIN
  IF auth.uid() IS NULL OR NOT private.is_tenant_admin(_tenant_id, auth.uid()) THEN
    RAISE EXCEPTION 'permission_denied' USING ERRCODE = '42501';
  END IF;
  IF _access_level IS NULL OR _access_level NOT IN ('role_default', 'read_only', 'denied') THEN
    RAISE EXCEPTION 'invalid_support_access_level' USING ERRCODE = '22023';
  END IF;
  SELECT m.user_id INTO target_user FROM public.tenant_members m
    WHERE m.tenant_id = _tenant_id AND m.id = _member_id AND m.role IN ('member', 'viewer')
    FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'permission_denied' USING ERRCODE = '42501'; END IF;
  IF _access_level = 'role_default' THEN
    DELETE FROM private.support_access_restrictions WHERE tenant_id = _tenant_id AND user_id = target_user;
  ELSE
    INSERT INTO private.support_access_restrictions(tenant_id, user_id, access_level)
      VALUES (_tenant_id, target_user, _access_level)
      ON CONFLICT (tenant_id, user_id) DO UPDATE SET access_level = EXCLUDED.access_level;
  END IF;
END;
$$;

REVOKE ALL ON FUNCTION public.list_support_access_restrictions(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.set_support_access_restriction(uuid, uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.list_support_access_restrictions(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.set_support_access_restriction(uuid, uuid, text) TO authenticated;
