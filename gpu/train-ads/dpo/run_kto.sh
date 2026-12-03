#!/usr/bin/env bash
# ON the GPU machine after the DPO run: encode the remaining usable clips, Diffusion-KTO, plot, held-out test (base, dpo, kto, s).
#   tmux new -d -s kto "bash /workspace/dpo/run_kto.sh STEPS BETA > /workspace/logs/kto.log 2>&1"
set -uo pipefail
export PATH=/root/.local/bin:$PATH
STEPS=${1:-600}; BETA=${2:-3000}
W=/workspace; D=$W/dpo; R=$W/runs
cd $W/LTX-2/packages/ltx-trainer
for s in k1 k2 k3; do
  [ -f $R/dpo_$s/pre/preprocess_manifest.json ] && continue
  (uv run python scripts/preprocess.py $R/dpo_$s/config.yaml --overwrite > $W/logs/pre_$s.log 2>&1; echo "pre $s exit $?") &
done
wait; echo "[kto-run] preprocess done $(date -u +%T)"
PRE=""; for s in a b k1 k2 k3; do PRE="$PRE --pre $R/dpo_$s/pre"; done
uv run python $D/kto_train.py --config $R/dpo_a/config.yaml $PRE --clips $D/kto_clips.jsonl --out $R/kto_out --steps $STEPS --beta $BETA
echo "[kto-run] train exit $? $(date -u +%T)"
cd $W/LTX-2 && uv run --with matplotlib python $D/plot_kto.py $R/kto_out "LTX-2.3 LoRA kto: Diffusion-KTO on real ad outcomes"
cd $W/LTX-2/packages/ltx-trainer
uv run python $D/dpo_eval.py --config $R/dpo_a/config.yaml --pre $R/dpo_h/pre --clips $D/clips.json --ids $D/files_h.txt --k 3 \
  --lora kto=$R/kto_out/weights.safetensors --out $R/kto_out/eval_heldout.json
echo "[kto-run] eval exit $? $(date -u +%T)"
echo KTO_ALL_DONE
