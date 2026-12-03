#!/bin/bash
# deploy testd (+2 vtworkers) on a fresh keel-base sandbox. Needs in ~/warm: testd.py vtworker.mjs frame.py normalize.py .keel-token
# and dist.tgz (covmap.json, base.out, base.err from the certified cold base run). Usage: bash deploy_testd.sh [workers=2] [forks=4]
N=${1:-2}; F=${2:-4}
cd ~/warm && tar xzf dist.tgz && mv base.out base.err ~/ 2>/dev/null; chmod 600 .keel-token
cd ~; for i in $(seq 1 $N); do [ -d vt$i ] || cp -a excalidraw vt$i; done
ports=""
for i in $(seq 1 $N); do (cd ~/warm && REPO=/home/user/vt$i PORT=771$i VT_WORKERS=$F CI=true nohup setsid node vtworker.mjs > ~/warm/vtw$i.log 2>&1 < /dev/null &); ports="$ports,771$i"; done
for t in $(seq 1 90); do ok=1; for i in $(seq 1 $N); do curl -s localhost:771$i/ | grep -q ready || ok=0; done; [ $ok = 1 ] && break; sleep 5; done
cd ~/warm && (WORKERS=${ports#,} nohup setsid python3 testd.py > ~/warm/testd.log 2>&1 < /dev/null &)
sleep 20; head -c 400 ~/warm/testd.log
