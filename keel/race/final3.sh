#!/usr/bin/env bash
# race/final3.sh : FINAL3 (lead 15:25) = final2 rerun. KEEL_PUB front, KEEL_N machines (large), kill replayer at KILL_AT.
set -uo pipefail
K=$(cd "$(dirname "$0")/.." && pwd); R=$K/race; SRC=$R/results/20261203T140102Z-keelrerun
export KEEL_PUB=${KEEL_PUB:?front url}; N=${KEEL_N:?machines}
D0=$(bash $R/copy-baseline.sh $SRC large:$N); D=${D0%-keelrerun}-final3; mv $D0 $D
echo final3 > $D/FINAL; echo final3 > $D/CLAIM_ID
echo "FINAL3 N=100 keel side (clean rerun of FINAL2), memo emptied first (cold), integrated build with tool shims, $N x large ($KEEL_PUB), replayer in race-demo over direct IPv6, baseline = the 14:01 final's (20261203T121503Z, 100 x default)" > $D/NOTE.txt
LEFT=$(( $(date -u -d "${KILL_AT:-15:43:00}" +%s) - $(date -u +%s) ))
echo "$(date -u +%T) final3 -> $D (deadline ${LEFT}s)"
KEEL_MEMO=cold KEEL_MACHINES=large:$N DEADLINE_S=$LEFT bash $R/remote-keel.sh $D > $D/final.log 2>&1
echo "$(date -u +%T) final3 table: $D/table.md"
python3 $R/claims.py
python3 $R/dashboard/server.py --export $(basename $D) > $D/replay.html
echo "$(date -u +%T) all done"
