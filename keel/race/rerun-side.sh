#!/usr/bin/env bash
# race/rerun-side.sh <results-dir> keel|baseline : replay one side again into an existing race (e.g. keeld died mid-run).
# The old file is kept as calls-<side>.<time>.jsonl. Same traces and N as the original run. Then rewrites table.md.
set -euo pipefail
D=$(cd "$1" && pwd); SIDE=$2
K=$(cd "$(dirname "$0")/.." && pwd); R=$K/race
TOKEN=$(cat $K/.keel-token); auth=(-H "Authorization: Bearer $TOKEN")
read N TRACES FILES < <(python3 -c "
import json
rows=[json.loads(l) for l in open('$D/calls-baseline.jsonl')]
r=rows[0]; fs=r.get('trace_files') or sorted(set(x['trace'] for x in rows if x.get('kind')=='session_start'))
print(r['n'], r['traces'], ','.join(fs))")
[ -f $D/calls-$SIDE.jsonl ] && mv $D/calls-$SIDE.jsonl $D/calls-$SIDE.$(date -u +%H%M%S).jsonl
if [ $SIDE = keel ]; then
  URL=${KEEL_URL:-$(cat $K/memo/url)}
  curl -sf -m 10 "${auth[@]}" $URL/stats > $D/keel-stats-before.json
else
  URL=${BASE_URL:-http://127.0.0.1:8791}
  curl -sf -X POST "${auth[@]}" $URL/admin/reset >/dev/null; python3 $R/baseline/pool.py reset > $D/reset.json
  python3 $R/baseline/pool.py cpu > $D/cpu-before.json
fi
ln -sfn $D $R/results/current
timeout ${DEADLINE_S:-7200} python3 $R/replay/replay.py --url $URL --side $SIDE --n $N --traces $TRACES --trace-files $FILES --out $D/calls-$SIDE.jsonl \
   --think-scale ${THINK_SCALE:-0} --run-id $(basename $D) --session-prefix k$(date -u +%H%M%S)- --keep-mismatch $D/mismatch > $D/replay-$SIDE.log 2>&1 || echo "replayer exited $?"
if [ $SIDE = keel ]; then curl -sf -m 60 "${auth[@]}" $URL/stats > $D/keel-stats-after.json || true; else python3 $R/baseline/pool.py cpu > $D/cpu-after.json; fi
[ $SIDE = keel ] && [ -z "${KEEL_MACHINES:-}" ] && python3 $R/fleet.py $URL > $D/keel-machines.txt 2>/dev/null
[ -n "${KEEL_MACHINES:-}" ] && echo "$KEEL_MACHINES" > $D/keel-machines.txt
KM=$(cat $D/keel-machines.txt 2>/dev/null || true)
python3 $R/report.py $D ${KM:+--keel-machines $KM}
