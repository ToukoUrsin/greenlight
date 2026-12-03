#!/bin/bash
# runs ON the GPU machine (copied by install.sh). Idempotent.
set -uo pipefail
export PATH=/root/.local/bin:$PATH DEBIAN_FRONTEND=noninteractive
TORCH_INDEX="${TORCH_INDEX:-cu130}"
M=/workspace/models
mkdir -p $M/wan22 $M/comfy $M/light /workspace/loras /workspace/out
echo "STEP deps"
command -v ffmpeg >/dev/null || (apt-get update -qq && apt-get install -y -qq ffmpeg tmux git curl >/dev/null)
[ -f /usr/include/python3.12/Python.h ] || apt-get install -y -qq python3.12-dev build-essential >/dev/null   # triton JIT (sageattention) needs it
command -v uv >/dev/null || curl -LsSf https://astral.sh/uv/install.sh | sh
export PATH=/root/.local/bin:$PATH

echo "STEP weights (background)"
(
  export HF_XET_HIGH_PERFORMANCE=1
  uvx --from 'huggingface_hub[hf_xet]' hf download Comfy-Org/Wan_2.2_ComfyUI_Repackaged \
     split_files/diffusion_models/wan2.2_i2v_high_noise_14B_fp16.safetensors \
     split_files/diffusion_models/wan2.2_i2v_low_noise_14B_fp16.safetensors --local-dir $M/wan22 &
  uvx --from 'huggingface_hub[hf_xet]' hf download Comfy-Org/Wan_2.1_ComfyUI_repackaged \
     split_files/text_encoders/umt5_xxl_fp16.safetensors split_files/vae/wan_2.1_vae.safetensors --local-dir $M/comfy &
  uvx --from 'huggingface_hub[hf_xet]' hf download lightx2v/Wan2.2-Lightning \
     Wan2.2-I2V-A14B-4steps-lora-rank64-Seko-V1/high_noise_model.safetensors \
     Wan2.2-I2V-A14B-4steps-lora-rank64-Seko-V1/low_noise_model.safetensors --local-dir $M/light &
  fail=0; for j in $(jobs -p); do wait $j || fail=1; done
  [ $fail = 0 ] && echo WEIGHTS_DONE || echo WEIGHTS_FAILED
) > /workspace/serve/weights.log 2>&1 &
WPID=$!

echo "STEP comfyui"
cd /workspace
if [ ! -d ComfyUI ]; then
  git clone -q --filter=blob:none https://github.com/comfyanonymous/ComfyUI && (cd ComfyUI && git checkout -q 9e7bef501473f86a55fa6a2a6b8eb651e0f1ceac)
fi
cd ComfyUI
[ -d .venv ] || uv venv -q --python 3.12 .venv
# pinned to the versions proven on arctic-video (the SageAttention wheel in RUNS/gpu/wheels is built against torch 2.14.1+cu130)
if [ "$TORCH_INDEX" = cu130 ]; then TV="torch==2.14.1 torchvision==0.29.1 torchaudio==2.11.0"; else TV="torch torchvision torchaudio"; fi
uv pip install -q --python .venv/bin/python $TV --index-url https://download.pytorch.org/whl/$TORCH_INDEX
uv pip install -q --python .venv/bin/python -r requirements.txt
if [ ! -d custom_nodes/ComfyUI-Frame-Interpolation ]; then
  git clone -q https://github.com/Fannovel16/ComfyUI-Frame-Interpolation custom_nodes/ComfyUI-Frame-Interpolation
  (cd custom_nodes/ComfyUI-Frame-Interpolation && git checkout -q 26545cc2dd95bc3d27f056016300673bdeee78f5)
fi
uv pip install -q --python .venv/bin/python -r custom_nodes/ComfyUI-Frame-Interpolation/requirements-no-cupy.txt
uv pip install -q --python .venv/bin/python fastapi uvicorn python-multipart httpx pillow
cp /workspace/serve/gl_nodes.py custom_nodes/gl_nodes.py || { echo "ERR gl_nodes.py missing (install.sh copies it)"; exit 1; }
R=custom_nodes/ComfyUI-Frame-Interpolation/ckpts/rife
mkdir -p $R
[ -s $R/rife49.pth ] || curl -sSL -o $R/rife49.pth https://github.com/Fannovel16/ComfyUI-Frame-Interpolation/releases/download/models/rife49.pth

echo "STEP wait for weights"
wait $WPID
grep -q WEIGHTS_DONE /workspace/serve/weights.log || { echo "ERR weights"; tail -5 /workspace/serve/weights.log; exit 1; }
cd /workspace/ComfyUI/models
ln -sf $M/wan22/split_files/diffusion_models/wan2.2_i2v_high_noise_14B_fp16.safetensors diffusion_models/
ln -sf $M/wan22/split_files/diffusion_models/wan2.2_i2v_low_noise_14B_fp16.safetensors diffusion_models/
ln -sf $M/comfy/split_files/text_encoders/umt5_xxl_fp16.safetensors text_encoders/ 2>/dev/null || true
[ -e $M/comfy/umt5_xxl_fp16.safetensors ] && ln -sf $M/comfy/umt5_xxl_fp16.safetensors text_encoders/
ln -sf $M/comfy/split_files/vae/wan_2.1_vae.safetensors vae/ 2>/dev/null || true
[ -e $M/comfy/wan_2.1_vae.safetensors ] && ln -sf $M/comfy/wan_2.1_vae.safetensors vae/
ln -sf $M/light/Wan2.2-I2V-A14B-4steps-lora-rank64-Seko-V1/high_noise_model.safetensors loras/lightx2v_i2v_4step_high.safetensors
ln -sf $M/light/Wan2.2-I2V-A14B-4steps-lora-rank64-Seko-V1/low_noise_model.safetensors loras/lightx2v_i2v_4step_low.safetensors
ln -sfn /workspace/loras loras/gl
ls -laL diffusion_models text_encoders vae loras | grep safetensors
for f in diffusion_models/wan2.2_i2v_high_noise_14B_fp16.safetensors diffusion_models/wan2.2_i2v_low_noise_14B_fp16.safetensors \
         text_encoders/umt5_xxl_fp16.safetensors vae/wan_2.1_vae.safetensors \
         loras/lightx2v_i2v_4step_high.safetensors loras/lightx2v_i2v_4step_low.safetensors \
         ../custom_nodes/ComfyUI-Frame-Interpolation/ckpts/rife/rife49.pth; do
  [ -s "$f" ] || { echo "ERR missing $f"; exit 1; }
done
/workspace/ComfyUI/.venv/bin/python -c "import torch; assert torch.cuda.is_available(), 'no cuda'; print('torch', torch.__version__, torch.cuda.get_device_name(0))" || { echo "ERR torch cannot see the GPU (driver too old for $TORCH_INDEX? set TORCH_INDEX=cu128)"; exit 1; }
echo "DONE setup"
