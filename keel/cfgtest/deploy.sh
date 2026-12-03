#!/bin/bash
# bash cfgtest/deploy.sh <sandbox-id>: config-hash warm processes on a keeld machine (after memo/deploy_fleet.sh).
#  default: installs + starts cfgd (127.0.0.1:7096) and the lint config shim; touches nothing that serves today.
#  KEELD=1 bash cfgtest/deploy.sh <id>: also patches keeld (3 edits, cfgtest/keeld_patch.py), RESTARTS it (sessions dropped)
#  and registers memo-cfg-test (cfgtest/handler.json). Never during a race.
set -euo pipefail
ID=$1; BOAT=${BOAT:-/home/ubuntu/.ascii/bin/boat}; HERE=$(cd "$(dirname "$0")" && pwd)
python3 $HERE/mkpatched.py >/dev/null
tar czf /tmp/cfgtest-pack.tgz -C $HERE cfgd.py coldns.py testd.py vtworker.mjs eslint-cfg-shim lint_fmt.cjs keeld_patch.py install.sh handler.json oracle.py cases.json e2e.py
cd /tmp
$BOAT --no-update exec $ID --timeout 60 -- bash -lc 'mkdir -p /home/user/cfgtest' >/dev/null
$BOAT --no-update scp /tmp/cfgtest-pack.tgz $ID:/home/user/cfgtest/pack.tgz >/dev/null
$BOAT --no-update exec $ID --timeout 300 -- bash -lc "cd /home/user/cfgtest && tar xzf pack.tgz && KEELD=${KEELD:-0} SHIM_ONLY=${SHIM_ONLY:-0} bash install.sh > install.log 2>&1 < /dev/null; cat install.log" | python3 -c "
import sys, json
for l in sys.stdin:
    try: j = json.loads(l)
    except Exception: print(l, end=''); continue
    if isinstance(j, dict) and 'stdout' in j: print(j.get('stdout', '') + j.get('stderr', ''), end='')
"
