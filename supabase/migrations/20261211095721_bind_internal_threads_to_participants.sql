-- Legacy rows lack a verified creator and roster. Keep their content intact;
-- an empty roster is deliberately not visible through the authenticated API.
ALTER TABLE public.message_threads
ADD COLUMN participant_user_ids uuid[] NOT NULL DEFAULT '{}'::uuid[];

CREATE FUNCTION private.valid_message_roster(_tenant uuid, _key text, _type text, _users uuid[])
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $$
  SELECT coalesce((SELECT auth.uid()) = ANY(_users), false)
    AND coalesce(array_ndims(_users) = 1, false)
    AND CASE _type
      WHEN 'direct' THEN cardinality(_users) = 2
      WHEN 'group' THEN cardinality(_users) BETWEEN 2 AND 50
      ELSE false
    END
    AND (
      -- An existing participant can still post after a colleague has left the company.
      EXISTS (SELECT 1 FROM public.message_threads t
        WHERE t.tenant_id = _tenant AND t.record_key = _key
          AND t.participant_user_ids = _users AND t.type = _type
          AND NOT private.is_support_thread(t.type, t.ticket_id))
      OR (SELECT count(*) FROM public.tenant_members m
        WHERE m.tenant_id = _tenant AND m.user_id = ANY(_users)) = cardinality(_users)
    )
$$;
REVOKE ALL ON FUNCTION private.valid_message_roster(uuid, text, text, uuid[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.valid_message_roster(uuid, text, text, uuid[]) TO authenticated;

ALTER POLICY message_threads_read ON public.message_threads USING (
  CASE WHEN private.is_support_thread(type, ticket_id)
    THEN private.has_module_access(tenant_id, 'support', 'view')
    ELSE (SELECT auth.uid()) = ANY(participant_user_ids)
      AND private.has_module_access(tenant_id, 'messages', 'view')
  END
);
ALTER POLICY message_threads_insert ON public.message_threads WITH CHECK (
  CASE WHEN private.is_support_thread(type, ticket_id)
    THEN cardinality(participant_user_ids) = 0 AND private.has_module_access(tenant_id, 'support', 'edit')
    ELSE private.has_module_access(tenant_id, 'messages', 'edit')
      AND private.valid_message_roster(tenant_id, record_key, type, participant_user_ids)
  END
);
ALTER POLICY message_threads_update ON public.message_threads USING (
  CASE WHEN private.is_support_thread(type, ticket_id)
    THEN private.has_module_access(tenant_id, 'support', 'edit')
    ELSE (SELECT auth.uid()) = ANY(participant_user_ids)
      AND private.has_module_access(tenant_id, 'messages', 'edit')
  END
) WITH CHECK (
  CASE WHEN private.is_support_thread(type, ticket_id)
    THEN private.has_module_access(tenant_id, 'support', 'edit')
    ELSE (SELECT auth.uid()) = ANY(participant_user_ids)
      AND private.has_module_access(tenant_id, 'messages', 'edit')
  END
);
ALTER POLICY message_threads_delete ON public.message_threads USING (
  private.has_module_access(tenant_id, 'messages', 'edit')
  AND CASE WHEN private.is_support_thread(type, ticket_id)
    THEN private.has_module_access(tenant_id, 'support', 'edit')
    ELSE (SELECT auth.uid()) = ANY(participant_user_ids)
  END
);

CREATE FUNCTION private.keep_message_thread_roster()
RETURNS trigger LANGUAGE plpgsql SET search_path = ''
AS $$
BEGIN
  IF NEW.participant_user_ids IS DISTINCT FROM OLD.participant_user_ids
    OR NEW.type IS DISTINCT FROM OLD.type THEN
    RAISE EXCEPTION 'MESSAGE_THREAD_ROSTER_IMMUTABLE' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION private.keep_message_thread_roster() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER message_threads_keep_roster BEFORE UPDATE ON public.message_threads
FOR EACH ROW EXECUTE FUNCTION private.keep_message_thread_roster();

CREATE FUNCTION private.message_participant_directory(_tenant uuid)
RETURNS TABLE (user_id uuid, full_name text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $$
  SELECT m.user_id, nullif(btrim(p.full_name), '')
  FROM public.tenant_members m
  LEFT JOIN public.profiles p ON p.id = m.user_id
  WHERE m.tenant_id = _tenant
    AND m.user_id <> (SELECT auth.uid())
    AND private.has_module_access(_tenant, 'messages', 'edit')
  ORDER BY coalesce(nullif(btrim(p.full_name), ''), ''), m.user_id
$$;
REVOKE ALL ON FUNCTION private.message_participant_directory(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.message_participant_directory(uuid) TO authenticated;

CREATE FUNCTION public.list_message_participants(_tenant_id uuid)
RETURNS TABLE (user_id uuid, full_name text)
LANGUAGE sql STABLE SECURITY INVOKER SET search_path = ''
AS $$
  SELECT d.user_id, d.full_name FROM private.message_participant_directory(_tenant_id) d
$$;
REVOKE ALL ON FUNCTION public.list_message_participants(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.list_message_participants(uuid) TO authenticated;
