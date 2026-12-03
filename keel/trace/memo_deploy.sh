#!/bin/bash
# memo_deploy.sh [hashcache-file|none] : start memo's keeld, patched by memo_patch.py to trace with keel-trace, on THIS sandbox.
# Local only (127.0.0.1:8780 is not hosted), own random token in /var/keel/token. Mirrors memo/deploy.sh.
set -euo pipefail
cd "$(dirname "$0")"
HC=${1:-none}
sudo mkdir -p /var/keel; sudo chown user:user /var/keel
[ -d /var/keel/base ] || cp -a /home/user/excalidraw /var/keel/base
[ -s /var/keel/token.local ] || head -c 16 /dev/urandom | xxd -p > /var/keel/token.local
sudo install -m 600 -o root /var/keel/token.local /var/keel/token
cp ref/lintshim.js /var/keel/; install -m 755 ref/eslint-shim.sh /var/keel/eslint-shim.sh
mkdir -p build/memo; cp ref/*.py build/memo/; cp keeltrace.py keelhash.py build/memo/
python3 memo_patch.py ref/keeld.py build/memo/keeld.py
sudo ./keel-trace-bin --load >/dev/null
sudo pkill -f "memo/keeld[.]py" || true; sleep 0.5
sudo find /var/keel -maxdepth 1 -name "*.jsonl" -delete      # empty memo store: hits measured afterwards can only come from this run
E="KEEL_NO_LINTSPLIT=1 KEEL_TRACE_BIN=$PWD/keel-trace-bin"; [ "$HC" != none ] && E="$E KEEL_HASHCACHE=$HC"
sudo bash -c "$E nohup python3 $PWD/build/memo/keeld.py >> /var/keel/keeld.log 2>&1 &"
for i in $(seq 50); do curl -s -m 1 localhost:8780/health >/dev/null 2>&1 && break; sleep 0.2; done
curl -s localhost:8780/health; echo
