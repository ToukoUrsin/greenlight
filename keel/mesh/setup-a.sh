#!/bin/bash
set -x
cd ~
mkdir -p ~/warm && cp ~/tsc_driver.js ~/warm/
[ -f ~/fc/keel-guest.ext4 ] || EXTRA_DIRS="$HOME/warm:warm" bash ~/keel-src/substrate/mk-guest-image.sh
bash ~/keel-src/substrate/run-celld.sh
T=$(cat ~/.keel-token); H="Authorization: Bearer $T"
api(){ curl -s -H "$H" -X POST localhost:7070$1 -d "$2"; echo; }
api /template '{"name":"bench","mem_mib":1024,"vcpus":1,"prewarm":["node -e 1","true"]}' | head -c 600
api /template '{"name":"wtsc","mem_mib":4096,"vcpus":2,"ready_timeout":300,"init":"cd /home/user/excalidraw && REPO=/home/user/excalidraw exec node --max-old-space-size=3072 /warm/tsc_driver.js --stdio"}' | head -c 600
ls -la ~/keel/celld/templates/*/
echo SETUPDONE
