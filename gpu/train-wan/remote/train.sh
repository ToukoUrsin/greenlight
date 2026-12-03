#!/usr/bin/env bash
# Wan 2.2 I2V-A14B LoRA training on machine B with musubi-tuner: one LoRA for both experts (high + low noise DiT).
# usage: train.sh NAME DATASET_DIR STEPS [RANK] [LR]
#   DATASET_DIR holds <id>.mp4 + <id>.txt (caption = the prompt that made the clip).
# Writes /workspace/gl/train/NAME/{dataset.toml,cache/,out/NAME*.safetensors,logs/,train.log,times.json}
set -euo pipefail
# never `uv run` here (it re-syncs the venv without --extra cu128)
NAME=$1; DS=$2; STEPS=$3; RANK=${4:-32}; LR=${5:-1e-4}
M=/workspace/models; T=/workspace/gl/train/$NAME; PY=/workspace/musubi-tuner/.venv/bin/python
LOW=$M/wan22/split_files/diffusion_models/wan2.2_i2v_low_noise_14B_fp16.safetensors
HIGH=$M/wan22/split_files/diffusion_models/wan2.2_i2v_high_noise_14B_fp16.safetensors
mkdir -p $T/cache $T/out $T/logs
cat > $T/dataset.toml <<EOF
[general]
resolution = [368, 640]
caption_extension = ".txt"
batch_size = 1
enable_bucket = true
bucket_no_upscale = false

[[datasets]]
video_directory = "$DS"
cache_directory = "$T/cache"
target_frames = [49]
frame_extraction = "head"
num_repeats = 1
EOF
cd /workspace/musubi-tuner
t0=$(date +%s)
if [ "$(ls $T/cache | grep -c _te.safetensors)" -lt "$(ls $DS | grep -c mp4)" ]; then
$PY src/musubi_tuner/wan_cache_latents.py --dataset_config $T/dataset.toml --vae $M/wan21/Wan2.1_VAE.pth --i2v
$PY src/musubi_tuner/wan_cache_text_encoder_outputs.py --dataset_config $T/dataset.toml --t5 $M/wan21/models_t5_umt5-xxl-enc-bf16.pth --batch_size 16
fi
t1=$(date +%s)
.venv/bin/accelerate launch --num_cpu_threads_per_process 1 --mixed_precision fp16 src/musubi_tuner/wan_train_network.py \
  --task i2v-A14B --dit $LOW --dit_high_noise $HIGH --timestep_boundary 900 \
  --dataset_config $T/dataset.toml --sdpa --mixed_precision fp16 --fp8_base --fp8_scaled \
  --optimizer_type adamw8bit --learning_rate $LR --gradient_checkpointing \
  --max_data_loader_n_workers 2 --persistent_data_loader_workers \
  --network_module networks.lora_wan --network_dim $RANK --network_alpha $((RANK/2)) \
  --timestep_sampling shift --discrete_flow_shift 5.0 \
  --max_train_steps $STEPS --save_every_n_steps 50 --seed 42 \
  --log_with tensorboard --logging_dir $T/logs \
  --output_dir $T/out --output_name $NAME
t2=$(date +%s)
echo "{\"cache_s\": $((t1-t0)), \"train_s\": $((t2-t1)), \"steps\": $STEPS, \"rank\": $RANK, \"lr\": \"$LR\"}" > $T/times.json
echo TRAIN_DONE
