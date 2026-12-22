#!/usr/bin/env bash
# Runs INSIDE the disposable Supabase DB. No hosted connection arguments accepted.
set -euo pipefail
test -f /.dockerenv
export PGHOST=127.0.0.1 PGPORT=5432 PGUSER=postgres PGPASSWORD=postgres PGDATABASE=postgres
umask 077
dir=$(mktemp -d)
trap 'rm -rf "$dir"' EXIT
cd "$dir"
tar -xzf -
sql() { psql -XqAt -v ON_ERROR_STOP=1 "$@"; }
stage=manifest
exec 3>&2
(
  trap 'echo "Supabase restore failed: $stage at line $LINENO" >&3; if [[ "$1" == fixture ]]; then grep -Ei "error|fatal|not found|denied|unrecognized" diagnostics | head -8 >&3; fi' ERR
  test -s privileges.sql
  test "$(wc -l < fingerprint.txt)" = 15
  stage=empty-target
  test "$(sql -c "select count(*) from auth.users")" = 0
  test "$(sql -c "select count(*) from pg_tables where schemaname in ('public','private')")" = 0
  stage=identities
  pg_restore -d postgres --data-only --schema=auth --table=users --table=identities --single-transaction --exit-on-error --no-owner --no-privileges data.dump
  stage=application
  pg_restore --list application.dump > list
  grep -v -E '^[0-9]+; [0-9]+ [0-9]+ SCHEMA - public ' list > toc
  pg_restore -d postgres --use-list=toc --single-transaction --exit-on-error --no-owner --no-privileges application.dump
  stage=grants
  sql --single-transaction -f privileges.sql
  if test "$(sql -c "select to_regprocedure('public.erp_pre_request()') is not null")" = t; then
    sql -c "alter role authenticator set pgrst.db_pre_request = 'public.erp_pre_request'; notify pgrst, 'reload config'"
  fi
  sql -f /tmp/scripts/privileges-export.sql > observed.sql
  for f in privileges.sql observed.sql; do
    grep -E '^(GRANT|ALTER DEFAULT PRIVILEGES .* GRANT )' "$f" | LC_ALL=C sort > "$f.sorted"
  done
  test "$(cat privileges.sql.sorted)" = "$(cat observed.sql.sorted)"
  stage=fingerprints
  sql -c "SET TIME ZONE 'UTC'" -f /tmp/scripts/recovery-fingerprint.sql > observed
  test "$(cat fingerprint.txt)" = "$(cat observed)"
  stage=integrity
  issues=$(sql -f /tmp/scripts/check-all-companies.sql)
  test -z "$issues"
  test "$(sql -c "select count(*) from public.tenants t cross join lateral jsonb_array_elements(private.ledger_reconciliation(t.id)) c where (c->>'ok')::boolean is not true")" = 0
  sql -c "NOTIFY pgrst, 'reload schema'"
) > diagnostics 2>&1
echo 'Supabase schemas, identities, permissions, fingerprints, lifecycle and ledger passed.'
