#!/bin/bash
# Wave 3: bring up one recorder sandbox end to end and start the runner as a system service.
#   bash workload/wl3-up.sh <name> <prefix> [type]      (prefix = session id letter, order-<prefix>.txt = mutant order)
# Needs workload/poolfwd.js running locally on 18399.
set -e
name=$1; p=$2; type=${3:-xlarge}
B="/home/ubuntu/.ascii/bin/boat --no-update"
W=/home/ubuntu/work/keel/workload; L=/bulk2/runs/arctichack/wl
cd /tmp
id=$($B new --no-env --type $type --ttl 10800 --name $name --json | python3 -c "import sys,json;print([json.loads(l) for l in sys.stdin if l.strip()][0]['id'])")
echo "$name $id" >> $L/ids3.txt
$B scp $W/setup-box.sh $id:/home/user/setup-box.sh >/dev/null
$B exec $id --timeout 1200 -- bash -lc 'sudo loginctl enable-linger user; bash ~/setup-box.sh 2>&1 | tail -2 && (curl -fsSL https://claude.ai/install.sh | bash) >/dev/null 2>&1 && ~/.local/bin/claude --version'
nohup $B forward --reverse --local 18399 $id > $L/fwd3-$name.log 2>&1 < /dev/null &
NOSTART=1 bash $W/remote2.sh setup $id
$B exec $id --timeout 60 -- bash -lc "cd ~/workload && sudo systemd-run --unit=wl-rec --uid=\$(id -u) --gid=\$(id -g) -p WorkingDirectory=/home/user/workload -E HOME=/home/user -E WL_ISOLATE=1 -E WL_PREFIX=$p -E WL_POOL_URL=http://127.0.0.1:18399 -E WL_BASE=/home/user/excalidraw -E PATH=\$PATH python3 record.py run --mutants \$(cat order-$p.txt) --order list --jobs ${JOBS:-5} --target 999 --timeout ${TMO:-900}"
echo "$name $id started $(date -u +%T)"
wait
