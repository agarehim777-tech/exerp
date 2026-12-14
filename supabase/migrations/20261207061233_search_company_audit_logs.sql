CREATE FUNCTION public.search_company_audit_logs(
  _tenant_id uuid, _query text DEFAULT '', _table text DEFAULT '', _action text DEFAULT '',
  _from date DEFAULT NULL, _through date DEFAULT NULL, _offset integer DEFAULT 0
)
RETURNS jsonb LANGUAGE sql STABLE SECURITY INVOKER SET search_path = ''
AS $$
  WITH matched AS MATERIALIZED (
    SELECT a.id, a.created_at, a.action
    FROM public.audit_logs a
    WHERE a.tenant_id = _tenant_id
      AND (coalesce(_table, '') = '' OR a.table_name = _table)
      AND (coalesce(_action, '') = '' OR a.action = _action)
      AND (_from IS NULL OR a.created_at >= (_from::timestamp AT TIME ZONE 'Asia/Baku'))
      AND (_through IS NULL OR a.created_at < ((_through + 1)::timestamp AT TIME ZONE 'Asia/Baku'))
      AND (coalesce(trim(_query), '') = '' OR strpos(
        lower(concat_ws(' ', a.record_id::text, a.table_name, a.old_data::text, a.new_data::text)),
        lower(left(trim(_query), 120))
      ) > 0)
  ), page AS (
    SELECT id FROM matched ORDER BY created_at DESC, id DESC
    LIMIT 100 OFFSET greatest(coalesce(_offset, 0), 0)
  )
  SELECT jsonb_build_object(
    'rows', coalesce((SELECT jsonb_agg(to_jsonb(a) ORDER BY a.created_at DESC, a.id DESC)
      FROM page JOIN public.audit_logs a ON a.id = page.id), '[]'::jsonb),
    'stats', (SELECT jsonb_build_object(
      'total', count(*), 'inserts', count(*) FILTER (WHERE action = 'INSERT'),
      'updates', count(*) FILTER (WHERE action = 'UPDATE'), 'deletes', count(*) FILTER (WHERE action = 'DELETE')
    ) FROM matched)
  );
$$;

REVOKE ALL ON FUNCTION public.search_company_audit_logs(uuid, text, text, text, date, date, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.search_company_audit_logs(uuid, text, text, text, date, date, integer) TO authenticated;
