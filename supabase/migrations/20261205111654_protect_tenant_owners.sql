CREATE OR REPLACE FUNCTION private.protect_tenant_owner()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
  actor uuid := auth.uid();
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF (NEW.id, NEW.tenant_id, NEW.user_id) IS DISTINCT FROM (OLD.id, OLD.tenant_id, OLD.user_id) THEN
      RAISE EXCEPTION 'tenant_membership_identity_immutable' USING ERRCODE = '42501';
    END IF;
    IF OLD.role <> 'owner' OR NEW.role = 'owner' THEN RETURN NEW; END IF;
  ELSE
    IF OLD.role <> 'owner' THEN RETURN OLD; END IF;
    -- A company deletion cascades to all its memberships.
    IF NOT EXISTS (SELECT 1 FROM public.tenants WHERE id = OLD.tenant_id) THEN RETURN OLD; END IF;
  END IF;

  IF actor IS NOT NULL
    AND NOT private.is_platform_admin(actor)
    AND NOT EXISTS (
      SELECT 1 FROM public.tenant_members
      WHERE tenant_id = OLD.tenant_id AND user_id = actor AND role = 'owner'
    ) THEN
    RAISE EXCEPTION 'tenant_owner_change_denied' USING ERRCODE = '42501';
  END IF;

  -- Hold the remaining owners until commit; concurrent removals cannot both succeed.
  PERFORM 1 FROM public.tenant_members
  WHERE tenant_id = OLD.tenant_id AND role = 'owner' AND id <> OLD.id
  ORDER BY id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'tenant_last_owner_required' USING ERRCODE = '23514';
  END IF;

  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION private.protect_tenant_owner() FROM PUBLIC, anon, authenticated;

CREATE TRIGGER protect_tenant_owner
BEFORE UPDATE OR DELETE ON public.tenant_members
FOR EACH ROW EXECUTE FUNCTION private.protect_tenant_owner();

CREATE OR REPLACE FUNCTION public.accept_tenant_invite(_token text)
RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
  inv public.tenant_invites%ROWTYPE;
  uid uuid := auth.uid();
  user_email text;
BEGIN
  IF uid IS NULL THEN RAISE EXCEPTION 'not authenticated'; END IF;
  SELECT email INTO user_email FROM auth.users WHERE id = uid;
  SELECT * INTO inv FROM public.tenant_invites WHERE token = _token FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'invalid invite'; END IF;
  IF inv.accepted_at IS NOT NULL THEN RAISE EXCEPTION 'already accepted'; END IF;
  IF inv.expires_at <= now() THEN RAISE EXCEPTION 'invite expired'; END IF;
  IF user_email IS NULL OR lower(inv.email) IS DISTINCT FROM lower(user_email) THEN
    RAISE EXCEPTION 'invite email mismatch';
  END IF;
  IF inv.role = 'owner' THEN RAISE EXCEPTION 'invalid invite role'; END IF;

  INSERT INTO public.tenant_members(tenant_id, user_id, role)
    SELECT inv.tenant_id, uid, inv.role
    WHERE NOT EXISTS (
      SELECT 1 FROM public.tenant_members WHERE tenant_id = inv.tenant_id AND user_id = uid
    )
    ON CONFLICT (tenant_id, user_id) DO NOTHING;

  UPDATE public.tenant_invites SET accepted_at = now() WHERE id = inv.id;
  UPDATE public.profiles SET active_tenant_id = inv.tenant_id WHERE id = uid AND active_tenant_id IS NULL;
  RETURN inv.tenant_id;
END;
$$;

REVOKE ALL ON FUNCTION public.accept_tenant_invite(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.accept_tenant_invite(text) TO authenticated;
