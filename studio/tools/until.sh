#!/bin/sh
# until.sh HH:MM -- TEST...   how a swarm agent waits for a job (studio/SWARM.md section 3).
# Runs TEST every 5 s until it exits 0, for at most 100 s a call and never past HH:MM UTC (the agent's return time).
# Prints one line and exits: 0 DONE, 1 WAITING (call again), 2 TIME IS UP (stop your jobs, pack what exists, return).
#   until.sh 13:47 -- test -s out/f_0180.png
#   until.sh 13:47 -- sh -c '! pgrep -f "farm.ts blender.*shots/s4" >/dev/null'
due="$1"; shift; [ "$1" = "--" ] && shift
[ -n "$due" ] && [ $# -gt 0 ] || { echo "usage: until.sh HH:MM -- TEST..."; exit 64; }
left() { n=$(date -u +%s); d=$(date -u -d "$due" +%s 2>/dev/null) || { echo 0; return; }; l=$((d - n)); [ $l -lt -43200 ] && l=$((l + 86400)); echo $l; }
t0=$(date -u +%s)
while :; do
  l=$(left)
  if [ "$l" -le 120 ]; then echo "TIME IS UP ($due UTC is $l s away, now $(date -u +%H:%M:%S)): stop your jobs, pack what exists and return now."; exit 2; fi
  if "$@" >/dev/null 2>&1; then echo "DONE (now $(date -u +%H:%M:%S), $l s to your return time $due UTC)"; exit 0; fi
  if [ $(( $(date -u +%s) - t0 )) -ge 100 ]; then echo "WAITING (not done; now $(date -u +%H:%M:%S), $l s to your return time $due UTC): call again, or shrink the job if it will not fit"; exit 1; fi
  sleep 5
done
