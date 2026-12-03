#!/bin/bash
# add vtworker #2 (port 7712, worktree ~/vt2) on a worker machine, then restart the agent with both. Usage: add-worker.sh [threads=8]
T=${1:-8}; cd ~/burst
[ -d ~/vt2 ] || cp -a ~/excalidraw ~/vt2
pgrep -f 'vt2.*vtworker|PORT=7712' >/dev/null || (REPO=/home/user/vt2 PORT=7712 VT_WORKERS=$T CI=true nohup setsid node vtworker.mjs > ~/burst/vtw2.log 2>&1 < /dev/null &)
for t in $(seq 1 60); do curl -s localhost:7712/ | grep -q ready && break; sleep 3; done
bash ~/burst/restart-agent.sh 7711,7712
