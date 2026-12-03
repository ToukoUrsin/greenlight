#!/bin/bash
# memo/warm-local.sh [N]: N copies of warm's typecheck handler on THIS keeld machine (warm/tsc_driver.js + warm/serve.py, unchanged):
# driver i on 127.0.0.1:771i with its own worktree copy, handler i on :708i (TSC_PORTS=771i). keeld handlers memo-tsc-i -> :708i.
N=${1:-2}
cd /home/user/memowarm
sudo cat /var/keel/token > token; chmod 600 token
for i in $(seq 1 $N); do
  [ -d /home/user/excalidraw-memotc$i ] || cp -a /var/keel/base /home/user/excalidraw-memotc$i
  for p in tc$i.pid sv$i.pid; do [ -f $p ] && kill $(cat $p) 2>/dev/null; done
done
[ -f tc.pid ] && kill $(cat tc.pid) $(cat sv.pid) 2>/dev/null; rm -f tc.pid sv.pid
sleep 0.3
for i in $(seq 1 $N); do
  REPO=/home/user/excalidraw-memotc$i PORT=771$i setsid nohup node /home/user/memowarm/tsc_driver.js > tc$i.log 2>&1 < /dev/null & echo $! > tc$i.pid
  TSC_PORTS=771$i KEEL_TOKEN_FILE=/home/user/memowarm/token PORT=708$i setsid nohup python3 /home/user/memowarm/serve.py > serve$i.log 2>&1 < /dev/null & echo $! > sv$i.pid
done
sleep 3; for i in $(seq 1 $N); do curl -s localhost:708$i/health; echo; tail -2 serve$i.log; done
