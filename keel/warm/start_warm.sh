#!/bin/bash
# start_warm.sh [workers=2] [forks=4] (runs ON the sandbox, from warm/deploy_on.sh): worker checkouts ~/vt<i> copied from SRC,
# git-restored; workers warm up 2 at a time; testd on [::]:7090 certifies each worker against the recorded cold base run.
N=${1:-2}; F=${2:-4}; cd ~/warm && tar xzf dist.tgz
SRC=${SRC:-}; for c in /home/user/excalidraw /var/keel/base; do [ -z "$SRC" ] && [ -d $c/node_modules ] && SRC=$c; done
[ -z "$SRC" ] && { echo "no excalidraw checkout with node_modules (set SRC=)"; exit 1; }
for i in $(seq 1 $N); do [ -d ~/vt$i ] || cp -a $SRC ~/vt$i; git -C ~/vt$i checkout -- . 2>/dev/null; git -C ~/vt$i clean -fdq 2>/dev/null; done
pkill -f '^python3 testd.py'; pkill -f 'node vtworker.mjs'; sleep 2
C=$(nproc); W=$(( C / F )); [ $W -lt 1 ] && W=1; started=(); ports=""
for i in $(seq 1 $N); do
  (cd ~/warm && REPO=/home/user/vt$i PORT=771$i VT_WORKERS=$F CI=true nohup setsid node vtworker.mjs > ~/warm/vtw$i.log 2>&1 < /dev/null &)
  started+=($i); ports="$ports,771$i"
  if [ ${#started[@]} -ge $W ] || [ $i = $N ]; then for t in $(seq 1 150); do ok=1; for j in ${started[@]}; do curl -s -m 3 localhost:771$j/ | grep -q ready || ok=0; done; [ $ok = 1 ] && break; sleep 4; done; started=(); fi
done
(cd ~/warm && BASE_REPO=$SRC COLD_BASE=/home/user/warm/base COVMAP=/home/user/warm/covmap.json WORKERS=${ports#,} nohup setsid python3 testd.py > ~/warm/testd.log 2>&1 < /dev/null &)
sudo ufw allow 7090/tcp >/dev/null 2>&1 || true
for t in $(seq 1 90); do curl -s -m 5 -H "Authorization: Bearer $(cat ~/warm/.keel-token)" http://[::1]:7090/ | grep -q '"cert"' && break; sleep 2; done
curl -s -m 5 -H "Authorization: Bearer $(cat ~/warm/.keel-token)" http://[::1]:7090/ | python3 -c "import json,sys; d=json.load(sys.stdin); print('testd cert ok=%s serving=%s' % (d['cert'].get('ok'), d['cert'].get('serving')))"
