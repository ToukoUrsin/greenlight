#!/usr/bin/env bash
# gen/deploy.sh <sandbox-id>: deploy memo/keeld.py UNCHANGED on a sandbox whose base is ~/pydantic (not Excalidraw).
# Only env vars differ: KEEL_WS, KEEL_TRACER=seccomp (trace on first run, entry stored at once), KEEL_NO_LINTSPLIT.
# memo/deploy.sh itself cannot be used as is: it copies /home/user/excalidraw and warm/ files (see gen/ASSUMPTIONS in status/gen.md).
set -euo pipefail
ID=$1; BOAT=${BOAT:-/home/ubuntu/.ascii/bin/boat}; HERE=$(cd "$(dirname "$0")" && pwd); K=$HERE/..
cd /tmp; b(){ $BOAT --no-update "$@"; }
b exec $ID --timeout 60 -- bash -lc 'mkdir -p /home/user/memo /home/user/gen' >/dev/null
b scp $K/memo/keeld.py $ID:/home/user/memo/keeld.py >/dev/null
b scp $K/memo/lintsplit.py $ID:/home/user/memo/lintsplit.py >/dev/null   # imported unconditionally by keeld (Excalidraw eslint splitter; unused here)
b scp $K/workload/normalize.py $ID:/home/user/memo/normalize.py >/dev/null
b scp $K/.keel-token $ID:/home/user/gen/token >/dev/null
for f in sessions.py mutate.py; do b scp $HERE/$f $ID:/home/user/gen/$f >/dev/null; done
b exec $ID --timeout 300 -- bash -lc '
set -e
sudo mkdir -p /var/keel; sudo chown user:user /var/keel
[ -d /var/keel/base ] || cp -a /home/user/pydantic /var/keel/base
sudo install -m 600 -o root /home/user/gen/token /var/keel/token
sudo pkill -f "^python3 /home/user/memo/keeld[.]py" || true; sleep 0.3
sudo bash -c "KEEL_WS=/home/user/pydantic KEEL_TRACER=${KEEL_TRACER:-seccomp} KEEL_NO_LINTSPLIT=1 KEEL_NO_PIPE=1 nohup python3 /home/user/memo/keeld.py >> /var/keel/keeld.log 2>&1 &"
sleep 1; curl -s localhost:8780/health; tail -2 /var/keel/keeld.log'
