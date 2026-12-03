#!/usr/bin/env bash
# Held-out evaluation clips, fixed seeds: v0 (base) and v1 (base + LoRA CKPT), same prompts, same seeds.
# usage: eval_gen.sh CKPT [MULT] [SPLIT=eval_v1]   (use a split per checkpoint, e.g. eval_v1_s100, so nothing stale is judged)
set -uo pipefail
CK=$1; MU=${2:-1.0}; SP=${3:-eval_v1}; cd /workspace/gl
T0=$(date +%s)
[ "$(ls /workspace/gl/eval_v0 2>/dev/null | grep -c mp4)" -ge 21 ] || { rm -rf /workspace/gl/eval_v0; ./gen.sh /workspace/gl/prompts_eval_all.txt /workspace/gl/eval_v0; }
T1=$(date +%s)
rm -rf /workspace/gl/$SP /workspace/gl/judge/$SP; ./gen.sh /workspace/gl/prompts_eval_all.txt /workspace/gl/$SP "$CK" "$CK" "$MU"
T2=$(date +%s)
echo "$CK x $MU" > /workspace/gl/$SP/CKPT
echo "{\"eval_v0_s\": $((T1-T0)), \"${SP}_s\": $((T2-T1)), \"ckpt\": \"$CK\", \"mult\": $MU, \"split\": \"$SP\"}" > /workspace/gl/${SP/eval_/eval_times_}.json
[ "$SP" = eval_v1 ] && cp /workspace/gl/eval_times_v1.json /workspace/gl/eval_times.json
echo EVAL_DONE
