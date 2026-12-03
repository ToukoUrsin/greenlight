#!/bin/bash
# native/deploy.sh <sandbox-id> [port=7095] [initial_mode=shadow] [fallback_url=""]
# Copies native/serve.py + rule.py + start.sh + token to the sandbox (keel-base image or a keeld machine), installs tsgo
# (pinned 7.0.0-dev.20260707.2) and starts the handler. Prints the keeld handler entry. Bearer = keel/.keel-token.
set -e
ID=$1; PORT=${2:-7095}; MODE=${3:-shadow}; FB=$4
B=/home/ubuntu/.ascii/bin/boat; D=$(cd "$(dirname "$0")" && pwd); cd /tmp
$B exec --no-update $ID --timeout 60 -- bash -lc "mkdir -p /home/user/native-src" >/dev/null
for f in serve.py rule.py start.sh; do $B scp --no-update $D/$f $ID:/home/user/native-src/ >/dev/null 2>&1; done
$B scp --no-update $D/../.keel-token $ID:/home/user/native-src/.keel-token >/dev/null 2>&1
$B exec --no-update $ID --timeout 300 -- bash /home/user/native-src/start.sh $PORT $MODE $FB
echo
echo "{\"name\":\"native-tsc\",\"pattern\":\"^pnpm test:typecheck$\",\"tool\":\"typecheck\",\"argv\":[],\"url\":\"http://127.0.0.1:$PORT\"}"
