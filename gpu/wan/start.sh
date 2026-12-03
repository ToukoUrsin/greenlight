#!/bin/bash
# (re)start ComfyUI (127.0.0.1:8188) and the wan-serve API (0.0.0.0:8000) in tmux. Runs on the GPU machine.
cd /workspace/serve
NAME=$(cat /workspace/serve/name 2>/dev/null || hostname)
tmux kill-session -t comfy 2>/dev/null; tmux kill-session -t wan 2>/dev/null; sleep 1
FLAGS=$(cat /workspace/serve/comfy_flags 2>/dev/null)   # e.g. --use-sage-attention (when sageattention is installed)
tmux new-session -d -s comfy "cd /workspace/ComfyUI && .venv/bin/python main.py --listen 127.0.0.1 --port 8188 --highvram --disable-auto-launch $FLAGS 2>&1 | tee /workspace/serve/comfy.log"
for i in $(seq 1 60); do curl -sf http://127.0.0.1:8188/system_stats >/dev/null && break; sleep 2; done
tmux new-session -d -s wan "cd /workspace/serve && GL_NAME=$NAME /workspace/ComfyUI/.venv/bin/python -m uvicorn server:app --host 0.0.0.0 --port 8000 2>&1 | tee -a /workspace/serve/wan.log"
sleep 3; curl -s http://127.0.0.1:8000/v1/health | head -c 200; echo
