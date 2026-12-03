#!/usr/bin/env bash
# After both runs: difference LoRA (performers - K x non-performers, ranks concatenated) and its held-out eval vs base.
# usage: post.sh [K]
set -uo pipefail
K=${1:-0.5}; W=/workspace/wan; PY=$W/musubi-tuner/.venv/bin/python
while ! grep -q CHAIN_DONE $W/logs/chain.log; do sleep 10; done
N=$W/train/gl-wan-ads-v1-neg/out/gl-wan-ads-v1-neg.safetensors
[ -f $N ] || N=$(ls -t $W/train/gl-wan-ads-v1-neg/out/*.safetensors | head -1)
echo "neg LoRA: $N"
$PY $W/gl/diff_lora.py $W/train/gl-wan-ads-v1/out/gl-wan-ads-v1.safetensors $N $K $W/train/gl-wan-ads-diff.safetensors
OUT=$W/results/gl-wan-ads-diff; mkdir -p $OUT
rm -rf $W/eval/gl-wan-ads-diff; FP8=1 $W/gl/gen.sh $W/eval/prompts_eval.txt $W/eval/gl-wan-ads-diff $W/train/gl-wan-ads-diff.safetensors 1.0
$PY $W/gl/compare.py $W/eval/prompts_eval.txt $W/eval/v0 $W/eval/gl-wan-ads-diff $OUT "gl-wan-ads-diff"
$PY $W/gl/motion.py $W/eval/prompts_eval.txt $W/eval/v0 $W/eval/gl-wan-ads-diff $OUT/motion.json
$PY $W/gl/loss.py $W/train/gl-wan-ads-v1-neg/logs $OUT/loss_neg.json $OUT/loss_neg.png "gl-wan-ads-v1-neg: Wan 2.2 I2V-A14B LoRA on non-performer clips"
cp $W/eval/gl-wan-ads-diff/gen_times.json $OUT/eval_diff_times.json; cp $W/train/gl-wan-ads-v1-neg/times.json $OUT/neg_train_times.json 2>/dev/null
echo "$N" > $OUT/NEG_CKPT
echo POST_DONE
