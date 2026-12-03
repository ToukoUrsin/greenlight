#!/usr/bin/env bash
# memo/deploy.sh <sandbox-id> : push keeld to a sandbox (from keel-base), start it, host port 8780. Prints the URL.
set -euo pipefail
ID=$1; BOAT=${BOAT:-/home/ubuntu/.ascii/bin/boat}; HERE=$(cd "$(dirname "$0")" && pwd)
cd /tmp
b(){ $BOAT --no-update "$@"; }
b exec $ID --timeout 60 -- bash -lc 'mkdir -p /home/user/memo' >/dev/null
b exec $ID --timeout 60 -- bash -lc 'mkdir -p /home/user/memowarm' >/dev/null
for f in keeld.py lintsplit.py lintshim.js eslint-shim.sh front.py warm-local.sh handlers-fleet.json; do [ -f $HERE/$f ] && b scp $HERE/$f $ID:/home/user/memo/$f >/dev/null; done
# TRACER=keel: keeld patched by trace/memo_patch.py (eBPF keel-trace inline instead of async strace re-runs)
KENV=""
if [ "${TRACER:-}" = keel ]; then
  python3 $HERE/../trace/memo_patch.py $HERE/keeld.py /tmp/memo-keeld-trace.py >/dev/null
  b scp /tmp/memo-keeld-trace.py $ID:/home/user/memo/keeld.py >/dev/null
  for f in keeltrace.py keelhash.py keel-trace-bin; do b scp $HERE/../trace/$f $ID:/home/user/memo/$f >/dev/null; done
  b exec $ID --timeout 60 -- bash -lc 'sudo install -m 755 /home/user/memo/keel-trace-bin /usr/local/bin/keel-trace-bin && sudo /usr/local/bin/keel-trace-bin --load >/dev/null' >/dev/null
  KENV="KEEL_TRACER=keel KEEL_SHADOW_TRACER=keel KEEL_TRACE_BIN=/usr/local/bin/keel-trace-bin"
fi
for f in tsc_driver.js serve.py frame.py shellcmd.py patterns.py; do b scp $HERE/../warm/$f $ID:/home/user/memowarm/$f >/dev/null; done
b scp $HERE/../workload/normalize.py $ID:/home/user/memo/normalize.py >/dev/null || true
b scp $HERE/../.keel-token $ID:/home/user/memo/token >/dev/null
b exec $ID --timeout 120 -- bash -lc '
set -e
sudo mkdir -p /var/keel; sudo chown user:user /var/keel; sudo ufw allow 8780/tcp >/dev/null 2>&1 || true
[ -d /var/keel/base ] || cp -a /home/user/excalidraw /var/keel/base
sudo install -m 600 -o root /home/user/memo/token /var/keel/token; cp /home/user/memo/lintshim.js /var/keel/; install -m 755 /home/user/memo/eslint-shim.sh /var/keel/eslint-shim.sh; rm -f /home/user/memo/token
sudo pkill -f "^python3 /home/user/memo/keeld[.]py" || true; sleep 0.3
sudo bash -c "'"$KENV"' KEEL_PUBLIC_URL=http://[$(ip -6 addr show scope global | grep -o "2[0-9a-f:]*::[0-9a-f]*" | head -1)]:8780 nohup python3 /home/user/memo/keeld.py >> /var/keel/keeld.log 2>&1 &"
for i in $(seq 120); do curl -s localhost:8780/health && break; sleep 0.5; done' 
b host $ID 8780 --public --json 2>/dev/null | tail -1