#!/bin/bash
# restart only the burst agent (vtworkers keep their warm state). Usage: restart-agent.sh [workers=7711] [threads=8] [cap=cores|0]
cd ~/burst; pkill -f 'node agent[.]mjs'; sleep 0.3
(WORKERS=${1:-7711} THREADS=${2:-8} CAP=${3:-cores} REPO=/home/user/vt1 nohup setsid node agent.mjs > ~/burst/agent.log 2>&1 < /dev/null &)
sleep 1; cat agent.log; curl -s -H "Authorization: Bearer $(cat token)" localhost:7800/ | head -c 200; echo
