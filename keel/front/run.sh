#!/usr/bin/env bash
# front/run.sh : start keel-front on THIS machine (run on a keeld sandbox, as a user with sudo).
#   KEEL_BACKENDS=http://127.0.0.1:8780[,http://[ip6]:8780,...]  PORT=8790  bash run.sh
# The keeld on this machine must be listed as 127.0.0.1 (or set KEEL_LOCAL=<index>): only its sessions get native/memo answers,
# sessions pinned to other machines are proxied unchanged. Affinity = sha256(session) mod N, same order as memo/front.py.
set -euo pipefail
HERE=$(cd "$(dirname "$0")" && pwd)
BIN=$HERE/target/release/keel-front
[ -x $BIN ] || (cd $HERE && cargo build --release 2>&1 | tail -2)
PORT=${PORT:-8790}
sudo fuser -k -n tcp $PORT 2>/dev/null || true
sleep 0.3
sudo bash -c "ulimit -n 1000000; KEEL_BACKENDS=${KEEL_BACKENDS:-http://127.0.0.1:8780} KEEL_LOCAL=${KEEL_LOCAL:-auto} PORT=$PORT KEEL_FRONT_NATIVE=${KEEL_FRONT_NATIVE:-1} KEEL_FRONT_MEMO=${KEEL_FRONT_MEMO:-1} KEEL_FRONT_DEDUPE=${KEEL_FRONT_DEDUPE:-1} nohup $BIN >> /var/keel/front.log 2>&1 &"
sleep 0.5; curl -s localhost:$PORT/health; echo
