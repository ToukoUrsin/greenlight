#!/bin/bash
# shim/rollback.sh <sandbox-id>: restore keeld.py as it was before shim/deploy.sh, restart keeld without KEEL_SHIMS, remove the drop-ins.
# Restarting keeld drops its sessions (as every keeld restart does). Nothing else on the machine is touched (testd, tsc drivers, front keep running).
set -euo pipefail
ID=$1; BOAT=${BOAT:-/home/ubuntu/.ascii/bin/boat}; HERE=$(cd "$(dirname "$0")" && pwd)
cd /tmp; b(){ $BOAT --no-update "$@"; }
b exec $ID --timeout 60 -- bash -lc 'mkdir -p /var/keel/shim-src' >/dev/null
for f in keeld_patch.py install.py remote.sh; do b scp $HERE/$f $ID:/var/keel/shim-src/$f >/dev/null; done
b exec $ID --timeout 300 -- bash -lc 'bash /var/keel/shim-src/remote.sh rollback' | python3 -c 'import json,sys
o=json.loads(sys.stdin.read().strip().splitlines()[-1]); print(o.get("stdout","") + o.get("stderr","")); sys.exit(o.get("exitCode") or 0)'
