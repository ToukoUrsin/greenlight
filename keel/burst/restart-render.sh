#!/bin/bash
# head: restart the render vtworker (drops its queue), wait until warm, restart bvt. Usage: restart-render.sh <fleet urls>
cd ~/burst; pkill -f 'python3 bvt[.]py'; pkill -f 'node agent[.]mjs'; pkill -f '^node vtworker[.]mjs'; sleep 1
(REPO=/home/user/vt1 PORT=7711 VT_WORKERS=8 CI=true nohup setsid node vtworker.mjs > ~/burst/vtw1.log 2>&1 < /dev/null &)
for t in $(seq 1 100); do curl -s localhost:7711/ | grep -q ready && break; sleep 3; done
curl -s localhost:7711/; echo
RENDER=7711 RENDER_REPO=/home/user/vt1 bash ~/burst/setup-head.sh $1 | tail -c 60
