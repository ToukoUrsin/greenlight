#!/usr/bin/env bash
# arctic-ads4 (RTX PRO 6000 Blackwell, GPU 3 only): musubi-tuner + Wan 2.2 I2V-A14B + lightx2v 4-step, all under /workspace/wan.
# Idempotent. Run: tmux new -d -s wan_setup "bash /workspace/wan/gl/setup.sh 2>&1 | tee /workspace/wan/logs/setup.log"
set -euxo pipefail
export PATH="$HOME/.local/bin:$PATH"
W=/workspace/wan; M=$W/models
mkdir -p $M $W/logs $W/gl
command -v ffmpeg >/dev/null || (apt-get update -y && apt-get install -y ffmpeg)
command -v uv >/dev/null || curl -LsSf https://astral.sh/uv/install.sh | sh
cd $W
[ -d musubi-tuner ] || git clone https://github.com/kohya-ss/musubi-tuner
cd musubi-tuner
git rev-parse HEAD > $W/musubi.commit
uv sync --extra cu128
.venv/bin/python -m pip --version >/dev/null 2>&1 || true
uv pip install --python .venv/bin/python "huggingface_hub[cli]" hf_transfer tensorboard matplotlib
CUDA_VISIBLE_DEVICES=3 .venv/bin/python -c "import torch,torchvision;print(torch.__version__,torchvision.__version__,torch.version.cuda,torch.cuda.get_device_name(0),torch.cuda.get_device_capability(0));x=torch.randn(4096,4096,device='cuda',dtype=torch.bfloat16);print('matmul ok',(x@x).float().abs().mean().item())"
export HF_TOKEN=$(cat /root/.hf_token)
export HF_HUB_ENABLE_HF_TRANSFER=1
HF=$W/musubi-tuner/.venv/bin/hf
( $HF download Wan-AI/Wan2.1-I2V-14B-720P models_t5_umt5-xxl-enc-bf16.pth Wan2.1_VAE.pth --local-dir $M/wan21 ) &
( $HF download Comfy-Org/Wan_2.2_ComfyUI_Repackaged split_files/diffusion_models/wan2.2_i2v_high_noise_14B_fp16.safetensors --local-dir $M/wan22 ) &
( $HF download Comfy-Org/Wan_2.2_ComfyUI_Repackaged split_files/diffusion_models/wan2.2_i2v_low_noise_14B_fp16.safetensors --local-dir $M/wan22 ) &
( $HF download lightx2v/Wan2.2-Lightning --include 'Wan2.2-I2V-A14B-4steps-lora-rank64-Seko-V1/*.safetensors' --local-dir $M/light ) &
wait
ls -laR $M | grep -E 'pth|safetensors'
echo SETUP_DONE
