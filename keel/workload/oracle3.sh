#!/bin/bash
# Wave 3 oracle for new fix states on a recorder box (system unit wl-oracle, nice 10; resumable, skips existing records).
#   bash workload/oracle3.sh start <id>    (runs oracle.py local first)      bash workload/oracle3.sh pull <id>
set -e
B="/home/ubuntu/.ascii/bin/boat --no-update"; W=/home/ubuntu/work/keel/workload; act=$1; id=$2; cd /tmp
if [ "$act" = start ]; then
  WL_BASE=/bulk2/runs/arctichack/wl/base python3 $W/oracle.py local | tail -1
  tar czf /tmp/wl-or3-$id.tgz -C "$W" oracle.py mutants blobs oracle/fixdeltas oracle/fixes oracle/mutants
  $B scp /tmp/wl-or3-$id.tgz $id:/home/user/wl-or3.tgz >/dev/null
  $B exec $id --timeout 120 -- bash -lc "mkdir -p ~/orw && rm -rf ~/orw/oracle/fixdeltas && tar xzf ~/wl-or3.tgz -C ~/orw && systemctl is-active -q wl-oracle || { sudo systemctl reset-failed wl-oracle 2>/dev/null; sudo systemd-run --unit=wl-oracle --uid=\$(id -u) --gid=\$(id -g) -p WorkingDirectory=/home/user/orw -p Nice=10 -E HOME=/home/user -E PATH=\$PATH -E WL_BASE=/home/user/excalidraw bash -c 'python3 oracle.py run >> /home/user/oracle.log 2>&1'; }; sleep 1; tail -2 ~/oracle.log"
else
  $B exec $id --timeout 60 -- bash -lc 'cd ~/orw && tar czf /tmp/or3-pull.tgz oracle/fixes oracle/base-*.json 2>/dev/null; tail -3 ~/oracle.log' | tail -1
  $B scp $id:/tmp/or3-pull.tgz /tmp/or3-pull-$id.tgz >/dev/null && tar xzf /tmp/or3-pull-$id.tgz -C "$W" --skip-old-files
fi
