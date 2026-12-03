#!/usr/bin/env bash
# spec/deploy3.sh <sandbox-id> [test-workers=2] [forks=3]: the wave-3 stack on ONE keel-base sandbox (large):
#   keeld :8780 (memo/keeld.py frozen as spec/keeld_base3.py + spec/keeld_patch.py), memo/warm-local.sh 2 (warm tsc :7081/:7082),
#   warm/testd-local.sh (coverage-selected tests on warm Vitest workers, 127.0.0.1:7091; spec/stack3.sh adds POST /reset that clears
#   testd's memo: needed between A/B arms on one host), handlers registered in keeld, keel-spec :8781 with the cost-aware policy
#   (SPEC_EV_R=4) and the load gate. Prints the proxy URL.
set -euo pipefail
ID=$1; NW=${2:-2}; NF=${3:-3}; BOAT=${BOAT:-/home/ubuntu/.ascii/bin/boat}; HERE=$(cd "$(dirname "$0")" && pwd); KEEL=$(dirname "$HERE")
export KEELD_BASE=$HERE/keeld_base3.py SPEC_EV_R=${SPEC_EV_R:-4} SPEC_DUR_MS=${SPEC_DUR_MS:-test-whole=6000,test-files=4000,typecheck=300} SPEC_NEED=${SPEC_NEED:-test-whole=3,test-files=3}
OUT=$(bash $HERE/deploy.sh $ID); URL=$(echo "$OUT" | tail -1)
cd /tmp; b(){ $BOAT --no-update "$@"; }
b scp $KEEL/warm/testd-pack.tgz $ID:/home/user/testd-pack.tgz >/dev/null
b scp $HERE/stack3.sh $ID:/home/user/spec/stack3.sh >/dev/null
b exec $ID --timeout 900 -- bash -lc "bash /home/user/spec/stack3.sh $NW $NF" | tail -c 1800
echo "$URL"
