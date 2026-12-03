#!/usr/bin/env bash
# Diagnostic: the performer LoRA at multiplier 2.0 (shows which way it pushes; not a serving setting).
set -uo pipefail
W=/workspace/wan; PY=$W/musubi-tuner/.venv/bin/python
while ! grep -q POST_DONE $W/logs/post.log; do sleep 10; done
OUT=$W/results/gl-wan-ads-v1-x2; mkdir -p $OUT
rm -rf $W/eval/gl-wan-ads-v1-x2; FP8=1 $W/gl/gen.sh $W/eval/prompts_eval.txt $W/eval/gl-wan-ads-v1-x2 $W/train/gl-wan-ads-v1/out/gl-wan-ads-v1.safetensors 2.0
$PY $W/gl/compare.py $W/eval/prompts_eval.txt $W/eval/v0 $W/eval/gl-wan-ads-v1-x2 $OUT "gl-wan-ads-v1 x2.0"
$PY $W/gl/motion.py $W/eval/prompts_eval.txt $W/eval/v0 $W/eval/gl-wan-ads-v1-x2 $OUT/motion.json
cp $W/eval/gl-wan-ads-v1-x2/gen_times.json $OUT/eval_times.json
echo X2_DONE
