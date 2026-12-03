#!/usr/bin/env bash
# race/keepalive.sh : keeps the demo up until KEEP_UNTIL (default 17:45 UTC): dashboard :8789 on the box + reverse relay into race-demo
# (public URL https://box-node-54edd23ac9e43f5b-8789.on.boat.dev). Restarts either one when it exits. Start it detached:
#   setsid nohup bash race/keepalive.sh > race/state/keepalive.log 2>&1 < /dev/null &
K=$(cd "$(dirname "$0")/.." && pwd); UNTIL=${KEEP_UNTIL:-17:45}
relay() { while [ "$(date -u +%H:%M)" \< "$UNTIL" ]; do (cd /tmp && /home/ubuntu/.ascii/bin/boat --no-update forward bx_a62adjb4 --reverse --local 8789 --remote 8789) >> $K/race/state/demo-forward.log 2>&1; echo "$(date -u +%T) relay exited, restarting"; sleep 3; done; }
dash() { while [ "$(date -u +%H:%M)" \< "$UNTIL" ]; do if ! ss -ltn | grep -q ':8789 '; then (cd $K && python3 race/dashboard/server.py >> race/state/dashboard.log 2>&1); echo "$(date -u +%T) dashboard exited, restarting"; fi; sleep 3; done; }
relay & dash & wait
