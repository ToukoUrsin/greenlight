#!/bin/bash
# rewrite/deploy-shim.sh <sandbox-id>: install keel-lint + the eslint drop-in shim on a keel-base machine (keeld box or sandbox).
# Result: /home/user/rwlint/eslint-shim. Bind it over <workspace>/node_modules/.bin/eslint in the call's mount namespace.
set -euo pipefail
ID=$1; BOAT=${BOAT:-/home/ubuntu/.ascii/bin/boat}; HERE=$(cd "$(dirname "$0")" && pwd)
cd /tmp
b(){ $BOAT --no-update "$@"; }
b exec $ID --timeout 60 -- bash -lc 'mkdir -p /home/user/rwdist/bin /home/user/rwdist/results' >/dev/null
for f in bin/keel-lint results/manifest.base.json eslint-shim-install.sh; do b scp $HERE/$f $ID:/home/user/rwdist/$f >/dev/null; done
b exec $ID --timeout 120 -- bash -lc 'bash /home/user/rwdist/eslint-shim-install.sh && cd /home/user/excalidraw && sudo unshare -m --propagation private bash -c "mount --bind /home/user/rwlint/eslint-shim node_modules/.bin/eslint && sudo -u \$SUDO_USER -H bash -lc \"cd /home/user/excalidraw && /usr/bin/time -f %es npx eslint --max-warnings=0 packages/math/src/line.ts; echo exit=\\\$?\""'
