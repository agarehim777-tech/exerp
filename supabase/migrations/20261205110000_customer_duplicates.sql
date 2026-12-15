-- Customer duplicate checks over every customer, not just the ones the page loaded.
--
-- The Müştərilər page and the create/edit forms compared FİN/VÖEN, phone and e-mail only against the newest
-- 500 customers in the browser, so with a longer list a duplicate of an older customer went unnoticed.
-- Both functions run as the caller (SECURITY INVOKER): the customers policy already limits rows to the
-- caller's tenants. Archived customers are left out, like in the lists.
-- The key is the same as the browser's: lower case with everything but letters and digits removed;
-- FİN falls back to VÖEN (tax_id).

CREATE OR REPLACE FUNCTION public.find_customer_duplicates(
  _tenant_id uuid, _fin text DEFAULT NULL, _phone text DEFAULT NULL, _email text DEFAULT NULL, _exclude_id uuid DEFAULT NULL)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = ''
AS $$
  WITH wanted AS (
    SELECT 'FİN/VÖEN' AS reason, regexp_replace(lower(coalesce(_fin, '')), '[^a-z0-9əöüğşıç]', '', 'g') AS k
    UNION ALL SELECT 'telefon', regexp_replace(lower(coalesce(_phone, '')), '[^a-z0-9əöüğşıç]', '', 'g')
    UNION ALL SELECT 'e-poçt', regexp_replace(lower(coalesce(_email, '')), '[^a-z0-9əöüğşıç]', '', 'g')
  ), keyed AS (
    SELECT c.id, c.name, x.reason, x.k
    FROM public.customers c
    CROSS JOIN LATERAL (VALUES
      ('FİN/VÖEN', regexp_replace(lower(coalesce(nullif(c.fin, ''), c.tax_id, '')), '[^a-z0-9əöüğşıç]', '', 'g')),
      ('telefon', regexp_replace(lower(coalesce(c.phone, '')), '[^a-z0-9əöüğşıç]', '', 'g')),
      ('e-poçt', regexp_replace(lower(coalesce(c.email, '')), '[^a-z0-9əöüğşıç]', '', 'g'))
    ) AS x(reason, k)
    WHERE c.tenant_id = _tenant_id AND c.archived_at IS NULL AND (_exclude_id IS NULL OR c.id <> _exclude_id)
  )
  SELECT coalesce(jsonb_agg(DISTINCT jsonb_build_object('id', keyed.id, 'name', keyed.name)), '[]'::jsonb)
  FROM keyed JOIN wanted ON wanted.reason = keyed.reason AND wanted.k <> '' AND keyed.k = wanted.k;
$$;

CREATE OR REPLACE FUNCTION public.customer_duplicate_pairs(_tenant_id uuid, _limit integer DEFAULT 50)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = ''
AS $$
  WITH keyed AS (
    SELECT c.id, c.name, c.created_at, x.reason, x.k
    FROM public.customers c
    CROSS JOIN LATERAL (VALUES
      ('FİN/VÖEN', regexp_replace(lower(coalesce(nullif(c.fin, ''), c.tax_id, '')), '[^a-z0-9əöüğşıç]', '', 'g')),
      ('telefon', regexp_replace(lower(coalesce(c.phone, '')), '[^a-z0-9əöüğşıç]', '', 'g')),
      ('e-poçt', regexp_replace(lower(coalesce(c.email, '')), '[^a-z0-9əöüğşıç]', '', 'g'))
    ) AS x(reason, k)
    WHERE c.tenant_id = _tenant_id AND c.archived_at IS NULL AND x.k <> ''
  ), pairs AS (
    SELECT DISTINCT ON (a.id, b.id) a.id AS left_id, a.name AS left_name, b.id AS right_id, b.name AS right_name, a.created_at
    FROM keyed a JOIN keyed b ON a.reason = b.reason AND a.k = b.k AND a.id < b.id
    ORDER BY a.id, b.id
  )
  SELECT coalesce(jsonb_agg(jsonb_build_object('left_id', p.left_id, 'left_name', p.left_name,
    'right_id', p.right_id, 'right_name', p.right_name)), '[]'::jsonb)
  FROM (SELECT * FROM pairs ORDER BY created_at DESC, left_id, right_id LIMIT greatest(1, least(coalesce(_limit, 50), 500))) p;
$$;

REVOKE ALL ON FUNCTION public.find_customer_duplicates(uuid, text, text, text, uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.customer_duplicate_pairs(uuid, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.find_customer_duplicates(uuid, text, text, text, uuid) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.customer_duplicate_pairs(uuid, integer) TO authenticated, service_role;

NOTIFY pgrst, 'reload schema';
