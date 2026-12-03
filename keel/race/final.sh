#!/usr/bin/env bash
# race/final.sh : the wave-3 final. keel side only (replayer inside race-demo, direct IPv6) against the recorded N=100 baseline
# (results/20261203T121503Z: 100 default sandboxes, one per agent). Run 1: memo emptied (cold). Run 2, only if run 1 ends before
# WARM_BY (default 14:15 UTC): memo kept from run 1 (= a fleet's steady state), separate row. Then claims + offline replay.
# env: START_AT (HH:MM UTC, optional), DEADLINE_S (default 2700), WARM_BY (default 14:15)
set -uo pipefail
K=$(cd "$(dirname "$0")/.." && pwd); R=$K/race; SRC=$R/results/20261203T121503Z
if [ -n "${START_AT:-}" ]; then until [ "$(date -u +%H:%M)" \> "$(date -u -d "$START_AT 1 minute ago" +%H:%M)" ]; do sleep 5; done; fi
# WAIT_READY=1: start when a line of the top 4 of status/memo.md STARTS with '## READY-FINAL', at the latest at LATEST (default 14:30 UTC)
if [ "${WAIT_READY:-0}" = 1 ]; then
  until head -4 $K/status/memo.md | grep -q "^## READY-FINAL" || [ "$(date -u +%H:%M)" \> "$(date -u -d "${LATEST:-14:30} 1 minute ago" +%H:%M)" ]; do sleep 10; done
  echo "$(date -u +%T) start: $(head -4 $K/status/memo.md | grep -o 'READY-FINAL.\{0,80\}' || echo 'LATEST reached')"
fi
# numbers must land by END_BY (default 14:58 UTC): the deadline is whichever is sooner
LEFT=$(( $(date -u -d "${END_BY:-14:58}" +%s) - $(date -u +%s) - 120 )); [ $LEFT -lt ${DEADLINE_S:-2700} ] && DEADLINE_S=$LEFT
D1=$(bash $R/copy-baseline.sh $SRC); echo n100_final_cold > $D1/FINAL
echo "FINAL N=100 keel side, memo emptied first (cold), real fleet $(python3 $R/fleet.py), replayer in race-demo over direct IPv6, baseline = 20261203T121503Z" > $D1/NOTE.txt
echo "$(date -u +%T) final cold -> $D1"
KEEL_MEMO=cold DEADLINE_S=${DEADLINE_S:-2700} bash $R/remote-keel.sh $D1 > $D1/final.log 2>&1
python3 $R/dashboard/server.py --export $(basename $D1) > $D1/replay.html
echo "$(date -u +%T) final cold done: $D1/table.md"
python3 $R/claims.py
if [ "$(date -u +%H:%M)" \< "${WARM_BY:-14:25}" ]; then
  LEFT=$(( $(date -u -d "${END_BY:-14:58}" +%s) - $(date -u +%s) - 120 )); DEADLINE2_S=$(( LEFT < ${DEADLINE2_S:-1800} ? LEFT : ${DEADLINE2_S:-1800} ))
  D2=$(bash $R/copy-baseline.sh $SRC); echo n100_final_warm > $D2/FINAL
  echo "FINAL N=100 keel side, memo KEPT from the cold final (steady state of a fleet), real fleet $(python3 $R/fleet.py), baseline = 20261203T121503Z" > $D2/NOTE.txt
  echo "$(date -u +%T) final warm -> $D2"
  KEEL_MEMO=keep DEADLINE_S=${DEADLINE2_S:-1800} bash $R/remote-keel.sh $D2 > $D2/final.log 2>&1
  python3 $R/dashboard/server.py --export $(basename $D2) > $D2/replay.html
  echo "$(date -u +%T) final warm done: $D2/table.md"
  python3 $R/claims.py
else
  echo "$(date -u +%T) no warm run: past ${WARM_BY:-14:15}"
fi
