#!/usr/bin/env bash
# front/microone.sh <label> <machines>: one more micro run against the fleet microrace.sh left up (URL in results/micro-url.txt),
# whatever front is on :8790 now. Fresh sessions, cold memo. Output: results/micro-<label>.out, raw calls in results/micro-<ts>/.
set -uo pipefail
K=$(cd "$(dirname "$0")/.." && pwd); F=$K/front; L=$1; NM=$2; TOKEN=$(cat $K/.keel-token); URL=$(sed 's/^fleet url //' $F/results/micro-url.txt)
curl -s -m 60 -X POST -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' -d '{"sessions":true}' $URL/reset >/dev/null
curl -s -m 10 $URL/health > $F/results/micro-$L.health
KEEL_URL=$URL KEEL_MEMO=cold KEEL_MACHINES=large:$NM bash $F/micro-front.sh > $F/results/micro-$L.out 2>&1; date -u +%T >> $F/results/micro-$L.out
echo done > $F/results/micro-$L.done
