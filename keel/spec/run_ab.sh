#!/usr/bin/env bash
# spec/run_ab.sh ROUND TRACES(comma list of session names) ON_ID ON_URL OFF_ID OFF_URL
# Replays the same recorded sessions with recorded think time (think-scale 1) against two identical machines at once:
#   ON : keel-spec proxy, speculation on, replayer sends /write at the trace's write times
#   OFF: the same proxy, pass-through path /nospec/ (no speculation, nothing predicted or served)
# Records: per-call rows (spec/results/ROUND/calls-{spec,nospec}.jsonl), machine CPU-s of both sides (/proc/stat before/after),
# proxy stats + log. Run it twice with the machines swapped (host effect), then: python3 spec/report.py ROUND1 ROUND2 ...
set -euo pipefail
ROUND=$1; TR=$2; ON_ID=$3; ON_URL=$4; OFF_ID=$5; OFF_URL=$6
HERE=$(cd "$(dirname "$0")" && pwd); KEEL=$(dirname "$HERE"); OUT=$HERE/results/$ROUND; mkdir -p $OUT
BOAT=${BOAT:-/home/ubuntu/.ascii/bin/boat}; TOKEN=$(cat $KEEL/.keel-token)
FILES=$(echo $TR | tr ',' '\n' | sed 's/$/.jsonl/' | paste -sd,); N=$(echo $TR | tr ',' '\n' | wc -l)
cpu(){ (cd /tmp && $BOAT --no-update exec $1 --timeout 30 -- bash -lc 'bash /home/user/spec/cpu.sh' | python3 -c 'import sys,json; print(json.loads(sys.stdin.read().strip().splitlines()[-1])["stdout"].strip())'); }
api(){ curl -s -m 60 -H "Authorization: Bearer $TOKEN" "$@"; }
for u in $ON_URL $OFF_URL; do api -X POST -H 'Content-Type: application/json' -d '{"memo":true}' $u/reset >/dev/null; done
api $ON_URL/spec/stats > $OUT/spec-stats-before.json
CON0=$(cpu $ON_ID); COFF0=$(cpu $OFF_ID); T0=$(date +%s)
python3 $HERE/replay_w.py --url $ON_URL --side spec --notify-writes --think-scale 1 --n $N --trace-files $FILES --traces $KEEL/workload/traces \
  --session-prefix ${ROUND}s --run-id $ROUND --out $OUT/calls-spec.jsonl > $OUT/replay-spec.log 2>&1 &
P1=$!
python3 $HERE/replay_w.py --url $OFF_URL/nospec --side nospec --think-scale 1 --n $N --trace-files $FILES --traces $KEEL/workload/traces \
  --session-prefix ${ROUND}n --run-id $ROUND --out $OUT/calls-nospec.jsonl > $OUT/replay-nospec.log 2>&1 &
P2=$!
wait $P1; T1=$(date +%s); wait $P2; T2=$(date +%s)
sleep 25    # let cancelled speculation and keeld's background tracing drain on both sides before reading CPU
CON1=$(cpu $ON_ID); COFF1=$(cpu $OFF_ID); T3=$(date +%s)
api $ON_URL/spec/stats > $OUT/spec-stats.json
api $ON_URL/spec/log > $OUT/spec-log.jsonl
api $ON_URL/stats > $OUT/keeld-stats-spec.json; api $OFF_URL/stats > $OUT/keeld-stats-nospec.json
python3 - <<EOF
import json
json.dump(dict(round="$ROUND", traces="$TR".split(','), on_id="$ON_ID", off_id="$OFF_ID", cpu_s_spec=$CON1-$CON0, cpu_s_nospec=$COFF1-$COFF0,
               window_s=$T3-$T0, wall_spec_s=$T1-$T0, wall_nospec_s=$T2-$T0), open("$OUT/meta.json", "w"), indent=1)
print(open("$OUT/meta.json").read())
EOF
