#!/bin/bash
# restart warm Vitest workers vt<from>..vt<to> (new vtworker.mjs) and testd on all of them; waits for certification
A=${1:-1}; Z=${2:-4}; F=${3:-4}
cd ~/warm; pkill -f '^python3 testd.py'
pkill -f 'node vtworker.mjs'; sleep 2   # also workers still warming (not listening yet)
# warm up at most CORES/F workers at once (load rule: forks <= cores, else base verdicts drift and certification fails)
C=$(nproc); W=$(( C / F )); [ $W -lt 1 ] && W=1; started=()
for i in $(seq $A $Z); do R=/home/user/vt$i; [ $i = 1 ] && [ ! -d $R ] && R=/home/user/excalidraw
  git -C $R checkout -- . && git -C $R clean -fdq   # a run killed mid-way leaves its delta applied: base must be the commit
  (cd ~/warm && REPO=$R PORT=771$i VT_WORKERS=$F CI=true nohup setsid node vtworker.mjs > ~/warm/vtw$i.log 2>&1 < /dev/null &); started+=($i)
  if [ ${#started[@]} -ge $W ]; then for t in $(seq 1 120); do ok=1; for j in ${started[@]}; do curl -s -m 3 localhost:771$j/ | grep -q ready || ok=0; done; [ $ok = 1 ] && break; sleep 5; done; started=(); fi
done
ports=$(for i in $(seq $A $Z); do printf "771$i,"; done); ports=${ports%,}
for t in $(seq 1 120); do ok=1; for p in ${ports//,/ }; do curl -s -m 3 localhost:$p/ | grep -q ready || ok=0; done; [ $ok = 1 ] && break; sleep 5; done
(WORKERS=$ports nohup setsid python3 testd.py > ~/warm/testd.log 2>&1 < /dev/null &)
for t in $(seq 1 90); do curl -s -m 5 -H "Authorization: Bearer $(cat ~/warm/.keel-token)" http://[::1]:7090/ | grep -q '"cert": {"ok": true' && break; sleep 2; done
curl -s -m 5 -H "Authorization: Bearer $(cat ~/warm/.keel-token)" http://[::1]:7090/ | head -c 300
