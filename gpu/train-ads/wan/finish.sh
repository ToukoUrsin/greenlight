#!/usr/bin/env bash
# After training: held-out eval with the LoRA (same prompts and seeds as base), side-by-side, loss curve.
# usage: finish.sh NAME [CKPT] [MULT]
set -uo pipefail
NAME=$1; W=/workspace/wan; CK=${2:-$W/train/$NAME/out/$NAME.safetensors}; MU=${3:-1.0}
OUT=$W/results/$NAME; mkdir -p $OUT
[ -f $W/eval/v0/gen_times.json ] || FP8=1 $W/gl/gen.sh $W/eval/prompts_eval.txt $W/eval/v0
rm -rf $W/eval/$NAME; FP8=1 $W/gl/gen.sh $W/eval/prompts_eval.txt $W/eval/$NAME "$CK" "$MU"
echo "$CK x $MU" > $W/eval/$NAME/CKPT
$W/musubi-tuner/.venv/bin/python $W/gl/compare.py $W/eval/prompts_eval.txt $W/eval/v0 $W/eval/$NAME $OUT "$NAME"
$W/musubi-tuner/.venv/bin/python $W/gl/loss.py $W/train/$NAME/logs $OUT/loss.json $OUT/loss.png "$NAME: Wan 2.2 I2V-A14B LoRA on ad clips"
cp $W/train/$NAME/times.json $OUT/train_times.json 2>/dev/null; cp $W/eval/v0/gen_times.json $OUT/eval_v0_times.json; cp $W/eval/$NAME/gen_times.json $OUT/eval_lora_times.json
echo FINISH_DONE
