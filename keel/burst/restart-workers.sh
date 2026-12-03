#!/bin/bash
# kill all vtworkers + agent on a worker machine (drops queued batches), start 2 fresh warm vtworkers + agent.
cd ~/burst; pkill -f 'node agent[.]mjs'; pkill -f '^node vtworker[.]mjs'; sleep 1
bash ~/burst/setup-worker.sh 2 8 > /dev/null
for t in $(seq 1 80); do a=$(curl -s localhost:7711/ | grep -c ready); b=$(curl -s localhost:7712/ | grep -c ready); [ "$a$b" = 11 ] && break; sleep 3; done
bash ~/burst/restart-agent.sh 7711,7712 | head -c 120
