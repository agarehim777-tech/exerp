#!/usr/bin/env bash
# Apply a privileges.sql (one statement per line) in a single round trip.
# psql -f sends every line separately: thousands of trips to a remote database took minutes.
# Wrapping the lines in one DO block sends them as one statement, run in order in one transaction.
set -euo pipefail
file=${1:?usage: privileges-apply.sh privileges.sql}
test -s "$file"
if grep -q '\$priv\$' "$file"; then echo "privileges file contains the quoting tag; refusing" >&2; exit 1; fi
if grep -vqE '^(REVOKE|GRANT|ALTER DEFAULT PRIVILEGES) .*;$' "$file"; then echo "privileges file has an unexpected line; refusing" >&2; exit 1; fi
{
  echo 'DO $do$ BEGIN'
  sed -E 's/^(.*);$/EXECUTE $priv$\1$priv$;/' "$file"
  echo 'END $do$;'
} | psql -Xq -v ON_ERROR_STOP=1
echo "Applied $(wc -l < "$file") privilege statements"
