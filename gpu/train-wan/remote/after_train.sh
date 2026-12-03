#!/usr/bin/env bash
# Chain on B: when training writes times.json, run the held-out eval (v0 base, then v1 = base + final LoRA).
# Stops (no eval) if the train tmux session ends without times.json, i.e. training crashed.
set -uo pipefail
NAME=${1:-gl-wan-v1}
while [ ! -f /workspace/gl/train/$NAME/times.json ]; do
  tmux has-session -t train 2>/dev/null || { sleep 5; [ -f /workspace/gl/train/$NAME/times.json ] || { echo "TRAIN_CRASHED: no times.json and no tmux train"; exit 1; }; }
  sleep 10
done
/workspace/gl/eval_gen.sh /workspace/gl/train/$NAME/out/$NAME.safetensors 1.0 eval_v1
