#!/bin/bash
# rewrite/deploy-shard.sh <sandbox-id>: shard units (runner, merger), their oracle and bench onto a keel-base sandbox.
#   code -> $DEST/shard (default /home/user/rw), keel-vitest preload -> $DEST/vt, oracle tasks -> $WORK/tasks.json (default /home/user/rwsh)
# Then on the sandbox (cd /home/user/excalidraw):
#   node /home/user/rw/shard/shard.mjs run --file packages/excalidraw/tests/selection.test.tsx --k 4 --out /tmp/unit.json   # one unit
#   bash /home/user/rw/shard/bench.sh /home/user/rw/shard/top15.txt /home/user/rwsh/b                                       # 15 longest, K=2..8
#   cd /home/user/rwsh && python3 /home/user/rw/shard/oracle.py tasks.json o 3 2,4 0/1 all                                   # base + 506 mutant runs
#   KEEL_ORACLE_ASSIGN=rr python3 /home/user/rw/shard/oracle.py tasks.json o2 3 4 0/1 base                                   # round-robin + stderr signatures
# Pull o/results.*.jsonl -> rewrite/results/shard/oracle/, o2/* -> results/shard/oracle2/, b/bench.jsonl -> results/shard/, then python3 rewrite/shard/summary.py
set -euo pipefail
ID=$1; BOAT=${BOAT:-/home/ubuntu/.ascii/bin/boat}; HERE=$(cd "$(dirname "$0")" && pwd); KEEL=$(dirname "$HERE")
DEST=${DEST:-/home/user/rw}; WORK=${WORK:-/home/user/rwsh}; TMP=$(mktemp /tmp/rw-shard-tasks.XXXXXX)
cd /tmp
b(){ $BOAT --no-update "$@"; }
python3 $HERE/vt/mk_tasks.py $KEEL $HERE/shard/files.base.txt > $TMP
b exec $ID --timeout 60 -- bash -lc "mkdir -p $DEST/shard $DEST/vt $WORK" >/dev/null
for f in $HERE/shard/*.mjs $HERE/shard/*.py $HERE/shard/*.sh $HERE/shard/*.json $HERE/shard/*.txt; do b scp $f $ID:$DEST/shard/$(basename $f) >/dev/null; done
b scp $HERE/vt/preload.mjs $ID:$DEST/vt/preload.mjs >/dev/null
b scp $KEEL/warm/vtworker.mjs $ID:$DEST/shard/vtworker.mjs >/dev/null    # unchanged copy, only for render_check.py
b scp $TMP $ID:$WORK/tasks.json >/dev/null; rm -f $TMP
b exec $ID --timeout 300 -- bash -lc "cd /home/user/excalidraw && node $DEST/shard/shard.mjs run --file packages/math/tests/point.test.ts --k 2 --out /tmp/rw-unit.json && python3 -c \"import json; u=json.load(open('/tmp/rw-unit.json')); print('unit keys', sorted(u.keys()), 'fail', u.get('fail'), u['shard'])\""
