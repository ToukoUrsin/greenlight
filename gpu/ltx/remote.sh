#!/usr/bin/env bash
# Runs ON the GPU machine (install.sh copies it there and calls it). Idempotent: a second run only restarts the server.
#   LTX_VERSION=2.3|2.5  GL_NAME=arctic-ltx1  bash /workspace/gl-ltx/remote.sh [setup|start|all]
set -euo pipefail
STEP="${1:-all}"
VER="${LTX_VERSION:-2.3}"
NAME="${GL_NAME:-$(hostname)}"
W="${GL_ROOT:-/workspace}"   # GL_ROOT is only for testing the setup step in an empty directory
PORT="${GL_PORT:-8000}"      # a second model on the same GPU runs as its own service on another port (tmux srv$PORT)
SESSION=srv; [ "$PORT" = 8000 ] || SESSION="srv$PORT"
export PATH=/root/.local/bin:$PATH DEBIAN_FRONTEND=noninteractive HF_XET_HIGH_PERFORMANCE=1
mkdir -p $W/{models,loras,logs,jobs,src,tmp}
t0=$(date +%s); say() { echo "[$(( $(date +%s) - t0 ))s] $*"; }

setup() {
  # 1. system packages (python3-dev + build-essential: triton compiles a small CUDA helper at first run)
  if ! command -v ffmpeg >/dev/null || ! command -v tmux >/dev/null || [ ! -e /usr/include/python3*/Python.h ]; then
    (apt-get update -qq && apt-get install -y -qq tmux ffmpeg git python3-dev build-essential rsync curl) > $W/logs/apt.log 2>&1
  fi
  command -v uv >/dev/null || (curl -LsSf https://astral.sh/uv/install.sh | sh > /dev/null 2>&1)
  say "apt + uv ok"

  # 2. weights in the background while the Python env builds (token read from /root/.hf_token, never echoed)
  dl() { HF_TOKEN="$(cat /root/.hf_token)" uv tool run --quiet --from huggingface_hub hf download "$@" > /dev/null 2>> $W/logs/download.log; }
  pids=()
  if [ "$VER" = "2.5" ]; then
    M=$W/models/ltx-2.5
    [ -f $M/diffusion_models/ltx-2.5-22b-distilled-transformer-bf16.safetensors ] || { dl Lightricks/LTX-2.5 diffusion_models/ltx-2.5-22b-distilled-transformer-bf16.safetensors --local-dir $M & pids+=($!); }
    [ -f $M/text_encoders/gemma4-12b-with-proj-ltx-2.5-bf16.safetensors ] || { dl Lightricks/LTX-2.5 text_encoders/gemma4-12b-with-proj-ltx-2.5-bf16.safetensors --local-dir $M & pids+=($!); }
    [ -f $M/vae/ltx-2.5-audio-vae-bf16.safetensors ] || { dl Lightricks/LTX-2.5 vae/ltx-2.5-video-vae-bf16.safetensors vae/ltx-2.5-audio-vae-bf16.safetensors latent_upscale_models/ltx-2.5-latent-spatial-upscaler-x2-bf16-1.0.safetensors --local-dir $M & pids+=($!); }
    # the control LoRA for 2.5 is its own gated repo: without it the service runs i2v and t2v only (control stays on 2.3)
    [ -f $W/models/ic-layout/ltx-2.5-22b-ic-lora-layout-to-render-1.0.safetensors ] || dl Lightricks/LTX-2.5-22b-IC-LoRA-Layout-To-Render ltx-2.5-22b-ic-lora-layout-to-render-1.0.safetensors --local-dir $W/models/ic-layout || say "no access to LTX-2.5 Layout-To-Render yet (gated): control mode off for 2.5"
    # product reference sheet IC-LoRA for 2.5 (its own gated repo; mode `ingredients`): optional, the service runs without it
    [ -f $W/models/ic-ingredients-2.5/ltx-2.5-22b-ic-lora-ingredients-0.9.safetensors ] || dl Lightricks/LTX-2.5-22b-IC-LoRA-Ingredients ltx-2.5-22b-ic-lora-ingredients-0.9.safetensors --local-dir $W/models/ic-ingredients-2.5 || say "no LTX-2.5 Ingredients LoRA (gated): ingredients mode off"
  else
    M=$W/models/ltx-2.3
    [ -f $M/ltx-2.3-22b-distilled-1.1.safetensors ] || { dl Lightricks/LTX-2.3 ltx-2.3-22b-distilled-1.1.safetensors --local-dir $M & pids+=($!); }
    [ -f $M/ltx-2.3-spatial-upscaler-x2-1.1.safetensors ] || { dl Lightricks/LTX-2.3 ltx-2.3-spatial-upscaler-x2-1.1.safetensors --local-dir $M & pids+=($!); }
    [ -f $W/models/gemma3/model-00005-of-00005.safetensors ] || { dl google/gemma-3-12b-it-qat-q4_0-unquantized --local-dir $W/models/gemma3 & pids+=($!); }
    [ -f $W/models/ic-union/ltx-2.3-22b-ic-lora-union-control-ref0.5.safetensors ] || { dl Lightricks/LTX-2.3-22b-IC-LoRA-Union-Control ltx-2.3-22b-ic-lora-union-control-ref0.5.safetensors --local-dir $W/models/ic-union & pids+=($!); }
  fi

  # 3. LTX-2 code (Apache-2.0) + its env, plus what the service adds
  cd $W/src
  [ -d LTX-2 ] || git clone -q https://github.com/Lightricks/LTX-2
  cd LTX-2
  [ -n "${LTX_COMMIT:-}" ] && git checkout -q "$LTX_COMMIT"
  [ -x .venv/bin/python ] || uv sync --extra natten > $W/logs/uvsync.log 2>&1
  .venv/bin/python -c "import fastapi, uvicorn, multipart, spandrel, rembg" 2>/dev/null || \
    uv pip install -q --python .venv/bin/python fastapi uvicorn python-multipart spandrel "rembg[cpu]" >> $W/logs/uvsync.log 2>&1
  say "python env ok ($(git rev-parse --short HEAD))"

  fail=0; for p in "${pids[@]:-}"; do [ -z "$p" ] || wait "$p" || fail=1; done
  [ $fail = 0 ] || { echo "DOWNLOAD FAILED (gated repo? see $W/logs/download.log)"; tail -5 $W/logs/download.log; exit 3; }
  say "weights ok: $(du -sh $W/models | cut -f1)"
}

start() {
  [ -s /root/.gpu_token ] || { echo "missing /root/.gpu_token"; exit 4; }
  # other lanes are calling: never cut a running shot. Wait until the queue is empty (up to 3 min), then restart.
  for i in $(seq 1 90); do
    h=$(curl -sf -m 2 localhost:$PORT/v1/health || true); [ -z "$h" ] && break
    echo "$h" | python3 -c 'import sys,json; h=json.load(sys.stdin); sys.exit(0 if not h.get("busy") and not h.get("queue") else 1)' && break
    sleep 2
  done
  tmux kill-session -t $SESSION 2>/dev/null || true
  cd $W/gl-ltx
  tmux new -d -s $SESSION "${CUDA_VISIBLE_DEVICES:+CUDA_VISIBLE_DEVICES=$CUDA_VISIBLE_DEVICES }${GL_JOBS:+GL_JOBS=$GL_JOBS }GL_RESTORE_UNTAGGED=${GL_RESTORE_UNTAGGED:-0} GL_NAME=$NAME GL_PORT=$PORT LTX_VERSION=$VER LTX_RETAIN=${LTX_RETAIN:-1} LTX_OFFLOAD=${LTX_OFFLOAD:-none} GL_MODES=${GL_MODES:-} PYTHONUNBUFFERED=1 $W/src/LTX-2/.venv/bin/python -m uvicorn ${GL_APP:-server}:app --host 0.0.0.0 --port $PORT >> $W/logs/server$([ "$PORT" = 8000 ] || echo $PORT).log 2>&1"
  for i in $(seq 1 60); do curl -sf -m 2 localhost:$PORT/v1/health > /dev/null && break; sleep 1; done
  curl -sf -m 3 localhost:$PORT/v1/health || { echo "server did not come up"; tail -20 $W/logs/server.log; exit 5; }
  echo
  if [ "${WARM:-1}" = "1" ]; then   # load both pipelines once (t2v/i2v and control) so the first real shot is fast
    A="Authorization: Bearer $(cat /root/.gpu_token)"
    ffmpeg -y -loglevel error -f lavfi -i "color=c=gray:s=512x1024:r=24:d=1.1" -pix_fmt yuv420p $W/tmp/warm_depth.mp4
    warm() {
      id=$(curl -sf -H "$A" "$@" localhost:$PORT/v1/shots | python3 -c 'import sys,json;print(json.load(sys.stdin)["id"])')
      for i in $(seq 1 120); do s=$(curl -sf -H "$A" localhost:$PORT/v1/shots/$id | python3 -c 'import sys,json;print(json.load(sys.stdin)["status"])'); [ "$s" = done ] && break; [ "$s" = failed ] && { echo "warm-up shot failed"; tail -30 $W/logs/server.log; exit 6; }; sleep 1; done
    }
    if curl -sf -m 3 localhost:$PORT/v1/health | grep -q '"t2v"'; then
      warm -F 'params={"mode":"t2v","prompt":"A ceramic cup of coffee on a wooden table, soft daylight, slow push-in.","seconds":1,"res":"540p"}'
    fi
    if curl -sf -m 3 localhost:$PORT/v1/health | grep -q '"control"'; then
      warm -F 'params={"mode":"control","prompt":"A ceramic cup of coffee on a wooden table, soft daylight, slow push-in.","seconds":1,"res":"540p"}' -F "depth_video=@$W/tmp/warm_depth.mp4"
    fi
    say "warm-up shots: $s"
  fi
  say "serving as $NAME (LTX $VER) on :$PORT"
}

case "$STEP" in setup) setup;; start) start;; all) setup; start;; *) echo "usage: remote.sh [setup|start|all]"; exit 2;; esac
