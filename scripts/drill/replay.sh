#!/usr/bin/env bash
# Only accepts a local archive via stdin. Never pass database URLs or cloud credentials.
set -euo pipefail
test -f /.dockerenv
test "$PGHOST" = /var/run/postgresql
test "$PGDATABASE" = drill
umask 077
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
tar -xzf - -C "$work"
exec 3>&2
(
  trap 'echo "Archive replay failed at line $LINENO; private details withheld." >&3' ERR
  cd "$work"
  sha256sum --check --status SHA256SUMS
  test "$(wc -l < fingerprint.txt)" = 15
  createdb archive_replay
  export PGDATABASE=archive_replay
  psql -Xq -v ON_ERROR_STOP=1 -f restore-layout.sql
  pg_restore --schema=auth --table=users --table=identities --data-only --single-transaction --exit-on-error -d archive_replay data.dump
  args=()
  for table in tenants tenant_members customers products orders credit_contracts credit_payments cash_transactions stock_balances stock_reservations sales_invoices deliveries order_accounting_events; do
    args+=(--table="$table")
  done
  pg_restore --schema=public "${args[@]}" --data-only --single-transaction --exit-on-error -d archive_replay application.dump
  psql -XqAt -v ON_ERROR_STOP=1 -c "SET TIME ZONE 'UTC'" -f /tmp/scripts/recovery-fingerprint.sql > observed
  cmp -s fingerprint.txt observed
  issues=$(psql -XqAt -v ON_ERROR_STOP=1 -f /tmp/scripts/check-all-companies.sql)
  test -z "$issues"
) > "$work/diagnostics" 2>&1
echo 'Replayed 15 archive tables: fingerprints and lifecycle checks passed.'
