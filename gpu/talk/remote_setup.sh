#!/bin/bash
# presenter lane: runs ON arctic-3d. Idempotent. ComfyUI (own copy in /workspace/talk) + weights for stills (Z-Image-Turbo) and speech-to-video.
set -uo pipefail
export PATH=/root/.local/bin:$PATH DEBIAN_FRONTEND=noninteractive HF_XET_HIGH_PERFORMANCE=1
T=/workspace/talk; M=$T/models
mkdir -p $T $M $T/out $T/in
cd $T
command -v uv >/dev/null || curl -LsSf https://astral.sh/uv/install.sh | sh
export PATH=/root/.local/bin:$PATH
DRV=$(nvidia-smi --query-gpu=driver_version --format=csv,noheader | cut -d. -f1)
IDX=cu128; [ "$DRV" -ge 580 ] && IDX=cu130
echo "STEP weights (background) driver=$DRV idx=$IDX"
dl() { nice -n 10 uvx --from 'huggingface_hub[hf_xet]' hf download "$@" --local-dir $M/$(echo $1 | tr / _) ; }
(
  dl Comfy-Org/z_image_turbo split_files/diffusion_models/z_image_turbo_bf16.safetensors split_files/text_encoders/qwen_3_4b.safetensors split_files/vae/ae.safetensors &
  dl Comfy-Org/Wan_2.2_ComfyUI_Repackaged split_files/diffusion_models/wan2.2_s2v_14B_bf16.safetensors split_files/audio_encoders/wav2vec2_large_english_fp16.safetensors split_files/text_encoders/umt5_xxl_fp16.safetensors split_files/vae/wan_2.1_vae.safetensors split_files/loras/wan2.2_t2v_lightx2v_4steps_lora_v1.1_high_noise.safetensors split_files/loras/wan2.2_i2v_lightx2v_4steps_lora_v1_low_noise.safetensors split_files/loras/wan2.2_t2v_lightx2v_4steps_lora_v1.1_low_noise.safetensors &
  wait; echo WEIGHTS_DONE
) > $T/weights.log 2>&1 &
WPID=$!
echo "STEP comfyui"
[ -d ComfyUI ] || git clone -q --depth 1 https://github.com/comfyanonymous/ComfyUI
cd ComfyUI
[ -d .venv ] || uv venv -q --python 3.12 .venv
uv pip install -q --python .venv/bin/python torch torchvision torchaudio --index-url https://download.pytorch.org/whl/$IDX
uv pip install -q --python .venv/bin/python -r requirements.txt
git log -1 --format='comfy %H %cd'
echo "STEP wait weights"
wait $WPID
cd $T/ComfyUI/models
for f in $(find $M -name '*.safetensors'); do d=$(basename $(dirname $f)); mkdir -p $d; ln -sf $f $d/; done
ls -laL diffusion_models text_encoders vae loras audio_encoders 2>/dev/null | grep safetensors
echo "DONE setup"
