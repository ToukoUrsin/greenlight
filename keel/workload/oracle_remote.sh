#!/bin/bash
# bash workload/oracle_remote.sh start <id> <k/n>   push mutants/blobs/fixdeltas + start oracle.py run (resumable)
# bash workload/oracle_remote.sh pull <id>          pull oracle/{mutants,fixes,base-*} results
set -e
B="/home/ubuntu/.ascii/bin/boat --no-update"
W=$(cd "$(dirname "$0")" && pwd)
act=$1; id=$2; cd /tmp
if [ "$act" = start ]; then
  tar czf /tmp/wl-or-$id.tgz -C "$W" oracle.py mutants blobs oracle/fixdeltas
  $B scp /tmp/wl-or-$id.tgz $id:/home/user/wl-or.tgz >/dev/null
  $B exec $id --timeout 60 -- bash -lc "mkdir -p ~/workload && tar xzf ~/wl-or.tgz -C ~/workload && { [ -f ~/oracle.pid ] && kill -0 \$(cat ~/oracle.pid) 2>/dev/null; } || (cd ~/workload && ORACLE_REVERSE=${REV:-0} nohup setsid python3 oracle.py run --shard $3 >> ~/oracle.log 2>&1 < /dev/null & echo \$! > ~/oracle.pid) ; sleep 1; tail -2 ~/oracle.log"
else
  $B exec $id --timeout 60 -- bash -lc 'cd ~/workload && tar czf /tmp/or-pull.tgz oracle/mutants oracle/fixes oracle/base-*.json 2>/dev/null; tail -3 ~/oracle.log' 
  $B scp $id:/tmp/or-pull.tgz /tmp/or-pull-$id.tgz >/dev/null && tar xzf /tmp/or-pull-$id.tgz -C "$W" --skip-old-files
fi
