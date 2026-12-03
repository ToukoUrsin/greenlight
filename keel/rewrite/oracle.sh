#!/bin/bash
# Differential oracle: real ESLint vs keel-lint on >=500 mutated workspaces, byte for byte.
# Usage (on a keel-base sandbox, after build + certify.sh):  bash oracle.sh [count=520] [workers=12] [seed=1]
# SUBSET=k also checks single-file and single-directory invocations on every k-th single-file mutant.
# ESLINTD=/path/eslintd.cjs gives every worker one warm ESLint for the whole corpus (keel-lint's fresh-file path).
# ONLY_CACHED=1 re-checks keel-lint against cached real answers only (seconds per mutant).
# Extra mutants (e.g. converted from workload/mutants by import_workload_mutants.py) can be dropped into $OUT/mutants-extra/*.json.
# Output: $OUT/oracle/results.*.jsonl, $OUT/oracle/summary.json (printed), disagreements in $OUT/oracle/disagree/.
set -euo pipefail
COUNT=${1:-520}; WORKERS=${2:-12}; SEED=${3:-1}
# To split the corpus over several sandboxes: WTOTAL = workers over all sandboxes, WOFF = first worker id here.
WTOTAL=${WTOTAL:-$WORKERS}; WOFF=${WOFF:-0}
REPO=${REPO:-/home/user/excalidraw}; OUT=${OUT:-/home/user/rw}
HERE=$(cd "$(dirname "$0")" && pwd)
BIN=${KEEL_LINT:-$OUT/target/release/keel-lint}
MUT=${MUT:-$OUT/mutants}; ORA=${ORA:-$OUT/oracle}; CERTS=${CERTS:-$OUT/oracle-certs}
mkdir -p "$MUT" "$ORA" "$CERTS" "$OUT/workers"
if [ ! -f "$MUT/_summary.json" ]; then node "$HERE/mutate.mjs" "$REPO" "$MUT" "$COUNT" "$SEED"; fi
if [ -d "$OUT/mutants-extra" ]; then cp -n "$OUT"/mutants-extra/*.json "$MUT"/ 2>/dev/null || true; fi
# pnpm's .bin shims hard-code absolute paths, so every worker must see its private copy AT $REPO:
# each worker runs in its own mount namespace with its hard-link copy bind-mounted over $REPO.
[ -d "$OUT/pristine" ] || cp -al "$REPO" "$OUT/pristine"
for i in $(seq 0 $((WORKERS-1))); do
  [ -d "$OUT/workers/w$i" ] || cp -al "$REPO" "$OUT/workers/w$i"
done
pids=()
for j in $(seq 0 $((WORKERS-1))); do
  i=$((j+WOFF))
  sudo unshare -m bash -c "mount --bind '$OUT/workers/w$j' '$REPO' && exec sudo -u user -H ONLY_CACHED=${ONLY_CACHED:-} SUBSET=${SUBSET:-} ESLINTD=${ESLINTD:-} bash -lc \"python3 '$HERE/oracle_worker.py' '$OUT/pristine' '$REPO' '$MUT' '$ORA' '$BIN' '$OUT/manifest.json' '$CERTS' $i $WTOTAL\"" > "$ORA/worker.$i.log" 2>&1 &
  pids+=($!)
done
for p in "${pids[@]}"; do wait "$p" || true; done
python3 "$HERE/oracle_summary.py" "$ORA" | tee "$ORA/summary.json"
