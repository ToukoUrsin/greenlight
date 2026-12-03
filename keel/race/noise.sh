#!/usr/bin/env bash
# race/noise.sh <src-run> : noise floor + verdict check. Takes every trace that had a TEST VERDICT or unexplained difference in
# <src-run> (keel vs baseline), replays it again up to that call on IDLE machines, both sides at once, in batches of 10
# (baseline: one idle pool sandbox per session, race-b00..b09; keel: KEEL_URL, own session prefix). Then:
#   cold-vs-cold = this baseline rerun vs <src-run>'s baseline (same calls) per identity class  -> noise floor
#   keel-idle vs cold-idle = this run's two sides  -> are <src-run>'s verdict diffs load?
# env: KEEL_URL (default memo/url), BATCH (default 10). Writes race/results/noise-<ts>/{bN/, summary.md}
set -uo pipefail
SRC=$(cd "$1" && pwd)
K=$(cd "$(dirname "$0")/.." && pwd); R=$K/race
TOKEN=$(cat $K/.keel-token); auth=(-H "Authorization: Bearer $TOKEN")
KEEL_URL=${KEEL_URL:-$(cat $K/memo/url)}; BASE_URL=${BASE_URL:-http://127.0.0.1:8791}
TS=$(date -u +%Y%m%dT%H%M%SZ); OUT=$R/results/noise-$TS; mkdir -p $OUT
python3 $R/noise_plan.py $SRC ${BATCH:-10} > $OUT/plan.txt || exit 1
echo "noise: $(wc -l < $OUT/plan.txt) batches from $(basename $SRC) -> $OUT"
TR=$(python3 -c "import json;print(json.loads(open('$SRC/calls-baseline.jsonl').readline())['traces'])")
b=0
while read MC FILES; do
  b=$((b+1)); D=$OUT/b$b; mkdir -p $D
  echo "$(date -u +%T) batch $b: max-calls $MC $FILES"
  curl -sf -X POST "${auth[@]}" $BASE_URL/admin/reset >/dev/null
  python3 $R/baseline/pool.py reset > $D/reset.json
  N=$(echo $FILES | tr ',' '\n' | wc -l)
  for SIDE in baseline keel; do
    U=$BASE_URL; [ $SIDE = keel ] && U=$KEEL_URL
    timeout 3000 python3 $R/replay/replay.py --url $U --side $SIDE --n $N --traces $TR --trace-files $FILES --max-calls $MC \
      --session-prefix nf$TS-b$b- --out $D/calls-$SIDE.jsonl --run-id noise-$TS-b$b --keep-mismatch $D/mismatch > $D/replay-$SIDE.log 2>&1 &
  done
  wait
done < $OUT/plan.txt
python3 $R/noise_report.py $SRC $OUT > $OUT/summary.md
echo "$(date -u +%T) done: $OUT/summary.md"
