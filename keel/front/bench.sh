#!/usr/bin/env bash
# front/bench.sh : run ON the keeld sandbox (bench client, keel-front and keeld share its 8 vCPU; localhost HTTP, keep-alive,
# one connection per session). Prints JSON lines; tee'd to results/bench-<time>.jsonl.
#   A  small read-only tools (5-command mix)   front(native)  vs keeld auto (its memo-hit path)  vs keeld cold (real bash -c)
#   B  fleet-memo hit (grep -rn, write-free)    front(memo)    vs keeld auto
#   C  in-flight dedupe, 100 base sessions      front          vs keeld
#   D  plain bash -c on this machine (the baseline's per-call process cost without any transport)
set -u
HERE=$(cd "$(dirname "$0")" && pwd); cd $HERE
FRONT=${FRONT:-http://127.0.0.1:8791}; KEELD=${KEELD:-http://127.0.0.1:8780}; TOK=$HERE/token; B=$HERE/target/release/keel-bench
RUN=$(date +%H%M%S); mkdir -p results; OUT=results/bench-$RUN.jsonl
MIX=("cat -n packages/math/src/point.ts | sed -n 1,60p" "sed -n 100,160p packages/element/src/mutateElement.ts" "ls packages/excalidraw | head -20" "wc -l packages/excalidraw/components/App.tsx; echo ---; tail -5 package.json" "head -40 packages/common/src/utils.ts")
GREP='grep -rn "pointFrom" packages/math/src | head -20'
row(){ python3 -c "import sys,json; d=json.loads(sys.argv[2]); d['case']=sys.argv[1]; print(json.dumps(d))" "$1" "$2" | tee -a $OUT; }
ulimit -n 100000
# warm keeld's memo for the mix and the grep (first call traced async; wait for entries)
for i in 1 2; do $B $KEELD $TOK 1 6 bw$RUN- auto "${MIX[@]}" "$GREP" >/dev/null; sleep 4; done
for N in 1 100 1000; do
  R=20
  row "A small-tools front N=$N"        "$($B $FRONT $TOK $N $R bfa$RUN-$N- auto "${MIX[@]}")"
  row "A small-tools keeld-auto N=$N"   "$($B $KEELD $TOK $N $R bka$RUN-$N- auto "${MIX[@]}")"
  [ $N -le 100 ] && row "A small-tools keeld-cold N=$N"   "$($B $KEELD $TOK $N $R bkc$RUN-$N- cold "${MIX[@]}")"
  row "B memo-hit front N=$N"           "$($B $FRONT $TOK $N $R bfb$RUN-$N- auto "$GREP")"
  row "B memo-hit keeld-auto N=$N"      "$($B $KEELD $TOK $N $R bkb$RUN-$N- auto "$GREP")"
done
# C: 100 pure-base sessions issue the same uncached command at once (the echo makes the command new for this run)
DCMD="npx prettier --check packages/math/src/point.ts packages/math/src/line.ts packages/math/src/curve.ts"
row "C dedupe front 100x same cmd"      "$($B $FRONT $TOK 100 1 bfd$RUN- auto "$DCMD; echo run-$RUN-f")"
row "C dedupe keeld 100x same cmd"      "$($B $KEELD $TOK 100 1 bkd$RUN- auto "$DCMD; echo run-$RUN-k")"
# D: plain bash -c per call on this machine
python3 - "${MIX[@]}" <<'EOF' | tee -a $OUT
import subprocess, sys, time, json
cmds = sys.argv[1:]; lat = []
for i in range(200):
    t = time.time(); subprocess.run(['bash', '-c', cmds[i % len(cmds)]], cwd='/home/user/excalidraw', capture_output=True); lat.append((time.time() - t) * 1000)
lat.sort(); print(json.dumps({'case': 'D plain bash -c (no transport), sequential', 'calls': 200, 'p50_ms': round(lat[100], 3), 'p99_ms': round(lat[197], 3), 'calls_per_s': round(200 / (sum(lat) / 1000))}))
EOF
T=$(cat $TOK)
curl -s -H "Authorization: Bearer $T" $FRONT/stats | python3 -c "import sys,json; d=json.load(sys.stdin); print(json.dumps({'case':'front /stats', **d['front']}))" | tee -a $OUT
FP=$(pgrep -f 'keel-front$' | head -1); KP=$(pgrep -f 'python3 /home/user/memo/keeld.py' | head -1)
echo "{\"case\":\"rss\",\"keel_front_rss_mb\":$(( $(ps -o rss= -p $FP) / 1024 )),\"keeld_rss_mb\":$(( $(ps -o rss= -p $KP) / 1024 )),\"keeld_threads\":$(ps -o nlwp= -p $KP | tr -d ' ')}" | tee -a $OUT
echo "results in $HERE/$OUT"
