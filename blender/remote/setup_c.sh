#!/usr/bin/env bash
# Machine C (arctic-3d) base setup: Blender 5.2 + prep venv (BiRefNet cutout, Depth Anything V2 depth). Idempotent.
set -uo pipefail
export DEBIAN_FRONTEND=noninteractive
mkdir -p /workspace/gl /workspace/models /workspace/jobs
cd /workspace
apt-get update -qq && apt-get install -y -qq libxi6 libxxf86vm1 libxfixes3 libxrender1 libgl1 libegl1 libsm6 libxkbcommon0 libx11-6 ffmpeg xz-utils curl git build-essential python3-dev >/dev/null 2>&1
echo "apt done $(date -u +%T)"
if [ ! -x /workspace/blender/blender ]; then
  curl -fsSL -o /workspace/blender.tar.xz "$1" && mkdir -p /workspace/blender && tar -xJf /workspace/blender.tar.xz -C /workspace/blender --strip-components=1 && rm /workspace/blender.tar.xz
fi
/workspace/blender/blender --version | head -1; echo "blender done $(date -u +%T)"
command -v uv >/dev/null || (curl -LsSf https://astral.sh/uv/install.sh | sh >/dev/null 2>&1)
export PATH=$HOME/.local/bin:$PATH
if [ ! -d /workspace/prep ]; then
  uv venv -q -p 3.12 /workspace/prep
  uv pip install -q -p /workspace/prep/bin/python torch torchvision --index-url https://download.pytorch.org/whl/cu128
  uv pip install -q -p /workspace/prep/bin/python transformers timm kornia einops pillow numpy opencv-python-headless fastapi uvicorn python-multipart huggingface_hub scipy
fi
echo "venv done $(date -u +%T)"
HF_HOME=/workspace/models/hf /workspace/prep/bin/python - <<'PY'
import torch
print('cuda', torch.cuda.is_available(), torch.__version__)
from transformers import AutoModelForImageSegmentation, pipeline
AutoModelForImageSegmentation.from_pretrained('ZhengPeng7/BiRefNet', trust_remote_code=True)
pipeline('depth-estimation', model='depth-anything/Depth-Anything-V2-Small-hf')
print('models ok')
PY
echo "SETUP_DONE $(date -u +%T)"
