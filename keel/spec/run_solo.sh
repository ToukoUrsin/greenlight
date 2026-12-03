#!/usr/bin/env bash
# spec/run_solo.sh PREFIX TRACES(comma) ID1 URL1 ID2 URL2 : one session at a time (no queueing between agents), arms alternate machines per trace.
set -uo pipefail
PFX=$1; TR=$2; HERE=$(cd "$(dirname "$0")" && pwd); i=0
for t in $(echo $TR | tr ',' ' '); do
  if [ $((i % 2)) = 0 ]; then bash $HERE/run_ab.sh ${PFX}$i-$t $t $3 $4 $5 $6; else bash $HERE/run_ab.sh ${PFX}$i-$t $t $5 $6 $3 $4; fi
  i=$((i + 1))
done
