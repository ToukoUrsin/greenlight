#!/bin/bash
# warm/testd-local.sh [N=1] [forks=3]: warm's test handler on THIS keeld machine, 127.0.0.1 only (for keeld handlers memo-test-*).
# N warm Vitest workers (vtworker.mjs, own copy of /var/keel/base each) on 127.0.0.1:772i (memo's tsc drivers use 771i),
# testd on 127.0.0.1:7091 (memo's tsc handlers use 708i). Bearer = /var/keel/token. Certifies each worker's base render against
# the cold base run (base.out/.err in dist.tgz); if that fails, testd declines (422) everything -> keeld runs cold.
# Needs in /home/user/warmtest: testd.py vtworker.mjs frame.py normalize.py dist.tgz (= warm/testd-pack.tgz unpacked there).
# Register: POST keeld /handlers {"replace":[{"name":"memo-test-1","tool":"test","url":"http://127.0.0.1:$TP/run", ...}]}
N=${1:-1}; F=${2:-3}; D=${WT_DIR:-/home/user/warmtest}; KB=${KEEL_BASE:-/var/keel/base}; KT=${KEEL_TOKEN:-/var/keel/token}; TP=${TESTD_PORT:-7091}; WP=${WORKER_PORT0:-772}
cd $D && tar xzf dist.tgz && sudo cat $KT > .keel-token && chmod 600 .keel-token
for i in $(seq 1 $N); do [ -d /home/user/excalidraw-wt$i ] || cp -a $KB /home/user/excalidraw-wt$i; done
if [ -n "$EXISTING_WORKERS" ]; then   # e.g. burst's vtworker API: EXISTING_WORKERS=7791,7792 (workers must run vtworker.mjs of this pack)
  [ -f testd.pid ] && kill $(cat testd.pid) 2>/dev/null; ports=",$EXISTING_WORKERS"
else
for f in testd.pid vt*.pid; do [ -f $f ] && kill $(cat $f) 2>/dev/null; done; rm -f testd.pid vt*.pid; sleep 1
ports=""
for i in $(seq 1 $N); do
  REPO=/home/user/excalidraw-wt$i PORT=$WP$i VT_WORKERS=$F CI=true setsid nohup node $D/vtworker.mjs > vtw$i.log 2>&1 < /dev/null & echo $! > vt$i.pid
  ports="$ports,$WP$i"
done
fi
for t in $(seq 1 120); do ok=1; for p in ${ports//,/ }; do curl -s -m 3 127.0.0.1:$p/ | grep -q ready || ok=0; done; [ $ok = 1 ] && break; sleep 5; done
BASE_REPO=$KB COLD_BASE=$D/base COVMAP=$D/covmap.json TOKEN_FILE=$D/.keel-token WORKERS=${ports#,} PORT=$TP BIND=127.0.0.1 \
  setsid nohup python3 $D/testd.py > testd.log 2>&1 < /dev/null & echo $! > testd.pid
for t in $(seq 1 60); do curl -s -m 5 -H "Authorization: Bearer $(cat .keel-token)" http://127.0.0.1:$TP/ | grep -q '"cert": {"ok": true' && break; sleep 2; done
curl -s -m 5 -H "Authorization: Bearer $(cat .keel-token)" http://127.0.0.1:$TP/ | head -c 300; echo
