#!/bin/bash
# add warm Vitest workers vt<from>..vt<to> next to the running ones, then restart testd on all of them (waits for idle + certification)
A=${1:-3}; Z=${2:-4}; F=${3:-4}
cd ~; for i in $(seq $A $Z); do [ -d vt$i ] || cp -a excalidraw vt$i; (cd ~/warm && REPO=/home/user/vt$i PORT=771$i VT_WORKERS=$F CI=true nohup setsid node vtworker.mjs > ~/warm/vtw$i.log 2>&1 < /dev/null &); done
for t in $(seq 1 120); do ok=1; for i in $(seq $A $Z); do curl -s -m 3 localhost:771$i/ | grep -q ready || ok=0; done; [ $ok = 1 ] && break; sleep 5; done
ports=$(for i in $(seq 1 $Z); do printf "771$i,"; done); ports=${ports%,}
cd ~/warm; pkill -f '^python3 testd.py'; sleep 1
for t in $(seq 1 120); do ok=1; for p in ${ports//,/ }; do curl -s -m 3 localhost:$p/ | grep -q ready || ok=0; done; [ $ok = 1 ] && break; sleep 5; done
(WORKERS=$ports nohup setsid python3 testd.py > ~/warm/testd.log 2>&1 < /dev/null &)
for t in $(seq 1 90); do curl -s -m 5 -H "Authorization: Bearer $(cat ~/warm/.keel-token)" http://[::1]:7090/ | grep -q '"cert": {"ok": true' && break; sleep 2; done
curl -s -m 5 -H "Authorization: Bearer $(cat ~/warm/.keel-token)" http://[::1]:7090/ | head -c 300
