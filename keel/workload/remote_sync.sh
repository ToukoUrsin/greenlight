#!/bin/bash
# Run recorder sessions on a Boat sandbox too (box limit is 4 local sessions).
#   bash workload/remote_sync.sh setup <id>   # once: copy workload, start runner (shard 0/2) in the sandbox
#   bash workload/remote_sync.sh sync <id>    # push new mutants, pull back raw/ traces/ blobs/
# Needs: sandbox built by setup-box.sh + claude installed (curl -fsSL https://claude.ai/install.sh | bash),
# workload/poolfwd.js running here and `boat forward --reverse --local 18399 <id>` running.
set -e
B="/home/ubuntu/.ascii/bin/boat --no-update"
W=$(cd "$(dirname "$0")" && pwd)
act=$1; id=$2; cd /tmp
push() {
  tar czf /tmp/wl-push-$id.tgz -C "$W" record.py record.sh normalize.py fscap.py mutants blobs $(cd "$W" && for d in raw/*/; do [ -f $d/claimed ] && [ ! -f $d/hold ] && echo $d/claimed; done)
  $B scp /tmp/wl-push-$id.tgz $id:/home/user/wl-push.tgz >/dev/null
  $B exec $id --timeout 120 -- bash -lc 'mkdir -p ~/workload && tar xzf ~/wl-push.tgz -C ~/workload' >/dev/null
}
if [ "$act" = setup ]; then
  push
  $B exec $id --timeout 20 -- bash -lc "cd ~/workload && WL_POOL_URL=http://127.0.0.1:18399 WL_BASE=/home/user/excalidraw WL_WS=/home/user/ws WL_CC=/home/user/cc WL_CLAUDE=/home/user/.local/bin/claude SHARD=${SHARD:-0/2} JOBS=${JOBS:-4} nohup setsid bash record.sh > ~/record.log 2>&1 < /dev/null & sleep 2; cat ~/record.log" || true
elif [ "$act" = sync ]; then
  push
  $B exec $id --timeout 120 -- bash -lc 'mkdir -p ~/fscap/blobs && cd ~/workload && tar czf /tmp/wl-pull.tgz raw traces blobs -C ~ fscap' >/dev/null
  $B scp $id:/tmp/wl-pull.tgz /tmp/wl-pull-$id.tgz >/dev/null
  mkdir -p /tmp/wl-pull-$id && rm -rf /tmp/wl-pull-$id/* && tar xzf /tmp/wl-pull-$id.tgz -C /tmp/wl-pull-$id
  cp -n /tmp/wl-pull-$id/blobs/* "$W/blobs/" 2>/dev/null || true
  cp -n /tmp/wl-pull-$id/fscap/blobs/* "$W/blobs/" 2>/dev/null || true
  # take only sessions that the sandbox finished (done marker), never touch local ones
  for d in /tmp/wl-pull-$id/raw/s*; do s=$(basename $d); [ -f $d/done ] || continue; [ -f "$W/raw/$s/done" ] && continue
    mkdir -p "$W/raw/$s" && cp -r $d/. "$W/raw/$s/" && { [ -f /tmp/wl-pull-$id/fscap/$s.jsonl ] && cp /tmp/wl-pull-$id/fscap/$s.jsonl "$W/raw/$s/fscap.jsonl" || true; } && python3 "$W/record.py" convert $s; echo "pulled $s"; done
  cp -n /tmp/wl-pull-$id/blobs/* "$W/blobs/" 2>/dev/null || true
  cp -n /tmp/wl-pull-$id/fscap/blobs/* "$W/blobs/" 2>/dev/null || true
fi
