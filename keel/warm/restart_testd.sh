#!/bin/bash
# restart only testd (workers keep running and stay warm); waits until both workers are idle, then for certification
cd ~/warm; pkill -f 'python3 testd.py'; sleep 1
for t in $(seq 1 120); do ok=1; for p in 7711 7712; do curl -s -m 3 localhost:$p/ | grep -q ready || ok=0; done; [ $ok = 1 ] && break; sleep 5; done
(WORKERS=7711,7712 nohup setsid python3 testd.py > ~/warm/testd.log 2>&1 < /dev/null &)
for t in $(seq 1 60); do curl -s -m 5 -H "Authorization: Bearer $(cat ~/warm/.keel-token)" http://[::1]:7090/ | grep -q '"ok": true, "cert": {"ok": true' && break; sleep 2; done
curl -s -m 5 -H "Authorization: Bearer $(cat ~/warm/.keel-token)" http://[::1]:7090/ | head -c 200
