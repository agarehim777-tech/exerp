-- Rebuild script for the API roles' privileges on schemas public and private.
-- The dumps are taken with --no-privileges (owners differ between projects). Without this script a
-- restored database gives the app roles no access at all ("permission denied for table orders"), and
-- every function whose EXECUTE was revoked from PUBLIC becomes callable by anyone again.
-- Output: REVOKE lines for every object, then the GRANT lines production has. Extension objects are
-- left out: CREATE EXTENSION sets their privileges itself.
WITH roles AS (
  SELECT 0::oid AS oid, 'PUBLIC' AS who
  UNION ALL
  SELECT oid, quote_ident(rolname) FROM pg_roles WHERE rolname IN ('anon', 'authenticated', 'service_role')
), everyone AS (
  SELECT string_agg(who, ', ' ORDER BY who) AS list FROM roles
), objects AS (
  SELECT CASE WHEN c.relkind = 'S' THEN 'SEQUENCE' ELSE 'TABLE' END AS kind,
         format('%I.%I', n.nspname, c.relname) AS name,
         coalesce(c.relacl, acldefault((CASE WHEN c.relkind = 'S' THEN 's' ELSE 'r' END)::"char", c.relowner)) AS acl,
         c.oid AS relid
  FROM pg_class c
  JOIN pg_namespace n ON n.oid = c.relnamespace
  WHERE n.nspname IN ('public', 'private') AND c.relkind IN ('r', 'p', 'v', 'm', 'S', 'f')
    AND NOT EXISTS (SELECT 1 FROM pg_depend d WHERE d.classid = 'pg_class'::regclass AND d.objid = c.oid AND d.deptype = 'e')
  UNION ALL
  SELECT CASE p.prokind WHEN 'p' THEN 'PROCEDURE' ELSE 'FUNCTION' END,
         format('%I.%I(%s)', n.nspname, p.proname, pg_get_function_identity_arguments(p.oid)),
         coalesce(p.proacl, acldefault('f'::"char", p.proowner)),
         NULL::oid
  FROM pg_proc p
  JOIN pg_namespace n ON n.oid = p.pronamespace
  WHERE n.nspname IN ('public', 'private') AND p.prokind IN ('f', 'p', 'a', 'w')
    AND NOT EXISTS (SELECT 1 FROM pg_depend d WHERE d.classid = 'pg_proc'::regclass AND d.objid = p.oid AND d.deptype = 'e')
  UNION ALL
  SELECT 'SCHEMA', quote_ident(n.nspname), coalesce(n.nspacl, acldefault('n'::"char", n.nspowner)), NULL::oid
  FROM pg_namespace n
  WHERE n.nspname IN ('public', 'private')
), default_kinds(kind, code) AS (
  VALUES ('TABLES', 'r'), ('SEQUENCES', 'S'), ('FUNCTIONS', 'f'), ('TYPES', 'T')
)
SELECT line FROM (
  SELECT 1 AS phase, o.kind || ' ' || o.name AS sort_key,
         format('REVOKE ALL ON %s %s FROM %s;', o.kind, o.name, e.list) AS line
  FROM objects o CROSS JOIN everyone e
  UNION ALL
  SELECT 1, 'DEFAULT ' || n.nspname || ' ' || k.kind,
         format('ALTER DEFAULT PRIVILEGES FOR ROLE %I IN SCHEMA %I REVOKE ALL ON %s FROM %s;', current_user, n.nspname, k.kind, e.list)
  FROM pg_namespace n CROSS JOIN default_kinds k CROSS JOIN everyone e
  WHERE n.nspname IN ('public', 'private')
  UNION ALL
  SELECT 2, o.kind || ' ' || o.name || ' ' || r.who || ' ' || a.privilege_type,
         format('GRANT %s ON %s %s TO %s;', a.privilege_type, o.kind, o.name, r.who)
  FROM objects o
  CROSS JOIN LATERAL aclexplode(o.acl) a
  JOIN roles r ON r.oid = a.grantee
  UNION ALL
  SELECT 2, o.kind || ' ' || o.name || ' ' || att.attname || ' ' || r.who || ' ' || a.privilege_type,
         format('GRANT %s (%I) ON TABLE %s TO %s;', a.privilege_type, att.attname, o.name, r.who)
  FROM objects o
  JOIN pg_attribute att ON att.attrelid = o.relid AND att.attnum > 0 AND NOT att.attisdropped AND att.attacl IS NOT NULL
  CROSS JOIN LATERAL aclexplode(att.attacl) a
  JOIN roles r ON r.oid = a.grantee
  UNION ALL
  SELECT 2, 'DEFAULT ' || n.nspname || ' ' || k.kind || ' ' || r.who || ' ' || a.privilege_type,
         format('ALTER DEFAULT PRIVILEGES FOR ROLE %I IN SCHEMA %I GRANT %s ON %s TO %s;', current_user, n.nspname, a.privilege_type, k.kind, r.who)
  FROM pg_default_acl d
  JOIN pg_namespace n ON n.oid = d.defaclnamespace
  JOIN default_kinds k ON k.code = d.defaclobjtype
  CROSS JOIN LATERAL aclexplode(d.defaclacl) a
  JOIN roles r ON r.oid = a.grantee
  WHERE d.defaclrole = (SELECT oid FROM pg_roles WHERE rolname = current_user) AND n.nspname IN ('public', 'private')
) s
ORDER BY phase, sort_key;
