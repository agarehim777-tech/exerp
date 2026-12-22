#!/usr/bin/env bash
# Disposable GitHub-hosted runner only. Never link to a hosted project.
set -euo pipefail
test "${GITHUB_ACTIONS:-}" = true
test "${RUNNER_ENVIRONMENT:-}" = github-hosted
umask 077
root=$PWD
work=$(mktemp -d)
mode=$1
unset PGHOST PGUSER PGPORT PGDATABASE PGPASSWORD PGSSLMODE SUPABASE_DB_PASSWORD SUPABASE_ACCESS_TOKEN
unset AWS_ACCESS_KEY_ID AWS_SECRET_ACCESS_KEY BACKUP_DECRYPTION_KEY
cleanup() {
  if [ -f "$work/supabase/config.toml" ]; then
    (cd "$work" && supabase stop --no-backup) >/dev/null 2>&1 || true
  fi
  rm -rf "$work"
}
trap cleanup EXIT
if [ "$mode" = capture ]; then
  # Snapshot the CI seed, not users in any hosted environment.
  src=supabase_db_tcqdhwtnjrwpfdxoijmv
  docker cp scripts "$src:/tmp/scripts"
  docker exec -u postgres -w /tmp -e PGHOST=127.0.0.1 -e PGPASSWORD=postgres -e PGUSER=postgres -e PGDATABASE=postgres "$src" bash -ec '
    mkdir backup
    psql -XqAt -v ON_ERROR_STOP=1 -f scripts/export-snapshot.psql
    cd backup
    echo "[]" > storage.json
    sha256sum data.dump application.dump privileges.sql fingerprint.txt storage.json > SHA256SUMS
    tar -czf /tmp/seed.tgz .
  '
  docker cp "$src:/tmp/seed.tgz" "$RUNNER_TEMP/seed.tgz"
  exit 0
elif [ "$mode" = fixture ]; then
  mv "$RUNNER_TEMP/seed.tgz" "$work/input.tgz"
  supabase stop --no-backup
elif [ "$mode" = archive ]; then
  test "$GITHUB_REF" = refs/heads/main
  cp backup.tgz "$work/input.tgz"
else
  exit 1
fi
cd "$work"
mkdir backup
tar -xzf input.tgz -C backup
(cd backup && sha256sum --check --status SHA256SUMS)
mkdir supabase
echo 'project_id = "exerp_recovery_check"' > supabase/config.toml
supabase start -x studio,imgproxy,vector,logflare,postgres-meta,supavisor,edge-runtime,inbucket > startup.log 2>&1 || {
  echo 'Local Supabase startup failed (before archive extraction)'; exit 1;
}
supabase status -o json > local.json 2>/dev/null
db=supabase_db_exerp_recovery_check
docker cp "$root/scripts" "$db:/tmp/scripts"
docker exec -i -u postgres "$db" bash /tmp/scripts/drill/restore-supabase.sh "$mode" < input.tgz
docker exec -u postgres -e PGPASSWORD=postgres "$db" psql -h 127.0.0.1 -U postgres -d postgres -XqAt -v ON_ERROR_STOP=1 -c "
  SELECT json_agg(q) FROM (
    SELECT u.id,u.email,json_agg(m.tenant_id::text||':'||m.role::text) AS roles
    FROM auth.users u JOIN public.tenant_members m ON m.user_id=u.id
    WHERE u.email_confirmed_at IS NOT NULL AND (u.banned_until IS NULL OR u.banned_until<now())
      AND EXISTS (SELECT FROM auth.identities i WHERE i.user_id=u.id AND i.provider='email')
    GROUP BY u.id,u.email ORDER BY u.id LIMIT 2
  ) q" > members.json
node "$root/scripts/drill/verify-login.mjs" "$mode"
