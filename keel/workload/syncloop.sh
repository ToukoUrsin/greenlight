#!/bin/bash
# every ~3 min: pull finished sessions from the recorders (ids in $IDSFILE, 2nd column), refresh GOOD.txt
W=/home/ubuntu/work/keel/workload
IDSFILE=${IDSFILE:-/bulk2/runs/arctichack/wl/ids3.txt}
while [ ! -f $W/.stop-sync ]; do
  IDS=$(awk '{print $2}' $IDSFILE)
  for id in $IDS; do (timeout 300 bash $W/remote2.sh sync $id 2>&1 | grep -v '^$' | tail -n 30) & done; wait
  python3 $W/good.py
  echo "$(date -u +%H:%M) sync done strict=$(wc -l < $W/traces/GOOD.txt)"
  t=0; until [ $t -ge 180 ] || [ -f $W/.stop-sync ]; do t=$((t+10)); timeout 10 tail -f /dev/null; done
done
