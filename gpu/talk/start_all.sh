#!/bin/bash
# presenter lane: one ComfyUI per GPU on 127.0.0.1:8188+i (nothing public). Idempotent. Used on arctic-talk1/2.
cd /workspace/talk/ComfyUI
N=$(nvidia-smi -L | wc -l)
for i in $(seq 0 $((N-1))); do
  P=$((8188+i))
  curl -s -m 3 http://127.0.0.1:$P/system_stats >/dev/null && continue
  CUDA_VISIBLE_DEVICES=$i setsid nohup nice -n 10 .venv/bin/python main.py --listen 127.0.0.1 --port $P --disable-auto-launch --output-directory /workspace/talk/out$i --input-directory /workspace/talk/ComfyUI/input > /workspace/talk/comfy$i.log 2>&1 < /dev/null &
done
for i in $(seq 0 $((N-1))); do P=$((8188+i)); for k in $(seq 1 90); do curl -s -m 3 http://127.0.0.1:$P/system_stats >/dev/null && break; sleep 2; done; done
for i in $(seq 0 $((N-1))); do P=$((8188+i)); curl -s -m 3 http://127.0.0.1:$P/system_stats >/dev/null && echo "up $P" || echo "DOWN $P"; done
