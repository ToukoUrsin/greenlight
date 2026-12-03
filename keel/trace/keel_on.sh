#!/bin/bash
# keel_on.sh [EXTRA_ENV...] : runs ON a keeld sandbox after memo/deploy.sh. Patches /home/user/memo/keeld.py in place
# (original kept as keeld.orig.py; memo's next deploy overwrites it = clean revert), loads the hooks, restarts keeld with the
# environment the running keeld had plus KEEL_TRACER=keel. KEEL_OFF=1 bash keel_on.sh restores the original.
set -euo pipefail
cd /home/user/memo
grep -q KEEL_TRACE_BIN keeld.py || cp keeld.py keeld.orig.py
PID=$(pgrep -f "^python3 /home/user/memo/keeld[.]py" | head -1 || true)
ENVS=$(cat /var/keel/keeld.env 2>/dev/null || true); [ -n "$PID" ] && ENVS=$(sudo cat /proc/$PID/environ | tr '\0' '\n' | grep '^KEEL_' | grep -v '^KEEL_TRACER=\|^KEEL_TRACE_BIN=' | tr '\n' ' ')
echo "$ENVS" > /var/keel/keeld.env
if [ "${KEEL_OFF:-}" = 1 ]; then cp keeld.orig.py keeld.py; EXTRA=""; else
  python3 memo_patch.py keeld.orig.py keeld.py; python3 -c "import ast; ast.parse(open('keeld.py').read())"
  sudo install -m 755 keel-trace-bin /usr/local/bin/keel-trace-bin; sudo /usr/local/bin/keel-trace-bin --load > /dev/null
  EXTRA="KEEL_TRACER=keel KEEL_TRACE_BIN=/usr/local/bin/keel-trace-bin"
fi
sudo pkill -f "^python3 /home/user/memo/keeld[.]py" || true; sleep 0.5
sudo bash -c "env $ENVS $EXTRA $* nohup python3 /home/user/memo/keeld.py >> /var/keel/keeld.log 2>&1 &"
for i in $(seq 100); do curl -s -m 1 localhost:8780/health > /dev/null 2>&1 && break; sleep 0.2; done
curl -s localhost:8780/health; echo
