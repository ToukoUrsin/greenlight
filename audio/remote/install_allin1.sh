#!/bin/bash
set -x
mkdir -p /workspace/audio && cd /workspace/audio
export PATH=$HOME/.local/bin:$PATH
which uv || curl -LsSf https://astral.sh/uv/install.sh | sh
export PATH=$HOME/.local/bin:$PATH
uv venv --python 3.11 /workspace/audio/venv
source /workspace/audio/venv/bin/activate
uv pip install torch==2.6.0 torchaudio==2.6.0 --index-url https://download.pytorch.org/whl/cu124
uv pip install "numpy<2" cython setuptools wheel
uv pip install natten==0.17.5+torch260cu124 -f https://whl.natten.org || echo NATTEN_WHEEL_FAIL
uv pip install --no-build-isolation git+https://github.com/CPJKU/madmom || echo MADMOM_FAIL
uv pip install allin1 demucs librosa soundfile || echo ALLIN1_FAIL
uv pip install "numpy<2"
python -c "import allin1, natten, madmom, torch; print('IMPORT_OK', torch.__version__, natten.__version__, torch.cuda.is_available())"
echo INSTALL_DONE
