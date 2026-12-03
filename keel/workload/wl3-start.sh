#!/bin/bash
# Wave 3: push + prep a box that already ran setup-box, then start the recorder as a system unit.
#   bash workload/wl3-start.sh <id> <prefix>
set -e
id=$1; p=$2; B="/home/ubuntu/.ascii/bin/boat --no-update"; W=/home/ubuntu/work/keel/workload; cd /tmp
[ "$NOPUSH" = 1 ] || NOSTART=1 bash $W/remote2.sh setup $id
$B exec $id --timeout 60 -- bash -lc 'cd ~/workload/raw 2>/dev/null && for d in */; do [ -f $d/done ] || rm -rf $d; done; true'
$B exec $id --timeout 60 -- bash -lc "cd ~/workload && sudo systemctl reset-failed wl-rec 2>/dev/null; sudo systemd-run --unit=wl-rec -p OOMPolicy=continue --uid=\$(id -u) --gid=\$(id -g) -p WorkingDirectory=/home/user/workload -E HOME=/home/user -E WL_ISOLATE=1 -E WL_PREFIX=$p -E WL_POOL_URL=http://127.0.0.1:18399 -E WL_BASE=/home/user/excalidraw -E PATH=\$PATH python3 record.py run --mutants \$(cat order-$p.txt) --order list --jobs ${JOBS:-5} --target 999 --timeout ${TMO:-900}"
echo "$id $p started $(date -u +%T)"
