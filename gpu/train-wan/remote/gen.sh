#!/usr/bin/env bash
# Batch Wan 2.2 I2V-A14B generation with musubi-tuner (lightx2v 4-step LoRAs, CFG off).
# usage: gen.sh PROMPTS_FILE OUT_DIR [extra LoRA low] [extra LoRA high] [mult]
set -euo pipefail
export PATH=$HOME/.local/bin:$PATH
# NOTE: never `uv run` here: plain `uv run` re-syncs the venv without --extra cu128 and breaks torch.
P=$1; O=$2; XL=${3:-}; XH=${4:-}; XM=${5:-1.0}
M=/workspace/models
mkdir -p "$O"
LOW=( $M/light_musubi/light_low.safetensors ); HIGH=( $M/light_musubi/light_high.safetensors ); ML=( 1.0 ); MH=( 1.0 )
if [ -n "$XL" ]; then LOW+=( "$XL" ); ML+=( "$XM" ); fi
if [ -n "$XH" ]; then HIGH+=( "$XH" ); MH+=( "$XM" ); fi
cd /workspace/musubi-tuner
.venv/bin/python src/musubi_tuner/wan_generate_video.py --task i2v-A14B \
  --dit $M/wan22/split_files/diffusion_models/wan2.2_i2v_low_noise_14B_fp16.safetensors \
  --dit_high_noise $M/wan22/split_files/diffusion_models/wan2.2_i2v_high_noise_14B_fp16.safetensors \
  --vae $M/wan21/Wan2.1_VAE.pth --t5 $M/wan21/models_t5_umt5-xxl-enc-bf16.pth \
  --lora_weight "${LOW[@]}" --lora_multiplier "${ML[@]}" \
  --lora_weight_high_noise "${HIGH[@]}" --lora_multiplier_high_noise "${MH[@]}" \
  --fp8 --fp8_scaled --attn_mode sdpa \
  --video_size 832 480 --video_length 49 --fps 16 --infer_steps 4 --flow_shift 5.0 --sample_solver vanilla \
  --guidance_scale 1.0 --guidance_scale_high_noise 1.0 --cfg_skip_mode early --cfg_apply_ratio 0.0 \
  --from_file "$P" --save_path "$O" --output_type video
