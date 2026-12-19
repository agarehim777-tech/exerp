#!/usr/bin/env bash
set -euo pipefail
# Run only inside the disposable, network-isolated CI container.
test -f /.dockerenv
test "$PGHOST" = /var/run/postgresql
test "$PGDATABASE" = drill
mkdir backup
psql -Xq -v ON_ERROR_STOP=1 -f scripts/drill/seed.sql
psql -XqAt -v ON_ERROR_STOP=1 -f scripts/export-snapshot.psql
test "$(wc -l < backup/fingerprint.txt)" = 15
grep -q '^GRANT SELECT ON TABLE public.orders TO authenticated;$' backup/privileges.sql
(cd backup && sha256sum data.dump application.dump fingerprint.txt privileges.sql restore-layout.sql > SHA256SUMS)
tar -C backup -czf - . | bash scripts/drill/replay.sh
(cd backup && sha256sum data.dump application.dump fingerprint.txt privileges.sql > SHA256SUMS && sha256sum --check SHA256SUMS)
createdb recovered
export PGDATABASE=recovered
psql -Xq -v ON_ERROR_STOP=1 -c 'CREATE SCHEMA auth; CREATE TABLE auth.users(id int PRIMARY KEY); CREATE TABLE auth.identities(user_id int REFERENCES auth.users, provider text, provider_id text);'
pg_restore --data-only --schema=auth --table=users --table=identities --single-transaction --exit-on-error --dbname=recovered backup/data.dump
pg_restore --list backup/application.dump > backup/list
grep -v -E '^[0-9]+; [0-9]+ [0-9]+ SCHEMA - public ' backup/list > backup/toc
pg_restore --use-list=backup/toc --single-transaction --exit-on-error --dbname=recovered backup/application.dump
psql -XqAt -v ON_ERROR_STOP=1 -c "SET TIME ZONE 'UTC'" -f scripts/recovery-fingerprint.sql > restored.txt
diff -u backup/fingerprint.txt restored.txt
# A dump without privileges leaves the app role locked out and a revoked function open to everyone.
test "$(psql -XqAt -c "SELECT has_table_privilege('authenticated','public.orders','SELECT')")" = f
test "$(psql -XqAt -c "SELECT has_function_privilege('anon','private.drill_secret()','EXECUTE')")" = t
psql -Xq -v ON_ERROR_STOP=1 --single-transaction -f backup/privileges.sql
psql -XqAt -v ON_ERROR_STOP=1 -f scripts/privileges-export.sql > restored-privileges.sql
diff -u <(grep -E '^(GRANT|ALTER DEFAULT PRIVILEGES .* GRANT )' backup/privileges.sql | sort) <(grep -E '^(GRANT|ALTER DEFAULT PRIVILEGES .* GRANT )' restored-privileges.sql | sort)
test "$(psql -XqAt -c "SELECT has_table_privilege('authenticated','public.orders','SELECT')")" = t
test "$(psql -XqAt -c "SELECT has_function_privilege('anon','private.drill_secret()','EXECUTE')")" = f
test "$(psql -XqAt -c "SELECT has_column_privilege('anon','public.customers','tenant_id','SELECT')")" = t
test "$(psql -XqAt -c "SELECT has_table_privilege('anon','public.customers','SELECT')")" = f
echo 'API role privileges restored and matched.'
audit() { psql -XqAt -v ON_ERROR_STOP=1 -f scripts/check-all-companies.sql; }
issues=$(audit)
test -z "$issues"
echo '15 restored table fingerprints match. Clean lifecycle.'
psql -Xq -v ON_ERROR_STOP=1 -c 'ANALYZE'
pgbench -n -c 40 -j 4 -t 250 -M prepared -f scripts/drill/report.pgbench | tee result
grep -q '10000/10000' result
# Make only the last tenant inconsistent, well beyond a REST page boundary.
psql -Xq -v ON_ERROR_STOP=1 -c "UPDATE orders SET status='cancelled' WHERE id=10000; DELETE FROM stock_balances WHERE product_id=5000"
issues=$(audit)
echo "$issues"
test "$issues" = $'cash|1|2\ncredit|1|1\nstock|1|1'
