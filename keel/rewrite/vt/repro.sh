#!/bin/bash
# Reproduce every keel-vitest number. Run ON a keel-base sandbox (repo at /home/user/excalidraw) with the keel checkout
# (rewrite/ and workload/) copied to it:   bash rewrite/vt/repro.sh quick|bench|oracle|profile [outdir=~/rwt]
#   quick    one test file: stock, keel-vitest cache fill, keel-vitest cache hit                        ~30 s
#   bench    full suite (stock, empty cache, full cache), per-file sample, --no-isolate experiment      ~15 min on 4 vCPU
#   oracle   stock vs keel-vitest per test: 161 base files x2 + 123 workload mutants x affected files   ~20 min on xlarge
#   profile  per-file stock timing breakdown (161 files) + CPU profile split of one worker
set -euo pipefail
HERE=$(cd "$(dirname "$0")" && pwd); KEEL=$(cd "$HERE/../.." && pwd); OUT=${2:-$HOME/rwt}; REPO=${REPO:-/home/user/excalidraw}
mkdir -p "$OUT"; chmod +x "$HERE/../keel-vitest"
case "${1:-quick}" in
quick)
  cd "$REPO"; export CI=true KEEL_VT_CACHE=$OUT/cache-quick KEEL_VT_STATS=$OUT/quick-stats.jsonl; F=${F:-packages/excalidraw/tests/selection.test.tsx}
  for pass in stock keel-fill keel-hit keel-hit-no-worker-local; do
    s=$(date +%s%N)
    case $pass in stock) node_modules/.bin/vitest run "$F" > "$OUT/quick-$pass.out" 2>&1 || true;;
      keel-hit-no-worker-local) KEEL_VT_LOCAL=0 "$HERE/../keel-vitest" run "$F" > "$OUT/quick-$pass.out" 2>&1 || true;;
      *) "$HERE/../keel-vitest" run "$F" > "$OUT/quick-$pass.out" 2>&1 || true;; esac
    e=$(date +%s%N); echo "$pass wall_ms=$(( (e-s)/1000000 )) $(sed 's/\x1b\[[0-9;]*m//g' "$OUT/quick-$pass.out" | grep -a 'Tests \|Duration' | tr -s ' ' | tr '\n' ' ')"
  done;;
bench)
  bash "$HERE/bench_vt.sh" "$OUT/bench" "${EVERY:-8}"; python3 "$HERE/bench_summary.py" "$OUT/bench"
  python3 "$HERE/cmp_full.py" "$OUT/bench/full-stock.json" "$OUT/bench/full-keel2.json" 20
  python3 "$HERE/cmp_full.py" "$OUT/bench/full-stock.json" "$OUT/bench/full-noisolate.json" 0;;
oracle)
  bash "$HERE/base_run.sh" "$OUT/base" "${JOBS:-4}"
  python3 "$HERE/mk_tasks.py" "$KEEL" "$OUT/base/files.txt" > "$OUT/tasks.json"; cp "$KEEL/workload/normalize.py" "$OUT/"
  OUT=$OUT bash "$HERE/oracle.sh" "${WORKERS:-8}";;
profile)
  bash "$HERE/base_run.sh" "$OUT/base" "${JOBS:-4}"; python3 "$HERE/agg_base.py" "$OUT/base"
  cd "$REPO"; P=$OUT/prof; mkdir -p "$P"
  CI=true node_modules/.bin/vitest run excalidraw-app/tests/LanguageList.test.tsx --poolOptions.forks.execArgv=--cpu-prof --poolOptions.forks.execArgv=--cpu-prof-dir="$P" > /dev/null 2>&1 || true
  for c in "$P"/*.cpuprofile; do node "$HERE/prof_split.cjs" "$c" "$REPO"; done;;
*) echo "usage: $0 quick|bench|oracle|profile [outdir]"; exit 2;;
esac
