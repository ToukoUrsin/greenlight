#!/bin/bash
# presenter lane: start ComfyUI on arctic-3d (127.0.0.1:8188 only, nothing public). Idempotent.
cd /workspace/talk/ComfyUI
if curl -s -m 3 http://127.0.0.1:8188/system_stats >/dev/null; then echo "already up"; exit 0; fi
setsid nohup nice -n 10 .venv/bin/python main.py --listen 127.0.0.1 --port 8188 --disable-auto-launch > /workspace/talk/comfy.log 2>&1 < /dev/null &
for i in $(seq 1 60); do sleep 2; curl -s -m 3 http://127.0.0.1:8188/system_stats >/dev/null && { echo "up after $((i*2)) s"; exit 0; }; done
echo "NOT UP"; tail -20 /workspace/talk/comfy.log; exit 1
