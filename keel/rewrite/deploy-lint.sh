#!/bin/bash
# rewrite/deploy-lint.sh <sandbox-id> [port=7090] [slots=2]: copy the lint handler to a keel-base sandbox and start it there.
set -euo pipefail
ID=$1; PORT=${2:-7090}; SLOTS=${3:-2}; BOAT=${BOAT:-/home/ubuntu/.ascii/bin/boat}; HERE=$(cd "$(dirname "$0")" && pwd)
cd /tmp
b(){ $BOAT --no-update "$@"; }
b exec $ID --timeout 60 -- bash -lc 'mkdir -p /home/user/rwdist/bin /home/user/rwdist/results' >/dev/null
for f in bin/keel-lint results/manifest.base.json server.py eslintd.cjs lint-local.sh; do b scp $HERE/$f $ID:/home/user/rwdist/$f >/dev/null; done
b scp $HERE/../.keel-token $ID:/home/user/rwdist/.keel-token >/dev/null
b exec $ID --timeout 180 -- bash -lc "bash /home/user/rwdist/lint-local.sh $PORT $SLOTS; unlink /home/user/rwdist/.keel-token"
