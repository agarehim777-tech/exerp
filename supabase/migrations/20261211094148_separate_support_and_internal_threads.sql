-- Keep the old snapshot copy for recovery, not in the tenant-wide readable payload.
-- The CLI sends statements separately. Keep the locks and both archive moves
-- inside one statement so concurrent legacy writes cannot escape the archive.
DO $archive$
BEGIN
LOCK TABLE public.tenant_state_snapshots, public.workflow_records,
  public.workflow_lines, public.workflow_approvals IN SHARE ROW EXCLUSIVE MODE;

CREATE TABLE private.legacy_message_snapshot_archive (
  tenant_id uuid PRIMARY KEY REFERENCES public.tenants(id) ON DELETE CASCADE,
  payload jsonb NOT NULL,
  archived_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE private.legacy_message_snapshot_archive ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON private.legacy_message_snapshot_archive FROM PUBLIC, anon, authenticated;

INSERT INTO private.legacy_message_snapshot_archive (tenant_id, payload)
SELECT tenant_id, (SELECT jsonb_object_agg(key, value) FROM jsonb_each(state)
                   WHERE key IN ('conversations', 'supportTickets'))
FROM public.tenant_state_snapshots
WHERE state ?| ARRAY['conversations', 'supportTickets'];

UPDATE public.tenant_state_snapshots
SET state = state - ARRAY['conversations', 'supportTickets']
WHERE state ?| ARRAY['conversations', 'supportTickets'];

ALTER TABLE public.tenant_state_snapshots ADD CONSTRAINT tenant_snapshot_no_conversations
CHECK (NOT (state ?| ARRAY['conversations', 'supportTickets']));

-- The old workflow mirror has tenant-wide readers. Archive it with its children
-- and block stale clients from creating another copy of a thread there.
CREATE TABLE private.legacy_message_workflow_archive (
  id uuid PRIMARY KEY,
  tenant_id uuid NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  payload jsonb NOT NULL,
  archived_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE private.legacy_message_workflow_archive ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON private.legacy_message_workflow_archive FROM PUBLIC, anon, authenticated;

INSERT INTO private.legacy_message_workflow_archive (id, tenant_id, payload)
SELECT r.id, r.tenant_id, jsonb_build_object(
  'record', to_jsonb(r),
  'lines', coalesce((SELECT jsonb_agg(to_jsonb(l) ORDER BY l.line_no)
    FROM public.workflow_lines l WHERE l.workflow_id = r.id), '[]'::jsonb),
  'approvals', coalesce((SELECT jsonb_agg(to_jsonb(a) ORDER BY a.step_no)
    FROM public.workflow_approvals a WHERE a.workflow_id = r.id), '[]'::jsonb)
)
FROM public.workflow_records r
WHERE r.module = 'communications' AND r.record_type IN ('direct_thread', 'group_thread');

DELETE FROM public.workflow_records
WHERE module = 'communications' AND record_type IN ('direct_thread', 'group_thread');
ALTER TABLE public.workflow_records ADD CONSTRAINT workflow_records_no_message_threads
CHECK (module <> 'communications' OR record_type NOT IN ('direct_thread', 'group_thread'));
END;
$archive$;

ALTER POLICY support_tickets_read ON public.support_tickets
USING (coalesce(private.has_module_access(tenant_id, 'support', 'view'), false));
ALTER POLICY support_tickets_insert ON public.support_tickets
WITH CHECK (coalesce(private.has_module_access(tenant_id, 'support', 'edit'), false));
ALTER POLICY support_tickets_update ON public.support_tickets
USING (coalesce(private.has_module_access(tenant_id, 'support', 'edit'), false))
WITH CHECK (coalesce(private.has_module_access(tenant_id, 'support', 'edit'), false));

CREATE FUNCTION private.is_support_thread(_type text, _ticket_id text)
RETURNS boolean LANGUAGE sql IMMUTABLE SET search_path = ''
AS $$
  SELECT coalesce(_type = 'task' AND nullif(btrim(_ticket_id), '') IS NOT NULL, false)
$$;
REVOKE ALL ON FUNCTION private.is_support_thread(text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.is_support_thread(text, text) TO authenticated, service_role;

DROP POLICY message_threads_read ON public.message_threads;
CREATE POLICY message_threads_read ON public.message_threads FOR SELECT TO authenticated USING (
  CASE WHEN private.is_support_thread(type, ticket_id)
    THEN coalesce(private.has_module_access(tenant_id, 'support', 'view'), false)
    ELSE coalesce(private.has_module_access(tenant_id, 'messages', 'view'), false)
  END
);
DROP POLICY message_threads_insert ON public.message_threads;
CREATE POLICY message_threads_insert ON public.message_threads FOR INSERT TO authenticated WITH CHECK (
  CASE WHEN private.is_support_thread(type, ticket_id)
    THEN coalesce(private.has_module_access(tenant_id, 'support', 'edit'), false)
    ELSE coalesce(private.has_module_access(tenant_id, 'messages', 'edit'), false)
  END
);
DROP POLICY message_threads_update ON public.message_threads;
CREATE POLICY message_threads_update ON public.message_threads FOR UPDATE TO authenticated USING (
  CASE WHEN private.is_support_thread(type, ticket_id)
    THEN coalesce(private.has_module_access(tenant_id, 'support', 'edit'), false)
    ELSE coalesce(private.has_module_access(tenant_id, 'messages', 'edit'), false)
  END
) WITH CHECK (
  CASE WHEN private.is_support_thread(type, ticket_id)
    THEN coalesce(private.has_module_access(tenant_id, 'support', 'edit'), false)
    ELSE coalesce(private.has_module_access(tenant_id, 'messages', 'edit'), false)
  END
);
DROP POLICY message_threads_delete ON public.message_threads;
CREATE POLICY message_threads_delete ON public.message_threads FOR DELETE TO authenticated USING (
  coalesce(private.has_module_access(tenant_id, 'messages', 'edit'), false)
  AND (NOT private.is_support_thread(type, ticket_id)
    OR coalesce(private.has_module_access(tenant_id, 'support', 'edit'), false))
);

-- A ticket link on a direct chat does not turn the chat into a support thread.
CREATE FUNCTION private.keep_message_thread_scope()
RETURNS trigger LANGUAGE plpgsql SET search_path = ''
AS $$
BEGIN
  IF NEW.tenant_id IS DISTINCT FROM OLD.tenant_id
    OR NEW.record_key IS DISTINCT FROM OLD.record_key
    OR private.is_support_thread(NEW.type, NEW.ticket_id)
       IS DISTINCT FROM private.is_support_thread(OLD.type, OLD.ticket_id)
    OR (private.is_support_thread(OLD.type, OLD.ticket_id) AND NEW.ticket_id IS DISTINCT FROM OLD.ticket_id)
  THEN
    RAISE EXCEPTION 'MESSAGE_THREAD_SCOPE_IMMUTABLE' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION private.keep_message_thread_scope() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER message_threads_keep_scope BEFORE UPDATE ON public.message_threads
FOR EACH ROW EXECUTE FUNCTION private.keep_message_thread_scope();
