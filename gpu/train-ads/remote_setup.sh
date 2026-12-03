#!/usr/bin/env bash
# Runs ON a fresh Verda GPU machine (Ubuntu 24.04 cuda image). Idempotent. Same layout as the ltx-train machines
# (/workspace/LTX-2, /workspace/models/ltx-2.3, /workspace/models/gemma3, /workspace/gl) so gpu/train-ltx scripts run unchanged.
#   bash /workspace/ads/remote_setup.sh [scrape]     # 'scrape' also installs Playwright + Chromium for the ad library reader
set -euo pipefail
export PATH=/root/.local/bin:$PATH DEBIAN_FRONTEND=noninteractive HF_XET_HIGH_PERFORMANCE=1
W=/workspace; mkdir -p $W/{models,loras,logs,gl,ads,data,runs,out}
t0=$(date +%s); say() { echo "[$(( $(date +%s) - t0 ))s] $*"; }
(apt-get update -qq && apt-get install -y -qq tmux ffmpeg git python3-dev build-essential rsync curl jq aria2) > $W/logs/apt.log 2>&1
command -v uv >/dev/null || (curl -LsSf https://astral.sh/uv/install.sh | sh > /dev/null 2>&1)
say "apt + uv ok"
dl() { HF_TOKEN="$(cat /root/.hf_token)" uv tool run --quiet --from huggingface_hub hf download "$@" > /dev/null 2>> $W/logs/download.log; }
pids=()
M=$W/models/ltx-2.3
[ -f $M/ltx-2.3-22b-dev.safetensors ] || { dl Lightricks/LTX-2.3 ltx-2.3-22b-dev.safetensors --local-dir $M & pids+=($!); }
[ -f $M/ltx-2.3-22b-distilled-1.1.safetensors ] || { dl Lightricks/LTX-2.3 ltx-2.3-22b-distilled-1.1.safetensors --local-dir $M & pids+=($!); }
[ -f $M/ltx-2.3-spatial-upscaler-x2-1.1.safetensors ] || { dl Lightricks/LTX-2.3 ltx-2.3-spatial-upscaler-x2-1.1.safetensors --local-dir $M & pids+=($!); }
[ -f $W/models/gemma3/model-00005-of-00005.safetensors ] || { dl google/gemma-3-12b-it-qat-q4_0-unquantized --local-dir $W/models/gemma3 & pids+=($!); }
cd $W; [ -d LTX-2 ] || git clone -q https://github.com/Lightricks/LTX-2
cd LTX-2; [ -n "${LTX_COMMIT:-}" ] && git checkout -q "$LTX_COMMIT"
[ -x .venv/bin/python ] || uv sync > $W/logs/uvsync.log 2>&1
uv pip install -q --python .venv/bin/python matplotlib scikit-learn "scenedetect[opencv-headless]" open_clip_torch >> $W/logs/uvsync.log 2>&1 || true
say "python env ok ($(git rev-parse --short HEAD))"
if [ "${1:-}" = scrape ]; then
  uv venv -q $W/scrape-venv 2>/dev/null || true
  uv pip install -q --python $W/scrape-venv/bin/python playwright >> $W/logs/uvsync.log 2>&1
  $W/scrape-venv/bin/python -m playwright install --with-deps chromium >> $W/logs/playwright.log 2>&1
  say "playwright ok"
fi
fail=0; for p in "${pids[@]:-}"; do [ -z "$p" ] || wait "$p" || fail=1; done
[ $fail = 0 ] || { echo "DOWNLOAD FAILED"; tail -5 $W/logs/download.log; exit 3; }
say "weights ok: $(du -sh $W/models | cut -f1)"
echo SETUP_DONE
