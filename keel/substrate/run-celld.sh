#!/bin/bash
# start celld on this sandbox (idempotent). usage: bash run-celld.sh  ; log: ~/keel/celld.log
# Template guests boot with "no5lvl nopcid" by default (CELLD_BOOT_ARGS in celld.py) so a template restores on other EPYC models.
HERE=$(cd "$(dirname "$0")" && pwd)
[ -f ~/.keel-token ] || { echo "put the bearer token in ~/.keel-token" >&2; exit 1; }
sudo chmod 666 /dev/kvm
pkill -f 'python3 .*celld.py' 2>/dev/null; sleep 0.3
mkdir -p ~/keel
ulimit -n 1048576 2>/dev/null || ulimit -n 65536
nohup setsid python3 "$HERE/celld.py" > ~/keel/celld.log 2>&1 < /dev/null &
for i in $(seq 1 50); do curl -fsS -m 1 http://127.0.0.1:${CELLD_PORT:-7070}/health >/dev/null 2>&1 && { echo "celld up"; exit 0; }; sleep 0.1; done
echo "celld failed to start"; tail -20 ~/keel/celld.log; exit 1
