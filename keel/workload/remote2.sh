#!/bin/bash
# Wave 2 recorder control (isolated agent user, session ids wNNN).
#   SHARD=k/n JOBS=5 bash workload/remote2.sh setup <id>   # push workload, prep-isolate.sh, start runner over order.txt
#   bash workload/remote2.sh sync <id>                     # pull finished w* sessions, convert locally
# Needs workload/poolfwd.js running here and 'boat forward --reverse --local 18399 <id>'.
set -e
B="/home/ubuntu/.ascii/bin/boat --no-update"
W=$(cd "$(dirname "$0")" && pwd)
act=$1; id=$2; cd /tmp
push() {
  tar czf /tmp/wl-push2-$id.tgz -C "$W" record.py normalize.py fscap.py prep-isolate.sh $(cd "$W" && ls order*.txt) mutants blobs
  $B scp /tmp/wl-push2-$id.tgz $id:/home/user/wl-push2.tgz >/dev/null
  $B exec $id --timeout 120 -- bash -lc 'mkdir -p ~/workload && tar xzf ~/wl-push2.tgz -C ~/workload' >/dev/null
}
if [ "$act" = setup ]; then
  push
  $B exec $id --timeout 300 -- bash -lc 'bash ~/workload/prep-isolate.sh'
  [ "$NOSTART" = 1 ] && exit 0
  $B exec $id --timeout 20 -- bash -lc "cd ~/workload && (WL_ISOLATE=1 WL_PREFIX=${PREFIX:-w} WL_POOL_URL=http://127.0.0.1:18399 WL_BASE=/home/user/excalidraw nohup setsid python3 record.py run --mutants \$(cat ${ORDER:-$([ "${PREFIX:-w}" = v ] && echo order-v.txt || echo order.txt)}) --order list --shard ${SHARD:-0/1} --jobs ${JOBS:-5} --target 999 --timeout ${TMO:-1000} > ~/record.log 2>&1 < /dev/null &) ; sleep 2; cat ~/record.log" || true
elif [ "$act" = sync ]; then
  $B exec $id --timeout 120 -- bash -lc 'cd ~/workload && mkdir -p raw && tar czf /tmp/wl-pull2.tgz raw blobs' >/dev/null
  $B scp $id:/tmp/wl-pull2.tgz /tmp/wl-pull2-$id.tgz >/dev/null
  mkdir -p /tmp/wl-pull2-$id && rm -rf /tmp/wl-pull2-$id/* && tar xzf /tmp/wl-pull2-$id.tgz -C /tmp/wl-pull2-$id
  cp -n /tmp/wl-pull2-$id/blobs/* "$W/blobs/" 2>/dev/null || true
  for d in /tmp/wl-pull2-$id/raw/[a-rt-z]*; do [ -d $d ] || continue; s=$(basename $d); [ -f $d/done ] || continue; [ -f "$W/raw/$s/done" ] && continue
    mkdir -p "$W/raw/$s" && cp -r $d/. "$W/raw/$s/" && echo "$id" > "$W/raw/$s/box.txt" && python3 "$W/record.py" convert $s && echo "pulled $s"; done
fi
