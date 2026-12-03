#!/bin/bash
# cfgtc/oracle.sh <handler-sandbox> <cold-sandbox>: the config oracle end to end (both keel-base large sandboxes, ~40 min).
# handler box: warm base tsc handler :7081 (warm/serve.py + driver, like memo/warm-local.sh) + cfgtc/serve.py :7096;
# cold box: the real command cold in an overlay of base+delta. Then cfgtc/compare.py -> cfgtc/results/config-oracle.json, claims.json
set -e
H=$1; C=$2; B="/home/ubuntu/.ascii/bin/boat --no-update"; K=$(cd "$(dirname "$0")/.." && pwd); cd /tmp
rm -rf /tmp/cfgtc-rc && mkdir -p /tmp/cfgtc-rc/redteam-cases && cp $K/cfgtc/oracle.py /tmp/cfgtc-rc/
cp $K/redteam/cases/c-*.json $K/redteam/cases/n-*.json /tmp/cfgtc-rc/redteam-cases/ && tar czf /tmp/cfgtc-rc.tgz -C /tmp/cfgtc-rc .
for i in $H $C; do $B exec $i --timeout 60 -- bash -lc "mkdir -p /home/user/cfgtc /home/user/memowarm" >/dev/null
  $B scp /tmp/cfgtc-rc.tgz $i:/home/user/cfgtc/rc.tgz >/dev/null 2>&1; $B scp $K/.keel-token $i:/home/user/cfgtc/token >/dev/null 2>&1
  $B exec $i --timeout 60 -- bash -lc "cd /home/user/cfgtc && tar xzf rc.tgz && chmod 600 token" >/dev/null; done
for f in tsc_driver.js serve.py frame.py shellcmd.py patterns.py; do $B scp $K/warm/$f $H:/home/user/memowarm/$f >/dev/null 2>&1; done
$B exec $H --timeout 120 -- bash -lc 'cd /home/user/memowarm && cp /home/user/cfgtc/token token && ([ -d /home/user/excalidraw-memotc1 ] || cp -a /home/user/excalidraw /home/user/excalidraw-memotc1);
  (REPO=/home/user/excalidraw-memotc1 PORT=7711 setsid nohup node tsc_driver.js > tc1.log 2>&1 < /dev/null &);
  (TSC_PORTS=7711 KEEL_TOKEN_FILE=token PORT=7081 setsid nohup python3 serve.py > serve1.log 2>&1 < /dev/null &); sleep 60; curl -s localhost:7711/health' >/dev/null 2>&1 || true
REGISTER=0 bash $K/cfgtc/deploy.sh $H >/dev/null
$B exec $H --timeout 60 -- bash -lc 'cd /home/user/cfgtc && python3 oracle.py cases cases.json' 
$B scp $H:/home/user/cfgtc/cases.json /tmp/cfgtc-cases.json >/dev/null 2>&1; $B scp /tmp/cfgtc-cases.json $C:/home/user/cfgtc/cases.json >/dev/null 2>&1
$B exec $H --timeout 10 -- bash -lc 'cd /home/user/cfgtc && rm -f handler.jsonl && (setsid nohup python3 oracle.py handler cases.json handler.jsonl > handler.log 2>&1 < /dev/null &)' >/dev/null 2>&1 || true
$B exec $C --timeout 10 -- bash -lc 'cd /home/user/cfgtc && rm -f cold.jsonl && (setsid nohup python3 oracle.py cold cases.json cold.jsonl > cold.log 2>&1 < /dev/null &)' >/dev/null 2>&1 || true
N=$(python3 -c "import json; print(len(json.load(open('/tmp/cfgtc-cases.json'))))")
while :; do a=$($B exec $H --timeout 20 -- bash -lc 'wc -l < /home/user/cfgtc/handler.jsonl' 2>/dev/null | python3 -c "import sys,json; print(json.load(sys.stdin)['stdout'].strip() or 0)")
  b=$($B exec $C --timeout 20 -- bash -lc 'wc -l < /home/user/cfgtc/cold.jsonl' 2>/dev/null | python3 -c "import sys,json; print(json.load(sys.stdin)['stdout'].strip() or 0)")
  echo "handler $a/$N cold $b/$N"; [ "$a" -ge "$N" ] && [ "$b" -ge "$N" ] && break; sleep 30; done
mkdir -p $K/cfgtc/results; $B scp $H:/home/user/cfgtc/handler.jsonl $K/cfgtc/results/handler.jsonl >/dev/null 2>&1; $B scp $C:/home/user/cfgtc/cold.jsonl $K/cfgtc/results/cold.jsonl >/dev/null 2>&1
python3 $K/cfgtc/compare.py $K/cfgtc/results/handler.jsonl $K/cfgtc/results/cold.jsonl
