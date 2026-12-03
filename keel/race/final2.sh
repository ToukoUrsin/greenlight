#!/usr/bin/env bash
# race/final2.sh : FINAL2 (lead 15:13). keel side only, N=100, same traces + SAME baseline as the 14:01 final (copied, not rerun),
# front = KEEL_PUB (12 x large g fleet), memo emptied first. Replayer killed so results land by HARD (default 15:48 UTC).
set -uo pipefail
K=$(cd "$(dirname "$0")/.." && pwd); R=$K/race; SRC=$R/results/20261203T140102Z-keelrerun
export KEEL_PUB=${KEEL_PUB:?front url}
D0=$(bash $R/copy-baseline.sh $SRC large:12); D=${D0%-keelrerun}-final2; mv $D0 $D
echo final2 > $D/FINAL
echo "FINAL2 N=100 keel side, memo emptied first (cold), integrated build with tool shims, 12 x large g fleet ($KEEL_PUB), replayer in race-demo over direct IPv6, baseline = the 14:01 final's (20261203T121503Z, 100 x default)" > $D/NOTE.txt
LEFT=$(( $(date -u -d "${KILL_AT:-15:43:30}" +%s) - $(date -u +%s) ))
echo "$(date -u +%T) final2 -> $D (deadline ${LEFT}s)"
KEEL_MEMO=cold KEEL_MACHINES=large:12 DEADLINE_S=$LEFT bash $R/remote-keel.sh $D > $D/final.log 2>&1
python3 $R/dashboard/server.py --export $(basename $D) > $D/replay.html
echo "$(date -u +%T) final2 done: $D/table.md"
python3 $R/claims.py
echo "$(date -u +%T) all done"
