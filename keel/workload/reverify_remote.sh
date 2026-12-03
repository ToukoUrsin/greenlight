#!/bin/bash
# Replay check of recorded traces on a Boat sandbox built by setup-box.sh:
# base + mutant + the trace's own writes -> mutant's failing tests + tsc. Writes raw/<sid>/replay_verify.json here.
#   bash workload/reverify_remote.sh <id>
set -e
B="/home/ubuntu/.ascii/bin/boat --no-update"; W=$(cd "$(dirname "$0")" && pwd); id=$1; cd /tmp
tar czf /tmp/wl-rv-$id.tgz -C "$W" record.py normalize.py mutants blobs traces $(cd "$W" && for d in raw/s*/; do [ -f $d/done ] && echo ${d%/}; done | sed 's|$|/verify.json|')
$B scp /tmp/wl-rv-$id.tgz $id:/home/user/wl-rv.tgz >/dev/null
$B exec $id --timeout 3000 -- bash -lc 'mkdir -p ~/rvw && tar xzf ~/wl-rv.tgz -C ~/rvw && cd ~/rvw && WL_BASE=/home/user/excalidraw WL_WS=/home/user/rvws python3 record.py reverify > ~/rv.log 2>&1; tar czf /tmp/rv-out.tgz raw/*/replay_verify.json; tail -3 ~/rv.log' | python3 -c "
import sys, json
for l in sys.stdin:
    try: j = json.loads(l)
    except Exception: continue
    if j.get('type') == 'stdout': print(j['data'], end='')
    elif 'stdout' in j and 'commandId' in j: print(j['stdout'], end='')
"
$B scp $id:/tmp/rv-out.tgz /tmp/rv-out-$id.tgz >/dev/null
tar xzf /tmp/rv-out-$id.tgz -C "$W"
ls "$W"/raw/*/replay_verify.json | wc -l
