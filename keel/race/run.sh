#!/usr/bin/env bash
# race/run.sh <N> : replay N sessions on both sides at once, then write race/results/<ts>/{calls.jsonl,table.md}
#   baseline: race/baseline/server.py on :8791 over the pre-forked pool (race/baseline/pool.py create N first)
#   keel:     $KEEL_URL (keeld Exec API, see status/memo.md); skipped if unset or down
# env: RACE_SYNTHETIC=1 (use race/synthetic/traces when workload/traces is empty), THINK_SCALE (default 0),
#      DEADLINE_S (stop both replayers after this many seconds; partial results are still reported),
#      KEEL_MEMO=cold (empty keeld's memo before the run; default keep),
#      KEEL_MACHINES (e.g. xlarge:1, what keeld runs on, for the cost model), MAX_CALLS (per session, 0=all), SIDES (default "baseline keel")
set -euo pipefail
N=${1:?usage: run.sh N}
K=$(cd "$(dirname "$0")/.." && pwd); R=$K/race
TOKEN=$(cat $K/.keel-token)
TS=$(date -u +%Y%m%dT%H%M%SZ); OUT=$R/results/$TS; mkdir -p $OUT
BASE_URL=${BASE_URL:-http://127.0.0.1:8791}
SIDES=${SIDES:-baseline keel}
KEEL_URL=${KEEL_URL:-$(cat $K/memo/url 2>/dev/null || true)}
TRACES=${TRACES:-$K/workload/traces}
if ! ls $TRACES/*.jsonl >/dev/null 2>&1; then
  [ "${RACE_SYNTHETIC:-0}" = 1 ] || { echo "no real traces in $TRACES (set RACE_SYNTHETIC=1 to use race/synthetic)"; exit 1; }
  TRACES=$R/synthetic/traces
fi
echo "traces: $TRACES ($(ls $TRACES/*.jsonl | wc -l) files), N=$N -> $OUT"
ln -sfn $OUT $R/results/current
KEEL_MACHINES=${KEEL_MACHINES:-$(python3 $R/fleet.py $KEEL_URL 2>/dev/null || echo large:1)}
echo "$KEEL_MACHINES" > $OUT/keel-machines.txt
cp $R/state/pool.json $OUT/pool.json
auth=(-H "Authorization: Bearer $TOKEN")
pids=()
if [[ " $SIDES " == *" baseline "* ]]; then
  if ! curl -sf -m 3 "${auth[@]}" $BASE_URL/stats >/dev/null; then
    (cd $K && nohup python3 race/baseline/server.py --port 8791 > $R/state/server.log 2>&1 &); sleep 1
  fi
  curl -sf -X POST "${auth[@]}" $BASE_URL/admin/reset >/dev/null
  echo "resetting baseline checkouts"; python3 $R/baseline/pool.py reset > $OUT/reset.json
  python3 $R/baseline/pool.py cpu > $OUT/cpu-before.json
  timeout ${DEADLINE_S:-7200} python3 $R/replay/replay.py --url $BASE_URL --side baseline --n $N --traces $TRACES --out $OUT/calls-baseline.jsonl \
     --think-scale ${THINK_SCALE:-0} --max-calls ${MAX_CALLS:-0} --run-id $TS --keep-mismatch $OUT/mismatch > $OUT/replay-baseline.log 2>&1 &
  pids+=($!)
fi
keel_up() { for i in 1 2 3 4 5 6; do curl -sf -m 10 "${auth[@]}" $KEEL_URL/stats > /dev/null && return 0; sleep 10; done; return 1; }
if [[ " $SIDES " == *" keel "* && -n "$KEEL_URL" ]] && keel_up; then
  # KEEL_MEMO=cold empties keeld's fleet memo first (fair race); default keeps it and the table says how many entries it had
  MM=${KEEL_MEMO:-keep}
  if [ $MM = cold ]; then curl -sf -m 60 -X POST "${auth[@]}" -H 'Content-Type: application/json' -d '{"memo":true}' $KEEL_URL/reset > $OUT/keel-reset.json || { echo "memo reset FAILED: memo kept"; MM=keep; }; fi
  curl -sf -m 10 "${auth[@]}" $KEEL_URL/stats > $OUT/keel-stats-before.json || true
  echo "$MM" > $OUT/keel-memo-mode.txt
  timeout ${DEADLINE_S:-7200} python3 $R/replay/replay.py --url $KEEL_URL --side keel --n $N --traces $TRACES --out $OUT/calls-keel.jsonl \
     --think-scale ${THINK_SCALE:-0} --max-calls ${MAX_CALLS:-0} --run-id $TS --session-prefix r$TS- --keep-mismatch $OUT/mismatch > $OUT/replay-keel.log 2>&1 &
  pids+=($!)
else
  echo "keel side skipped (KEEL_URL unset or /stats down)"
fi
for p in "${pids[@]}"; do wait $p || echo "replayer $p exited $?"; done
if [[ " $SIDES " == *" baseline "* ]]; then python3 $R/baseline/pool.py cpu > $OUT/cpu-after.json || true; fi
if [ -n "$KEEL_URL" ]; then curl -sf -m 60 "${auth[@]}" $KEEL_URL/stats > $OUT/keel-stats-after.json || true; fi
python3 $R/report.py $OUT ${KEEL_MACHINES:+--keel-machines $KEEL_MACHINES}
echo "results: $OUT/table.md"
