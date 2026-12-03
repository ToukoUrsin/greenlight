#!/usr/bin/env bash
# race/micro.sh [s016,s502,s012] : ~5-min feedback race for the builders. NO new sandboxes: only the keel side runs, against
# KEEL_URL (default memo/url); the baseline side is reused from BASE_RUN (calls recorded on 10 dedicated Boat sandboxes).
# Prints the per-tool x how table, keel-vs-baseline identity classes and the 10 slowest calls; appends the full table to
# race/results/micro-log.md and a one-line summary to stdout (race adds it to status/race.md).
# env: KEEL_URL, BASE_RUN (default race/results/20261203T103304Z), DEADLINE_S (default 420), KEEL_MACHINES (default: real fleet, race/fleet.py),
#      KEEL_MEMO=cold (empties keeld's SHARED memo first: ask memo), MAX_CALLS (per session, default all)
set -euo pipefail
SESS=${1:-s016,s502,s012}
K=$(cd "$(dirname "$0")/.." && pwd); R=$K/race
BASE_RUN=${BASE_RUN:-$R/results/20261203T103304Z}
TOKEN=$(cat $K/.keel-token); auth=(-H "Authorization: Bearer $TOKEN")
KEEL_URL=${KEEL_URL:-$(cat $K/memo/url)}
TS=$(date -u +%Y%m%dT%H%M%SZ); OUT=$R/results/micro-$TS; mkdir -p $OUT/outs $OUT/mismatch
KEEL_MACHINES=${KEEL_MACHINES:-$(python3 $R/fleet.py $KEEL_URL 2>/dev/null || echo large:1)}   # real fleet from /stats + boat list
echo "$KEEL_MACHINES" > $OUT/keel-machines.txt
cp $BASE_RUN/pool.json $OUT/pool.json
TRACES=$(python3 - "$BASE_RUN" "$SESS" "$OUT" <<'EOF'
import json, os, shutil, sys
base, sess, out = sys.argv[1], sys.argv[2].split(","), sys.argv[3]
rows = [json.loads(l) for l in open(base + "/calls-baseline.jsonl") if l.strip()]
with open(out + "/calls-baseline.jsonl", "w") as f:
    for r in rows:
        if r.get("kind") == "run_start":
            r = dict(r, n=len(sess), trace_files=[s + ".jsonl" for s in sess], reused_from=os.path.basename(base))
        elif r.get("session") not in sess:
            continue
        if r.get("kind") == "call":
            for src in (base + "/outs/" + str(r.get("out_sha")), base + "/mismatch/baseline-%s-%d.txt" % (r["session"], r["idx"])):
                if os.path.exists(src):
                    shutil.copy(src, out + ("/outs/" if "/outs/" in src else "/mismatch/") + os.path.basename(src))
        f.write(json.dumps(r) + "\n")
print(rows[0]["traces"])
EOF
)
curl -sf -m 10 "${auth[@]}" $KEEL_URL/stats > $OUT/keel-stats-before.json || { echo "keeld /stats down at $KEEL_URL"; exit 1; }
if [ "${KEEL_MEMO:-keep}" = cold ]; then curl -sf -m 30 -X POST "${auth[@]}" -H 'Content-Type: application/json' -d '{"memo":true}' $KEEL_URL/reset >/dev/null; fi
echo "${KEEL_MEMO:-keep}" > $OUT/keel-memo-mode.txt
curl -sf -m 10 "${auth[@]}" $KEEL_URL/handlers > $OUT/keel-handlers.json 2>/dev/null || true
N=$(echo $SESS | tr ',' '\n' | wc -l)
FILES=$(echo $SESS | sed 's/\([^,]*\)/\1.jsonl/g')
echo "micro: keel side of $SESS vs baseline from $(basename $BASE_RUN) -> $OUT (deadline ${DEADLINE_S:-420} s)"
timeout ${DEADLINE_S:-420} python3 $R/replay/replay.py --url $KEEL_URL --side keel --n $N --traces $TRACES --trace-files $FILES \
   --out $OUT/calls-keel.jsonl --max-calls ${MAX_CALLS:-0} --run-id micro-$TS --session-prefix m$TS- --keep-mismatch $OUT/mismatch > $OUT/replay-keel.log 2>&1 || echo "(deadline reached: partial)"
curl -sf -m 60 "${auth[@]}" $KEEL_URL/stats > $OUT/keel-stats-after.json || true
python3 $R/report.py $OUT --keel-machines $KEEL_MACHINES > /dev/null
python3 $R/micro_summary.py $OUT
