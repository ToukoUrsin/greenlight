#!/bin/bash
# gpu/wan/install.sh: stand up wan-serve (Wan 2.2 I2V-A14B full base model by default; lightx2v 4-step only with params fast=true; ComfyUI engine, FastAPI :8000)
# on a fresh Verda GPU machine (Ubuntu 24.04, NVIDIA driver >= 580 for cu130, else set TORCH_INDEX=cu128).
# Run from the box:  bash gpu/wan/install.sh <ip> <name> [--register]
# ~6-9 min on Verda (weights ~71 GB at ~400 MB/s, in parallel with the Python install). Not yet timed on a fresh machine.
# Registers RUNS/gpu/endpoints.d/<name>.json only after /v1/health answers ok:true AND a 480p test shot (full model, 10 steps) renders.
set -euo pipefail
IP="$1"; NAME="$2"; REGISTER="${3:-}"
HERE="$(cd "$(dirname "$0")" && pwd)"
RUNS=${GL_RUNS:-/bulk3/runs/arctichack}
KEY=~/.ssh/verda_render_20260922
SSH="ssh -i $KEY -o StrictHostKeyChecking=accept-new -o ConnectTimeout=15 root@$IP"
SCP="scp -i $KEY -o StrictHostKeyChecking=accept-new"
TORCH_INDEX="${TORCH_INDEX:-cu130}"
T0=$(date +%s)
say() { echo "[$(( $(date +%s) - T0 ))s] $*"; }

$SSH 'mkdir -p /workspace/serve /workspace/loras /workspace/out'
$SCP "$HERE/server.py" "$HERE/contact.sh" "$HERE/remote_setup.sh" "$HERE/start.sh" "$HERE/selftest.sh" "root@$IP:/workspace/serve/"
$SCP "$HERE/comfy_nodes/gl_nodes.py" "root@$IP:/workspace/serve/gl_nodes.py"
$SCP "$RUNS/env/gpu_token" "root@$IP:/workspace/serve/gpu_token"
# our own LoRAs travel with the service (one file serves both experts)
for f in "$RUNS"/learn/wan-round*/lora/gl-wan-v*.safetensors; do
  [ -f "$f" ] && $SCP "$f" "root@$IP:/workspace/loras/$(basename "$f")" && say "lora $(basename "$f")"
done
say "remote setup"
$SSH "set -o pipefail; chmod 600 /workspace/serve/gpu_token; echo $NAME > /workspace/serve/name; TORCH_INDEX=$TORCH_INDEX bash /workspace/serve/remote_setup.sh 2>&1 | tee /workspace/serve/install.log | grep -E '^(STEP|DONE|ERR)'" \
  || { echo "ERR remote_setup failed: ssh root@$IP tail -50 /workspace/serve/install.log"; exit 1; }
# SageAttention 2.2 (built on arctic-video for sm_120 + torch cu130): ~25% faster at 720p, frames near identical.
# Only for RTX PRO 6000 / RTX 50 class GPUs (compute capability 12.0); other GPUs run plain PyTorch attention.
WHEEL=$RUNS/gpu/wheels/sageattention-2.2.0-cu130-sm120-cp312-linux_x86_64.whl
CC=$($SSH "nvidia-smi --query-gpu=compute_cap --format=csv,noheader" | head -1)
if [ "$CC" = "12.0" ] && [ -f "$WHEEL" ] && [ "$TORCH_INDEX" = "cu130" ]; then
  $SCP "$WHEEL" "root@$IP:/tmp/sageattention-2.2.0-cp312-cp312-linux_x86_64.whl"
  if $SSH 'export PATH=/root/.local/bin:$PATH; uv pip install -q --python /workspace/ComfyUI/.venv/bin/python /tmp/sageattention-2.2.0-cp312-cp312-linux_x86_64.whl && /workspace/ComfyUI/.venv/bin/python -c "import sageattention"'; then
    $SSH 'echo --use-sage-attention > /workspace/serve/comfy_flags'; say "sageattention on"
  else
    $SSH 'rm -f /workspace/serve/comfy_flags'; say "sageattention wheel failed; plain attention (about 30% slower)"
  fi
else
  $SSH 'rm -f /workspace/serve/comfy_flags'; say "GPU compute capability $CC: no sageattention wheel, plain attention"
fi
# survive a reboot
$SSH '(crontab -l 2>/dev/null | grep -v /workspace/serve/start.sh; echo "@reboot sleep 20 && bash /workspace/serve/start.sh >> /workspace/serve/boot.log 2>&1") | crontab -'
$SSH 'bash /workspace/serve/start.sh'
OK=""
for i in $(seq 1 60); do
  if curl -sf -m 5 "http://$IP:8000/v1/health" | grep -q '"ok":true'; then OK=1; break; fi; sleep 3
done
[ -n "$OK" ] || { echo "ERR health never ok: ssh root@$IP tail -50 /workspace/serve/comfy.log"; exit 1; }
say "healthy; test shot (first one loads the models, ~2 min)"
$SSH 'bash /workspace/serve/selftest.sh' || { echo "ERR test shot failed"; exit 1; }
say "test shot ok"
curl -s -m 5 "http://$IP:8000/v1/health"; echo
if [ "$REGISTER" = "--register" ]; then
  GPU=$($SSH "nvidia-smi --query-gpu=name --format=csv,noheader" | head -1)
  USD=$(python3 -c "import json,sys;m=[x for x in json.load(open('$RUNS/gpu/machines.json')) if x['name']=='$NAME'];print(m[0]['usd_per_h'] if m else 0)" 2>/dev/null || echo 0)
  printf '{"url":"http://%s:8000","name":"%s","engine":"wan","modes":["i2v"],"gpu":"%s","usd_per_h":%s,"aspects":["9:16","16:9","1:1","4:5"],"qualities":["480p","576p","720p"],"default_quality":"720p","default_mode":"full","max_seconds":5}\n' "$IP" "$NAME" "$GPU" "$USD" > "$RUNS/gpu/endpoints.d/$NAME.json"
  say "registered $RUNS/gpu/endpoints.d/$NAME.json"
fi
say "done"
