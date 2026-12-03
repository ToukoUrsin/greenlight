#!/bin/bash
# fix_workers.sh <i>...: worker checkouts left dirty by a killed run (delta not restored) -> git restore + clean, restart those
# workers one at a time, then restart testd on 7711..7714 (recertifies every worker against the cold base run)
cd ~/warm
for i in "$@"; do
  p=$(ss -ltnp | grep ":771$i " | grep -o 'pid=[0-9]*' | cut -d= -f2); [ -n "$p" ] && kill $p; sleep 1
  git -C /home/user/vt$i status --porcelain | head -5
  git -C /home/user/vt$i checkout -- . && git -C /home/user/vt$i clean -fdq
  (REPO=/home/user/vt$i PORT=771$i VT_WORKERS=4 CI=true nohup setsid node vtworker.mjs > ~/warm/vtw$i.log 2>&1 < /dev/null &)
  for t in $(seq 1 120); do curl -s -m 3 localhost:771$i/ | grep -q ready && break; sleep 5; done
done
pkill -f '^python3 testd.py'; sleep 1
(WORKERS=7711,7712,7713,7714 nohup setsid python3 testd.py > ~/warm/testd.log 2>&1 < /dev/null &)
for t in $(seq 1 90); do curl -s -m 5 -H "Authorization: Bearer $(cat ~/warm/.keel-token)" http://[::1]:7090/ | grep -q '"cert": {"ok": true' && break; sleep 2; done
curl -s -m 5 -H "Authorization: Bearer $(cat ~/warm/.keel-token)" http://[::1]:7090/ | head -c 400
