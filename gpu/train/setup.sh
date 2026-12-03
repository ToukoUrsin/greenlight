#!/usr/bin/env bash
# Machine B (arctic-train, A100 80 GB) bootstrap. Idempotent. Run in tmux: bash setup.sh 2>&1 | tee /workspace/setup.log
set -euxo pipefail
export DEBIAN_FRONTEND=noninteractive
mkdir -p /workspace/models /workspace/loras /workspace/gl /workspace/logs
(apt-get update -y && apt-get install -y tmux ffmpeg git curl jq rsync) 
command -v uv >/dev/null || curl -LsSf https://astral.sh/uv/install.sh | sh
export PATH="$HOME/.local/bin:$PATH"
cd /workspace
[ -d musubi-tuner ] || git clone https://github.com/kohya-ss/musubi-tuner
cd musubi-tuner
git rev-parse HEAD > /workspace/musubi.commit
uv sync --extra cu128
export HF_HUB_ENABLE_HF_TRANSFER=0
M=/workspace/models
( uv run hf download Wan-AI/Wan2.1-I2V-14B-720P models_t5_umt5-xxl-enc-bf16.pth Wan2.1_VAE.pth --local-dir $M/wan21 ) &
( uv run hf download Comfy-Org/Wan_2.2_ComfyUI_Repackaged split_files/diffusion_models/wan2.2_i2v_high_noise_14B_fp16.safetensors --local-dir $M/wan22 ) &
( uv run hf download Comfy-Org/Wan_2.2_ComfyUI_Repackaged split_files/diffusion_models/wan2.2_i2v_low_noise_14B_fp16.safetensors --local-dir $M/wan22 ) &
( uv run hf download lightx2v/Wan2.2-Lightning --include 'Wan2.2-I2V-A14B-4steps-lora-rank64-Seko-V1/*.safetensors' --local-dir $M/light ) &
wait
ls -laR $M | grep -E 'pth|safetensors'
echo SETUP_DONE
