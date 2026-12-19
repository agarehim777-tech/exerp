#!/usr/bin/env bash
set -euo pipefail
# docker cp targets /tmp/scripts. Mount only data and extracted archive contents
# as tmpfs; a mount at /tmp would hide the copied scripts from docker exec.
docker run -d --network none --log-driver none \
  --tmpfs /var/lib/postgresql/data:rw,size=2g \
  --tmpfs /scratch:rw,mode=1777,size=1g \
  -e TMPDIR=/scratch -e POSTGRES_DB=drill -e POSTGRES_HOST_AUTH_METHOD=trust postgres:17
