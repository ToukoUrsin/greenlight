#!/bin/bash
# One-time: sandbox from keel-base -> guest image -> extras drive -> idle template snapshot. ~3 min, 1 start.
set -e
HERE="$(cd "$(dirname "$0")" && pwd)"
if [ ! -s "$HERE/.sandbox" ]; then
  (cd /tmp && /home/ubuntu/.ascii/bin/boat --no-update new --no-env --type xlarge --ttl 14400 --name res-dev --from keel-base --json) | grep -o '"id":"bx_[a-z0-9]*"' | head -1 | cut -d'"' -f4 > "$HERE/.sandbox"
fi
. "$HERE/lib.sh"
bx 'sudo chmod 666 /dev/kvm; mkdir -p ~/res/src'
push
bx 'cd ~/res && bash src/build-image.sh 2>&1 | tail -3 && python3 src/keelres.py build-agent && python3 src/keelres.py boot'
