#!/usr/bin/env bash
# front/fleetbench.sh : run ON the entry sandbox of a 2+ machine fleet after 'front/deploy.sh <entry> fleet <others>'.
# Same small-tools mix through (a) keel-front entry :8790 -> leaf fronts and (b) memo/front.py :8789 -> the same keelds (memo-hit path).
set -u
HERE=$(cd "$(dirname "$0")" && pwd); cd $HERE
TOK=$HERE/token; B=$HERE/target/release/keel-bench; RUN=$(date +%H%M%S); mkdir -p results; OUT=results/fleet-$RUN.jsonl
KF=http://127.0.0.1:8790; PY=http://127.0.0.1:8789
ORIG=$(sudo sed -n "s/^KEEL_BACKENDS='\(.*\)'$/\1/p" /var/keel/front.py.env)
sudo fuser -k -n tcp 8789 2>/dev/null; sleep 0.3
sudo bash -c "KEEL_BACKENDS=$ORIG PORT=8789 nohup python3 /home/user/memo/front.py >> /var/keel/frontpy-8789.log 2>&1 &"; sleep 1
MIX=("cat -n packages/math/src/point.ts | sed -n 1,60p" "sed -n 100,160p packages/element/src/mutateElement.ts" "ls packages/excalidraw | head -20" "wc -l packages/excalidraw/components/App.tsx; echo ---; tail -5 package.json" "head -40 packages/common/src/utils.ts")
row(){ python3 -c "import sys,json; d=json.loads(sys.argv[2]); d['case']=sys.argv[1]; print(json.dumps(d))" "$1" "$2" | tee -a $OUT; }
ulimit -n 100000
for i in 1 2 3; do $B $PY $TOK 16 5 fw$RUN-$i- auto "${MIX[@]}" >/dev/null; sleep 4; done
for N in 1 100 1000; do
  row "F fleet keel-front entry+leaves N=$N" "$($B $KF $TOK $N 20 ffk$RUN-$N- auto "${MIX[@]}")"
  row "F fleet front.py+keeld auto N=$N"     "$($B $PY $TOK $N 20 ffp$RUN-$N- auto "${MIX[@]}")"
done
row "meta" "{\"machines\": $(echo "$ORIG" | tr ',' '\n' | wc -l), \"backends\": \"$ORIG\"}" >/dev/null
sudo fuser -k -n tcp 8789 2>/dev/null
echo "backends: $ORIG ; results in $HERE/$OUT"
