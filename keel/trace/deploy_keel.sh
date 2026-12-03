#!/usr/bin/env bash
# trace/deploy_keel.sh <sandbox-id>... [-- EXTRA_ENV...] : turn on inline keel-trace under an already deployed keeld
# (memo/deploy.sh or memo/deploy_fleet.sh first). Per sandbox: 5 files copied, keeld.py patched in place, hooks loaded, keeld
# restarted with its old KEEL_* environment + KEEL_TRACER=keel. Undo: memo/deploy.sh again, or KEEL_OFF=1 bash keel_on.sh there.
set -euo pipefail
HERE=$(cd "$(dirname "$0")" && pwd); BOAT=/home/ubuntu/.ascii/bin/boat
IDS=(); while [ $# -gt 0 ] && [ "$1" != -- ]; do IDS+=("$1"); shift; done; [ "${1:-}" = -- ] && shift
cd /tmp
for ID in "${IDS[@]}"; do
  for f in keel-trace-bin keeltrace.py keelhash.py memo_patch.py keel_on.sh; do $BOAT --no-update scp $HERE/$f $ID:/home/user/memo/$f > /dev/null; done
  $BOAT --no-update exec $ID --timeout 120 -- bash -lc "bash /home/user/memo/keel_on.sh $*" | tail -3
done
