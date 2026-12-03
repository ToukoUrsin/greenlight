#!/bin/bash
# keel-vitest oracle: stock Vitest vs keel-vitest per test file, on the base commit (161 files) and on workload/mutants.
# On a keel-base sandbox:  bash rewrite/vt/base_run.sh ~/rwt/base 4 ; bash rewrite/vt/oracle.sh [workers=8]
# Needs: tasks.json (python3 vt/mk_tasks.py <keel checkout> ~/rwt/base/files.txt), workload/normalize.py next to it or in $NORM.
set -euo pipefail
WORKERS=${1:-8}; REPO=${REPO:-/home/user/excalidraw}; OUT=${OUT:-/home/user/rwt}; HERE=$(cd "$(dirname "$0")" && pwd)
TASKS=${TASKS:-$OUT/tasks.json}; NORM=${NORM:-$OUT}; ORA=${ORA:-$OUT/oracle}; KEELVT=${KEELVT:-$HERE/../keel-vitest}
export KEEL_VT_CACHE=${KEEL_VT_CACHE:-$OUT/cache}
mkdir -p "$ORA" "$OUT/workers"
[ -d "$OUT/pristine" ] || cp -al "$REPO" "$OUT/pristine"
for i in $(seq 0 $((WORKERS-1))); do [ -d "$OUT/workers/w$i" ] || cp -al "$REPO" "$OUT/workers/w$i"; done
pids=()
for i in $(seq 0 $((WORKERS-1))); do
  # pnpm's .bin shims hard-code $REPO: each worker sees its private hard-link copy AT $REPO in its own mount namespace
  sudo unshare -m bash -c "mount --bind '$OUT/workers/w$i' '$REPO' && exec sudo -u user -H KEEL_VT_CACHE=$KEEL_VT_CACHE bash -lc \"python3 '$HERE/oracle_worker.py' '$TASKS' '$REPO' '$OUT/pristine' '$ORA' '$KEELVT' '$NORM' '$OUT/base' $i $WORKERS\"" > "$ORA/worker.$i.log" 2>&1 &
  pids+=($!)
done
for p in "${pids[@]}"; do wait "$p" || true; done
python3 "$HERE/oracle_summary.py" "$ORA" | tee "$ORA/summary.json"
