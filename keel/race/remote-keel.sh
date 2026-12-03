#!/usr/bin/env bash
# race/remote-keel.sh <results-dir> [keel-url] : like 'rerun-side.sh <dir> keel', but the keel replayer runs INSIDE the race-demo
# Boat sandbox and talks to keel's front over direct IPv6 (no on.boat.dev proxy: that one cuts requests at 900 s = HTTP 524).
# keel's tool-wait is the server's own ms either way; transport (client wall - server ms) is reported and excluded on both sides.
# calls-keel.jsonl is copied back every 20 s (dashboard follows it live), outputs + mismatches at the end, then report.py.
# env: RK_SANDBOX (default bx_a62adjb4 = race-demo), KEEL_MACHINES (default: real fleet via race/fleet.py), KEEL_MEMO=cold
set -uo pipefail
D=$(cd "$1" && pwd)
K=$(cd "$(dirname "$0")/.." && pwd); R=$K/race
BOAT="/home/ubuntu/.ascii/bin/boat --no-update"; SB=${RK_SANDBOX:-bx_a62adjb4}
TOKEN=$(cat $K/.keel-token); auth=(-H "Authorization: Bearer $TOKEN")
PUB=${KEEL_PUB:-$(cat $K/memo/url)}   # KEEL_PUB: a front other than memo/url (FINAL2)
URL=${2:-}
if [ -z "$URL" ]; then   # front = the sandbox behind memo/url's subdomain; its IPv6 from boat list
  SUB=$(echo $PUB | sed -E 's#https://(box-node-[0-9a-f]+)-([0-9]+).*#\1 \2#')
  URL=$(cd /tmp && $BOAT list --json | python3 -c "
import json,sys; sub,port=sys.argv[1].split()
for s in json.load(sys.stdin)['sandboxes']:
    if s.get('subdomain')==sub: print('http://[%s]:%s' % (s['ip'], port))" "$SUB")
fi
[ -n "$URL" ] || { echo "no front URL"; exit 1; }
read N TRACES FILES < <(python3 -c "
import json
rows=[json.loads(l) for l in open('$D/calls-baseline.jsonl')]
r=rows[0]; fs=r.get('trace_files') or sorted(set(x['trace'] for x in rows if x.get('kind')=='session_start'))
print(r['n'], r['traces'], ','.join(fs))")
TS=$(date -u +%H%M%S); RD=/home/user/rk-$TS
[ -f $D/calls-keel.jsonl ] && mv $D/calls-keel.jsonl $D/calls-keel.$TS.jsonl
${KEEL_MACHINES:+true} false || KEEL_MACHINES=$(python3 $R/fleet.py $PUB 2>/dev/null || echo large:1)
echo "$KEEL_MACHINES" > $D/keel-machines.txt
if [ "${KEEL_MEMO:-keep}" = cold ]; then curl -sf -m 120 -X POST "${auth[@]}" -H 'Content-Type: application/json' -d '{"memo":true,"sessions":true}' $PUB/reset > $D/keel-reset.json || echo "memo reset FAILED"; fi
echo "${KEEL_MEMO:-keep}" > $D/keel-memo-mode.txt
curl -sf -m 30 "${auth[@]}" $PUB/stats > $D/keel-stats-before.json || true
echo "$URL (from $SB)" > $D/keel-route.txt
ST=$(mktemp -d); mkdir -p $ST/race/replay $ST/workload
cp $K/.keel-token $ST/; cp $R/replay/replay.py $ST/race/replay/; cp $K/workload/normalize.py $ST/workload/
cp -r $TRACES $ST/workload/traces; cp -r $K/workload/blobs $K/workload/mutants $ST/workload/
tar -C $ST -czf /tmp/rk-$TS.tgz . && rm -rf $ST
(cd /tmp && $BOAT scp /tmp/rk-$TS.tgz $SB:/home/user/rk-$TS.tgz >/dev/null && $BOAT exec $SB --timeout 120 -- bash -c "mkdir -p $RD/out && tar -C $RD -xzf $RD.tgz && chmod 600 $RD/.keel-token && rm $RD.tgz") || { echo "staging failed"; exit 1; }
ln -sfn $D $R/results/current
PID=$(cd /tmp && $BOAT exec $SB --detach -- bash -c "cd $RD && exec python3 race/replay/replay.py --url $URL --side keel --n $N --traces $RD/workload/traces --trace-files $FILES --out $RD/out/calls-keel.jsonl --think-scale ${THINK_SCALE:-0} --max-calls ${MAX_CALLS:-0} --run-id $(basename $D) --session-prefix k$TS- --keep-mismatch $RD/out/mismatch --timeout ${RK_TIMEOUT:-3600} > $RD/out/replay.log 2>&1" | grep -oE '[0-9]+' | tail -1)
echo "$(date -u +%T) replayer pid $PID on $SB -> $URL"; echo "$SB $PID $RD" > $D/keel-remote.txt
END=$(( $(date +%s) + ${DEADLINE_S:-5400} ))
while :; do
  sleep 20
  (cd /tmp && $BOAT scp $SB:$RD/out/calls-keel.jsonl $D/calls-keel.jsonl.part >/dev/null 2>&1) && mv $D/calls-keel.jsonl.part $D/calls-keel.jsonl
  if grep -q '"run_end"' $D/calls-keel.jsonl 2>/dev/null; then break; fi
  if [ $(date +%s) -gt $END ]; then echo "deadline: killing replayer"; (cd /tmp && $BOAT exec $SB --kill $PID >/dev/null 2>&1); break; fi
done
(cd /tmp && $BOAT exec $SB --timeout 300 -- bash -c "tar -C $RD/out -czf $RD/out.tgz ." >/dev/null && $BOAT scp $SB:$RD/out.tgz /tmp/rk-out-$TS.tgz >/dev/null)
mkdir -p /tmp/rk-out-$TS && tar -C /tmp/rk-out-$TS -xzf /tmp/rk-out-$TS.tgz && mkdir -p $D/outs $D/mismatch && cp -n /tmp/rk-out-$TS/outs/* $D/outs/ 2>/dev/null; cp /tmp/rk-out-$TS/mismatch/* $D/mismatch/ 2>/dev/null; cp /tmp/rk-out-$TS/calls-keel.jsonl $D/calls-keel.jsonl; cp /tmp/rk-out-$TS/replay.log $D/replay-keel.log
python3 - $D/calls-keel.jsonl "$TRACES" <<'EOF'
import json, sys   # run_start.traces: remote path -> local path
p, tr = sys.argv[1], sys.argv[2]
rows = [json.loads(l) for l in open(p) if l.strip()]
with open(p, "w") as f:
    for r in rows:
        if r.get("kind") == "run_start": r["traces"] = tr
        f.write(json.dumps(r) + "\n")
EOF
curl -sf -m 60 "${auth[@]}" $PUB/stats > $D/keel-stats-after.json || true
python3 $R/report.py $D --keel-machines $(cat $D/keel-machines.txt)
echo "$(date -u +%T) done: $D/table.md"
