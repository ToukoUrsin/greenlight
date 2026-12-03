#!/bin/bash
# burst/setup-worker.sh [nworkers=1] [threads=8] [first=1] : on a keel-base sandbox: open the agent port in ufw, start N warm vtworkers
# (warm/vtworker.mjs, each in its own worktree copy ~/vt<i>, port 771<i>) + the burst agent (port 7800, bearer, load cap = cores).
# Files expected in ~/burst: vtworker.mjs agent.mjs token restart-agent.sh
N=${1:-1}; T=${2:-8}; S=${3:-1}
sudo ufw allow 7800/tcp >/dev/null 2>&1; sudo ufw allow 7790/tcp >/dev/null 2>&1
cd ~/burst; chmod 600 token
ports=""
for i in $(seq $S $((S+N-1))); do
  [ -d ~/vt$i ] || cp -a ~/excalidraw ~/vt$i
  (REPO=/home/user/vt$i PORT=771$i VT_WORKERS=$T CI=true nohup setsid node vtworker.mjs > ~/burst/vtw$i.log 2>&1 < /dev/null &)
  ports="$ports,771$i"
done
for t in $(seq 1 100); do ok=1; for p in ${ports//,/ }; do curl -s localhost:$p/ | grep -q ready || ok=0; done; [ $ok = 1 ] && break; sleep 3; done
bash ~/burst/restart-agent.sh ${ports#,} $T
