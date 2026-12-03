#!/usr/bin/env bash
# Box side: copy a finished DPO run back.  bash gpu/train-ads/dpo/collect.sh IP [remote_dir=/workspace/runs/dpo_out] [name=dpo]
set -euo pipefail
IP=$1; SRC=${2:-/workspace/runs/dpo_out}; NAME=${3:-dpo}
OUT=/bulk3/runs/arctichack/learn/ads-round2/runs/$NAME; mkdir -p $OUT
rsync -a -e "ssh -i ~/.ssh/verda_render_20260922 -o StrictHostKeyChecking=accept-new" --include='weights.safetensors' --include='*.jsonl' --include='*.json' --include='*.png' --exclude='*' root@$IP:$SRC/ $OUT/
ls -la $OUT
