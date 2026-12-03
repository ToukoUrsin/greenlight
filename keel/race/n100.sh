#!/usr/bin/env bash
# race/n100.sh : the one N=100 race. Grows the baseline pool to 100 (paced forks of keel-base, 27/min), runs both sides with a
# deadline, writes the report + an offline replay page, then deletes the extra 90 sandboxes (keeps race-b00..b09 for the demo).
# env: DEADLINE_S (default 1500), KEEL_MACHINES (default large:3), SKIP_CREATE=1 (pool already 100)
set -uo pipefail
K=$(cd "$(dirname "$0")/.." && pwd); R=$K/race
HAVE=$(python3 -c "import json;print(len(json.load(open('$R/state/pool.json'))['sandboxes']))")
if [ "${SKIP_CREATE:-0}" != 1 ] && [ $HAVE -lt 100 ]; then
  echo "$(date -u +%T) creating $((100-HAVE)) baseline sandboxes"; python3 $R/baseline/pool.py create $((100-HAVE)) > $R/state/create100.log 2>&1
fi
echo "$(date -u +%T) pool: $(python3 -c "import json;print(len(json.load(open('$R/state/pool.json'))['sandboxes']))")"
if [ -n "${START_AT:-}" ]; then   # e.g. START_AT=12:15 (UTC): pool ready early, race starts on time
  until [ "$(date -u +%H:%M)" \> "$(date -u -d "$START_AT 1 minute ago" +%H:%M)" ]; do sleep 5; done
fi
echo "$(date -u +%T) race start"
DEADLINE_S=${DEADLINE_S:-1500} KEEL_MACHINES=${KEEL_MACHINES:-large:3} KEEL_MEMO=${KEEL_MEMO:-cold} bash $R/run.sh 100
RUN=$(readlink -f $R/results/current)
python3 $R/dashboard/server.py --export $(basename $RUN) > $RUN/replay.html
echo "$(date -u +%T) done: $RUN/table.md, offline replay $RUN/replay.html"
