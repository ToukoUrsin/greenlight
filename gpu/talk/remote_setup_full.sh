#!/bin/bash
# presenter lane, FULL quality machines (arctic-talk1, arctic-talk2): ComfyUI + every weight the full and the --fast routes need.
# Runs ON the machine. Idempotent. One ComfyUI per GPU (ports 8188, 8189, ...), started by start_all.sh.
set -uo pipefail
export PATH=/root/.local/bin:$PATH DEBIAN_FRONTEND=noninteractive HF_XET_HIGH_PERFORMANCE=1
T=/workspace/talk; M=$T/models
mkdir -p $T $M $T/jobs $T/people
cd $T
command -v uv >/dev/null || curl -LsSf https://astral.sh/uv/install.sh | sh
export PATH=/root/.local/bin:$PATH
command -v ffmpeg >/dev/null || (apt-get update -qq && apt-get install -y -qq ffmpeg >/dev/null)
DRV=$(nvidia-smi --query-gpu=driver_version --format=csv,noheader | head -1 | cut -d. -f1)
IDX=cu128; [ "$DRV" -ge 580 ] && IDX=cu130
echo "STEP weights (background) driver=$DRV idx=$IDX"
dl() { nice -n 10 uvx --from 'huggingface_hub[hf_xet]' hf download "$@" --local-dir $M/$(echo $1 | tr / _) ; }
(
  dl Comfy-Org/Wan_2.1_ComfyUI_repackaged split_files/diffusion_models/wan2.1_i2v_720p_14B_fp16.safetensors &
  dl Comfy-Org/Wan_2.1_ComfyUI_repackaged split_files/diffusion_models/wan2.1_i2v_480p_14B_fp16.safetensors split_files/clip_vision/clip_vision_h.safetensors split_files/model_patches/wan2.1_infiniteTalk_single_fp16.safetensors split_files/text_encoders/umt5_xxl_fp16.safetensors split_files/vae/wan_2.1_vae.safetensors &
  dl Kijai/wav2vec2_safetensors wav2vec2-chinese-base_fp16.safetensors &
  dl Kijai/WanVideo_comfy Lightx2v/lightx2v_I2V_14B_480p_cfg_step_distill_rank64_bf16.safetensors &
  dl Comfy-Org/Z-Image split_files/diffusion_models/z_image_bf16.safetensors split_files/text_encoders/qwen_3_4b.safetensors split_files/vae/ae.safetensors &
  dl Comfy-Org/z_image_turbo split_files/diffusion_models/z_image_turbo_bf16.safetensors &
  wait; echo WEIGHTS_DONE
) > $T/weights.log 2>&1 &
WPID=$!
echo "STEP comfyui"
[ -d ComfyUI ] || git clone -q https://github.com/comfyanonymous/ComfyUI
cd ComfyUI
git checkout -q 9e7bef501473f86a55fa6a2a6b8eb651e0f1ceac 2>/dev/null || echo "commit 9e7bef5 not found, using master"
[ -d .venv ] || uv venv -q --python 3.12 .venv
uv pip install -q --python .venv/bin/python torch torchvision torchaudio --index-url https://download.pytorch.org/whl/$IDX
uv pip install -q --python .venv/bin/python -r requirements.txt
git log -1 --format='comfy %H %cd'
echo "STEP wait weights"
wait $WPID
cd $T/ComfyUI/models
for f in $(find $M -name '*.safetensors'); do d=$(basename $(dirname $f)); [ "$d" = Lightx2v ] && d=loras; [ "$d" = Kijai_wav2vec2_safetensors ] && d=audio_encoders; mkdir -p $d; ln -sf $f $d/; done
ls -laL diffusion_models text_encoders vae loras audio_encoders clip_vision model_patches frame_interpolation 2>/dev/null | grep safetensors
echo "DONE setup"
