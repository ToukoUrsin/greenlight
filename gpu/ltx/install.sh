#!/usr/bin/env bash
# Greenlight LTX shot service: fresh GPU machine -> serving. Run from the box:
#   gpu/ltx/install.sh arctic-ltx3 x.x.x.x            # LTX-2.3 (open)
#   LTX_VERSION=2.5 gpu/ltx/install.sh arctic-ltx1 x.x.x.x   # once the HF account has agreed to the LTX-2.5 gate
#   gpu/ltx/install.sh arctic-ltx1 x.x.x.x start # only push code and restart the server
# Tokens go to the machine through stdin only (never on a command line, never in the repo).
set -euo pipefail
NAME="${1:?usage: install.sh NAME IP [all|setup|start]}"; IP="${2:?ip}"; STEP="${3:-all}"
HERE="$(cd "$(dirname "$0")" && pwd)"
RUNS="${GL_RUNS:-/bulk3/runs/arctichack}"
KEY="${GL_SSH_KEY:-$HOME/.ssh/verda_render_20260922}"
VER="${LTX_VERSION:-2.3}"
PORT="${GL_PORT:-8000}"        # a second service on the same machine: GL_PORT=8001 (registered as NAME-25 for LTX 2.5)
EP="$NAME"; [ "$PORT" = 8000 ] || EP="$NAME-${VER/./}"
SSH="ssh -i $KEY -o StrictHostKeyChecking=accept-new -o ConnectTimeout=10 root@$IP"
t0=$(date +%s)

$SSH "mkdir -p /workspace/gl-ltx /workspace/logs"
if [ "$STEP" != "start" ]; then
  GL_SSH="$SSH" hsec exec --only HF_TOKEN -- sh -c 'printf %s "$HF_TOKEN" | $GL_SSH "umask 077; cat > /root/.hf_token"'
fi
$SSH "umask 077; cat > /root/.gpu_token" < "$RUNS/env/gpu_token"
rsync -a --delete --exclude __pycache__ -e "ssh -i $KEY -o StrictHostKeyChecking=accept-new" "$HERE/" "root@$IP:/workspace/gl-ltx/"
$SSH "GL_NAME=$NAME LTX_VERSION=$VER GL_PORT=$PORT GL_MODES=${GL_MODES:-} GL_APP=${GL_APP:-server} LTX_RETAIN=${LTX_RETAIN:-1} LTX_OFFLOAD=${LTX_OFFLOAD:-none} WARM=${WARM:-1} LTX_COMMIT=${LTX_COMMIT:-} GL_RESTORE_UNTAGGED=${GL_RESTORE_UNTAGGED:-0} ${CUDA_VISIBLE_DEVICES:+CUDA_VISIBLE_DEVICES=$CUDA_VISIBLE_DEVICES} ${GL_JOBS:+GL_JOBS=$GL_JOBS} bash /workspace/gl-ltx/remote.sh $STEP"

if [ "$STEP" != "setup" ]; then
  H="$(curl -sf -m 5 "http://$IP:$PORT/v1/health")"
  mkdir -p "$RUNS/gpu/endpoints.d"
  printf '%s' "$H" | python3 -c '
import json, sys
h = json.load(sys.stdin); name, ip, out, machines, port, ep = sys.argv[1:7]
price = next((m.get("usd_per_h") for m in json.load(open(machines)) if m.get("name") == name), None)
json.dump({"url": f"http://{ip}:{port}", "name": ep, "machine": name, "engine": h.get("engine", "ltx"), "version": h.get("version"), "modes": h["modes"], "model": h["model"], "gpu": h["gpu"], "usd_per_h": price}, open(out + ".tmp", "w"))
' "$NAME" "$IP" "$RUNS/gpu/endpoints.d/$EP.json" "$RUNS/gpu/machines.json" "$PORT" "$EP"
  mv "$RUNS/gpu/endpoints.d/$EP.json.tmp" "$RUNS/gpu/endpoints.d/$EP.json"
  echo "registered $RUNS/gpu/endpoints.d/$EP.json: $(cat "$RUNS/gpu/endpoints.d/$EP.json")"
fi
echo "install.sh $STEP done in $(( $(date +%s) - t0 )) s"
