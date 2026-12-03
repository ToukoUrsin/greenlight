#!/usr/bin/env bash
# Wan 2.2 I2V-A14B LoRA on arctic-ads4, GPU 3 only (GPUs 0-2 belong to the LTX runs). Copied from the wan-train lane's
# gpu/train-wan/remote/train.sh; changes: video_jsonl dataset of real ad clips (24 fps -> 16 fps via source_fps),
# frame_extraction full (up to 33 frames = 2 s), 9:16 bucket at about 368x640 (the lane's area),
# /workspace/wan paths; latents pre-cached by precache.sh in /workspace/wan/pool/cache are hard-linked in first.
# usage: train.sh NAME DS.jsonl STEPS [RANK] [LR] [SAVE_EVERY] [W] [H] [MAXF]
set -euo pipefail
export CUDA_VISIBLE_DEVICES=3
NAME=$1; DS=$2; STEPS=$3; RANK=${4:-32}; LR=${5:-1e-4}; SAVE=${6:-50}; RW=${7:-368}; RH=${8:-640}; MAXF=${9:-33}
W=/workspace/wan; M=$W/models; T=$W/train/$NAME; PY=$W/musubi-tuner/.venv/bin/python
LOW=$M/wan22/split_files/diffusion_models/wan2.2_i2v_low_noise_14B_fp16.safetensors
HIGH=$M/wan22/split_files/diffusion_models/wan2.2_i2v_high_noise_14B_fp16.safetensors
mkdir -p $T/cache $T/out $T/logs
cp $DS $T/dataset.jsonl
POOL=$W/pool/cache
if [ -d $POOL ]; then
  $PY - $T/dataset.jsonl $POOL $T/cache <<'PYEOF'
import json, os, sys
ds, pool, cache = sys.argv[1:4]
want = {os.path.splitext(os.path.basename(json.loads(l)["video_path"]))[0] for l in open(ds) if l.strip()}
n = 0
for f in os.listdir(pool):
    if f.endswith("_wan.safetensors") and f.rsplit("_", 3)[0] in want and not os.path.exists(os.path.join(cache, f)):
        os.link(os.path.join(pool, f), os.path.join(cache, f)); n += 1
print("linked from pool:", n, "of", len(want))
PYEOF
fi
cat > $T/dataset.toml <<EOF
[general]
resolution = [$RW, $RH]
batch_size = 1
enable_bucket = true
bucket_no_upscale = false

[[datasets]]
video_jsonl_file = "$T/dataset.jsonl"
cache_directory = "$T/cache"
frame_extraction = "full"
max_frames = $MAXF
source_fps = 24.0
num_repeats = 1
EOF
cd $W/musubi-tuner
t0=$(date +%s)
$PY src/musubi_tuner/wan_cache_latents.py --dataset_config $T/dataset.toml --vae $M/wan21/Wan2.1_VAE.pth --i2v --skip_existing --num_workers 8
$PY src/musubi_tuner/wan_cache_text_encoder_outputs.py --dataset_config $T/dataset.toml --t5 $M/wan21/models_t5_umt5-xxl-enc-bf16.pth --batch_size 16 --skip_existing
t1=$(date +%s)
echo "{\"cache_s\": $((t1-t0))}" > $T/cache_times.json
.venv/bin/accelerate launch --num_cpu_threads_per_process 1 --mixed_precision fp16 src/musubi_tuner/wan_train_network.py \
  --task i2v-A14B --dit $LOW --dit_high_noise $HIGH --timestep_boundary 900 \
  --dataset_config $T/dataset.toml --sdpa --mixed_precision fp16 --fp8_base --fp8_scaled \
  --optimizer_type adamw8bit --learning_rate $LR --gradient_checkpointing \
  --max_data_loader_n_workers 2 --persistent_data_loader_workers \
  --network_module networks.lora_wan --network_dim $RANK --network_alpha $((RANK/2)) \
  --timestep_sampling shift --discrete_flow_shift 5.0 \
  --max_train_steps $STEPS --save_every_n_steps $SAVE --seed 42 \
  --log_with tensorboard --logging_dir $T/logs \
  --output_dir $T/out --output_name $NAME
t2=$(date +%s)
echo "{\"cache_s\": $((t1-t0)), \"train_s\": $((t2-t1)), \"steps\": $STEPS, \"rank\": $RANK, \"lr\": \"$LR\", \"clips\": $(grep -c . $T/dataset.jsonl), \"started\": $t0, \"ended\": $t2}" > $T/times.json
echo TRAIN_DONE
