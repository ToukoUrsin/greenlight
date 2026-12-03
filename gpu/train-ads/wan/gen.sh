#!/usr/bin/env bash
# Batch Wan 2.2 I2V-A14B generation (lightx2v 4-step LoRAs, CFG off), GPU 3. Copied from gpu/train-wan/remote/gen.sh.
# usage: [FP8=1] gen.sh PROMPTS_FILE OUT_DIR [extra LoRA] [mult]   (the extra LoRA goes on both experts)
# fp16 weights by default: on this Blackwell card fp8_scaled sampling ran at ~20 s/step (480x832x49), fp16 is faster and fits in 96 GB.
set -euo pipefail
export CUDA_VISIBLE_DEVICES=3
P=$1; O=$2; X=${3:-}; XM=${4:-1.0}
M=/workspace/wan/models
mkdir -p "$O"
LOW=( $M/light_musubi/light_low.safetensors ); HIGH=( $M/light_musubi/light_high.safetensors ); ML=( 1.0 ); MH=( 1.0 )
if [ -n "$X" ]; then LOW+=( "$X" ); ML+=( "$XM" ); HIGH+=( "$X" ); MH+=( "$XM" ); fi
Q=""; [ "${FP8:-0}" = 1 ] && Q="--fp8 --fp8_scaled"
cd /workspace/wan/musubi-tuner
t0=$(date +%s)
.venv/bin/python src/musubi_tuner/wan_generate_video.py --task i2v-A14B \
  --dit $M/wan22/split_files/diffusion_models/wan2.2_i2v_low_noise_14B_fp16.safetensors \
  --dit_high_noise $M/wan22/split_files/diffusion_models/wan2.2_i2v_high_noise_14B_fp16.safetensors \
  --vae $M/wan21/Wan2.1_VAE.pth --t5 $M/wan21/models_t5_umt5-xxl-enc-bf16.pth \
  --lora_weight "${LOW[@]}" --lora_multiplier "${ML[@]}" \
  --lora_weight_high_noise "${HIGH[@]}" --lora_multiplier_high_noise "${MH[@]}" \
  $Q --attn_mode sdpa \
  --video_size 832 480 --video_length 49 --fps 16 --infer_steps 4 --flow_shift 5.0 --sample_solver vanilla \
  --guidance_scale 1.0 --guidance_scale_high_noise 1.0 --cfg_skip_mode early --cfg_apply_ratio 0.0 \
  --from_file "$P" --save_path "$O" --output_type video
t1=$(date +%s)
echo "{\"gen_s\": $((t1-t0)), \"lora\": \"$X\", \"mult\": \"$XM\"}" > "$O/gen_times.json"
echo GEN_DONE
