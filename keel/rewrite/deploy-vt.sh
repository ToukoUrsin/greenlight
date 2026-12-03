#!/bin/bash
# rewrite/deploy-vt.sh <sandbox-id> [dir=/home/user/rwvt]   copy keel-vitest to a sandbox and print how to switch it on
set -e
ID=$1; DIR=${2:-/home/user/rwvt}; HERE=$(cd "$(dirname "$0")" && pwd); BOAT=${BOAT:-/home/ubuntu/.ascii/bin/boat}
cd /tmp
$BOAT --no-update exec "$ID" --timeout 60 -- bash -lc "mkdir -p $DIR/vt"
for f in keel-vitest vt/preload.mjs vt/repro.sh vt/bench_vt.sh vt/bench_summary.py vt/cmp_full.py; do $BOAT --no-update scp "$HERE/$f" "$ID:$DIR/$f"; done
$BOAT --no-update exec "$ID" --timeout 60 -- bash -lc "chmod +x $DIR/keel-vitest $DIR/vt/*.sh"
echo "drop-in binary : $DIR/keel-vitest <vitest args>          (run from the repo root)"
echo "any driver     : NODE_OPTIONS=--import=$DIR/vt/preload.mjs KEEL_VT_CACHE=<cache dir shared by the machines> <command>"
echo "node-API driver: add KEEL_VT_RUNMODE=1 (one-shot runs) ; off: KEEL_VT=0 ; no worker-local loading: KEEL_VT_LOCAL=0"
echo "check          : bash $DIR/vt/repro.sh quick"
