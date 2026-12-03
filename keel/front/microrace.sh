#!/usr/bin/env bash
# front/microrace.sh <entry-id> <other-id>... : the 2-minute decision for memo. On MY fleet (memo/deploy_fleet.sh: keeld + warm tsc
# handlers + peers + front.py), run race/micro.sh twice from a cold memo and fresh sessions:
#   A = memo/front.py in front (as on the race fleet today)     B = keel-front (front/deploy.sh <entry> fleet <others>)
# Outputs: front/results/micro-A.out, micro-B.out (tables + SUMMARY line), front/results/micro-<ts>/ (raw calls).
set -uo pipefail
K=$(cd "$(dirname "$0")/.." && pwd); F=$K/front; ENTRY=$1; shift; TOKEN=$(cat $K/.keel-token)
bash $F/deploy.sh $ENTRY rollback >/dev/null 2>&1 || true          # free :8790 if keel-front holds it
URL=$(bash $K/memo/deploy_fleet.sh $ENTRY $ENTRY "$@" 2>$F/results/micro-fleet.err | tail -1); echo "fleet url $URL" | tee $F/results/micro-url.txt
NM=$(( $# + 1 ))
one(){ curl -s -m 60 -X POST -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' -d '{"sessions":true}' $URL/reset >/dev/null
  curl -s -m 10 $URL/health > $F/results/micro-$1.health
  KEEL_URL=$URL KEEL_MEMO=cold KEEL_MACHINES=large:$NM bash $F/micro-front.sh > $F/results/micro-$1.out 2>&1; date -u +%T >> $F/results/micro-$1.out; }
one A
bash $F/deploy.sh $ENTRY fleet "$@" > $F/results/micro-fleet-deploy.out 2>&1
one B
echo done > $F/results/micro.done
