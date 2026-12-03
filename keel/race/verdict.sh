#!/usr/bin/env bash
# race/verdict.sh <side> [sessions] : rerun the calls whose TEST VERDICT differed (keel vs baseline) on an idle side, first 3 calls of
# each session, into race/results/verdict-<side>-<ts>/. Then race/verdict_cmp.py compares the failing-test sets of every run.
set -euo pipefail
SIDE=$1; SESS=${2:-s002,s003,s004,s006}
K=$(cd "$(dirname "$0")/.." && pwd); R=$K/race
TOKEN=$(cat $K/.keel-token); auth=(-H "Authorization: Bearer $TOKEN")
OUT=$R/results/verdict-$SIDE-$(date -u +%H%M%S); mkdir -p $OUT
if [ $SIDE = keel ]; then URL=${KEEL_URL:-$(cat $K/memo/url)}; else URL=http://127.0.0.1:8791
  curl -sf -X POST "${auth[@]}" $URL/admin/reset >/dev/null; python3 $R/baseline/pool.py reset > $OUT/reset.json; fi
N=$(echo $SESS | tr ',' '\n' | wc -l); FILES=$(echo $SESS | sed 's/\([^,]*\)/\1.jsonl/g')
timeout ${DEADLINE_S:-1200} python3 $R/replay/replay.py --url $URL --side $SIDE --n $N --traces $K/workload/traces --trace-files $FILES \
  --out $OUT/calls-$SIDE.jsonl --max-calls ${MAX_CALLS:-3} --run-id $(basename $OUT) --keep-mismatch $OUT/mismatch > $OUT/replay.log 2>&1 || echo partial
echo $OUT
