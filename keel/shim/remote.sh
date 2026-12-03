#!/bin/bash
# shim/remote.sh deploy|rollback  (run ON the keeld machine by shim/deploy.sh / shim/rollback.sh; files in /var/keel/shim-src)
set -euo pipefail
ACT=$1; SRC=/var/keel/shim-src; KD=/home/user/memo/keeld.py; ORIG=/home/user/memo/keeld.py.pre-shim
PID=$(pgrep -f "^python3 /home/user/memo/keeld[.]py" | head -1 || true)
# the running keeld's own KEEL_* environment (KEEL_PUBLIC_URL, tracer switches, ...), minus KEEL_SHIMS
KENV=""
if [ -n "$PID" ]; then KENV=$(sudo cat /proc/$PID/environ | tr '\0' '\n' | { grep -E '^KEEL_[A-Z_]+=' || true; } | { grep -v '^KEEL_SHIMS=' || true; } | sed "s/'/'\\\\''/g; s/=\(.*\)$/='\1'/" | tr '\n' ' '); fi
[ -n "$KENV" ] || KENV="KEEL_PUBLIC_URL='http://[$(ip -6 addr show scope global | grep -o "2[0-9a-f:]*::[0-9a-f]*" | head -1)]:8780'"
restart(){ # $1 = extra env
  sudo pkill -f "^python3 /home/user/memo/keeld[.]py" || true; sleep 0.3
  sudo bash -c "$KENV $1 nohup python3 $KD >> /var/keel/keeld.log 2>&1 &"
  for i in $(seq 120); do curl -s -m 2 localhost:8780/health >/dev/null && break; sleep 0.5; done
  curl -s -m 2 localhost:8780/health; echo
}
if [ "$ACT" = deploy ]; then
  python3 $SRC/install.py
  if grep -q KEEL_SHIMS $KD && [ ! -f $ORIG ]; then
    echo "keeld.py already contains the shim code (folded in upstream): not patched, only restarted with KEEL_SHIMS=1"
  else
    grep -q KEEL_SHIMS $KD || cp $KD $ORIG       # $ORIG = keeld.py as it was before the first deploy (a newer unpatched keeld.py replaces it)
    python3 $SRC/keeld_patch.py $ORIG $KD.shim-new
    python3 -c 'import ast,sys; ast.parse(open(sys.argv[1]).read())' $KD.shim-new
    mv $KD.shim-new $KD
  fi
  restart "KEEL_SHIMS=1"
  # smoke test through the Exec API of THIS machine: one typecheck line in a pipe, must be answered by the tsc drop-in
  T=$(sudo cat /var/keel/token)
  curl -s -m 120 -X POST -H "Authorization: Bearer $T" -H 'Content-Type: application/json' \
    -d '{"session":"shim-smoke","cmd":"pnpm test:typecheck 2>&1 | tail -3; echo \"tc=${PIPESTATUS[0]}\"","cwd":".","delta":{},"timeout_s":100}' localhost:8780/exec \
    | python3 -c 'import json,sys; o=json.load(sys.stdin); print("smoke: exit=%s how=%s %.1fs shim=%s\n%s" % (o["exit"], o["how"], o["ms"]/1000, json.dumps((o.get("detail") or {}).get("shim")), o["stdout"][-200:]))'
else
  [ -f $ORIG ] || { echo "no $ORIG: nothing to roll back"; exit 1; }
  cp $ORIG $KD
  restart ""
  rm -rf /var/keel/shims
  echo "rolled back: keeld.py restored, KEEL_SHIMS off, /var/keel/shims removed"
fi
