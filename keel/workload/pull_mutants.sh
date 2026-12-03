#!/bin/bash
# Pull kept mutants from the miner sandboxes and publish them. Usage: bash workload/pull_mutants.sh <mineId>:0 [<id2>:500 ...]
B="/home/ubuntu/.ascii/bin/boat --no-update"; W=$(cd "$(dirname "$0")" && pwd); cd /tmp
for spec in "$@"; do id=${spec%%:*}; off=${spec##*:}; d=/tmp/wl-mut-$id; mkdir -p $d
  $B exec $id --timeout 60 -- bash -lc 'cd ~/mut && tar czf /tmp/kept.tgz kept log.tsv' >/dev/null && $B scp $id:/tmp/kept.tgz $d/kept.tgz >/dev/null && tar xzf $d/kept.tgz -C $d && python3 "$W/publish_mutants.py" $d $off
done
