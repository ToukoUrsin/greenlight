#!/usr/bin/env bash
# spec/run_ab3.sh ROUND TRACES(comma) ID URL ORDER(sn|ns): both arms on the SAME machine, one after the other.
#   s = keel-spec with speculation (replayer sends /write), n = the same proxy's /nospec/ pass-through.
# Before each arm: keeld memo + sessions reset and testd's memo cleared (else the second arm is served from the first arm's results).
# Writes spec/results/ROUND/ in the layout spec/report.py reads. Alternate ORDER between rounds.
set -euo pipefail
ROUND=$1; TR=$2; ID=$3; URL=$4; ORDER=${5:-sn}
HERE=$(cd "$(dirname "$0")" && pwd); KEEL=$(dirname "$HERE"); OUT=$HERE/results/$ROUND; mkdir -p $OUT
BOAT=${BOAT:-/home/ubuntu/.ascii/bin/boat}; TOKEN=$(cat $KEEL/.keel-token)
FILES=$(echo $TR | tr ',' '\n' | sed 's/$/.jsonl/' | paste -sd,); N=$(echo $TR | tr ',' '\n' | wc -l)
bx(){ (cd /tmp && $BOAT --no-update exec $ID --timeout 60 -- bash -lc "$1" | python3 -c 'import sys,json; print(json.loads(sys.stdin.read().strip().splitlines()[-1])["stdout"].strip())'); }
api(){ curl -s -m 60 -H "Authorization: Bearer $TOKEN" "$@"; }
RESET='T=$(sudo cat /var/keel/token); curl -s -m 20 -X POST -H "Authorization: Bearer $T" localhost:7091/reset >/dev/null; bash /home/user/spec/cpu.sh'
drain(){ for i in $(seq 1 60); do r=$(api $URL/spec/stats | python3 -c 'import sys,json; print(json.load(sys.stdin).get("running_now",0))'); [ "$r" = 0 ] && break; sleep 2; done; }
CPU_spec=0; CPU_nospec=0; WALL_spec=0; WALL_nospec=0
for arm in $(echo $ORDER | grep -o .); do
  api -X POST -H 'Content-Type: application/json' -d '{"memo":true}' $URL/reset >/dev/null
  api -X POST -H 'Content-Type: application/json' -d '{"sessions":true}' $URL/reset >/dev/null
  C0=$(bx "$RESET"); T0=$(date +%s)
  if [ $arm = s ]; then
    api $URL/spec/stats > $OUT/spec-stats-before.json
    python3 $HERE/replay_w.py --url $URL --side spec --notify-writes --think-scale 1 --n $N --trace-files $FILES --traces $KEEL/workload/traces \
      --session-prefix ${ROUND}s --run-id $ROUND --out $OUT/calls-spec.jsonl > $OUT/replay-spec.log 2>&1 || true
    T1=$(date +%s); drain; api $URL/spec/stats > $OUT/spec-stats.json; api $URL/spec/log > $OUT/spec-log.jsonl; api $URL/stats > $OUT/keeld-stats-spec.json
    sleep 3; C1=$(bx 'bash /home/user/spec/cpu.sh'); CPU_spec=$(python3 -c "print($C1-$C0)"); WALL_spec=$((T1-T0))
  else
    python3 $HERE/replay_w.py --url $URL/nospec --side nospec --think-scale 1 --n $N --trace-files $FILES --traces $KEEL/workload/traces \
      --session-prefix ${ROUND}n --run-id $ROUND --out $OUT/calls-nospec.jsonl > $OUT/replay-nospec.log 2>&1 || true
    T1=$(date +%s); api $URL/stats > $OUT/keeld-stats-nospec.json
    sleep 3; C1=$(bx 'bash /home/user/spec/cpu.sh'); CPU_nospec=$(python3 -c "print($C1-$C0)"); WALL_nospec=$((T1-T0))
  fi
done
python3 - <<EOF
import json
json.dump(dict(round="$ROUND", traces="$TR".split(','), on_id="$ID", off_id="$ID", order="$ORDER", cpu_s_spec=$CPU_spec, cpu_s_nospec=$CPU_nospec,
               wall_spec_s=$WALL_spec, wall_nospec_s=$WALL_nospec), open("$OUT/meta.json", "w"), indent=1)
print(open("$OUT/meta.json").read())
EOF
