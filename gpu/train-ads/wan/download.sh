#!/usr/bin/env bash
# Weights for arctic-ads4 /workspace/wan/models (parallel to uv sync). HF token from /root/.hf_token (never on a command line).
set -euxo pipefail
export PATH="$HOME/.local/bin:$PATH"
M=/workspace/wan/models; mkdir -p $M
export HF_TOKEN=$(cat /root/.hf_token) HF_HUB_ENABLE_HF_TRANSFER=1
HF="uvx --from huggingface_hub[cli,hf_transfer] hf"
( $HF download Wan-AI/Wan2.1-I2V-14B-720P models_t5_umt5-xxl-enc-bf16.pth Wan2.1_VAE.pth --local-dir $M/wan21 ) &
( $HF download Comfy-Org/Wan_2.2_ComfyUI_Repackaged split_files/diffusion_models/wan2.2_i2v_high_noise_14B_fp16.safetensors --local-dir $M/wan22 ) &
( $HF download Comfy-Org/Wan_2.2_ComfyUI_Repackaged split_files/diffusion_models/wan2.2_i2v_low_noise_14B_fp16.safetensors --local-dir $M/wan22 ) &
( $HF download lightx2v/Wan2.2-Lightning --include 'Wan2.2-I2V-A14B-4steps-lora-rank64-Seko-V1/*.safetensors' --local-dir $M/light ) &
wait
ls -laR $M | grep -E 'pth|safetensors'
echo DL_DONE
