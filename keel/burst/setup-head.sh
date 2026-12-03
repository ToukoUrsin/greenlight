#!/bin/bash
# burst/setup-head.sh <fleet urls comma-separated> : on the head machine (also worker 0): render vtworker on :7712 (own worktree vt2),
# then bvt.py (public :7790 bearer, vtworker-compatible 127.0.0.1:7791,7792). Run setup-worker.sh 1 8 first.
cd ~/burst
[ -d ~/vt2 ] || cp -a ~/excalidraw ~/vt2
pgrep -f 'PORT=7712' >/dev/null || (REPO=/home/user/vt2 PORT=7712 VT_WORKERS=4 CI=true nohup setsid node vtworker.mjs > ~/burst/vtw2.log 2>&1 < /dev/null &)
pkill -f 'python3 bvt.py'; sleep 0.2
(FLEET=$1 SLOW=$2 RENDER=${RENDER:-7712} RENDER_REPO=${RENDER_REPO:-/home/user/vt2} nohup setsid python3 bvt.py > ~/burst/bvt.log 2>&1 < /dev/null &)
sleep 1; cat ~/burst/bvt.log
