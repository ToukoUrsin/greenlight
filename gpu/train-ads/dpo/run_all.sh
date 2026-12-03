#!/usr/bin/env bash
# ON the GPU machine (arctic-ads5): preprocess the pair clips and the held-out clips, beta sweep + DPO run A, plot, held-out test.
#   tmux new -d -s dpo "bash /workspace/dpo/run_all.sh STEPS SWEEP SWEEP_STEPS > /workspace/logs/dpo.log 2>&1"
set -uo pipefail
export PATH=/root/.local/bin:$PATH
STEPS=${1:-450}; SWEEP=${2:-1000,3000,10000}; SWEEP_STEPS=${3:-25}
W=/workspace; D=$W/dpo; R=$W/runs
# training needs only the dev checkpoint and gemma (the distilled and upscaler downloads are fetched afterwards, in the background)
M=$W/models
until [ -f $M/ltx-2.3/ltx-2.3-22b-dev.safetensors ] && [ -f $M/gemma3/model-00005-of-00005.safetensors ] && ! pgrep -f "hf download google" >/dev/null && [ -x $W/LTX-2/.venv/bin/python ]; do sleep 10; done
echo "[run] dev + gemma ready $(date -u +%T)"
(sleep 5; bash $W/ads/remote_setup.sh > $W/logs/setup2.log 2>&1) &
cd $W/LTX-2/packages/ltx-trainer
for s in a b h; do
  [ -f $R/dpo_$s/pre/preprocess_manifest.json ] && [ "$(find $R/dpo_$s/pre/latents -name '*.pt' | wc -l)" -gt 0 ] && continue
  (uv run python scripts/preprocess.py $R/dpo_$s/config.yaml --overwrite > $W/logs/pre_$s.log 2>&1; echo "pre $s exit $?") &
done
wait
echo "[run] preprocess done $(date -u +%T)"; for s in a b h; do echo "$s: $(find $R/dpo_$s/pre/latents -name '*.pt' | wc -l) latents"; done
PRE="--pre $R/dpo_a/pre --pre $R/dpo_b/pre"
uv run python $D/dpo_train.py --config $R/dpo_a/config.yaml $PRE --schedule $D/schedule.jsonl --out $R/dpo_out --steps $STEPS --sweep "$SWEEP" --sweep-steps $SWEEP_STEPS --name dpo
echo "[run] train A exit $? $(date -u +%T)"
cd $W/LTX-2 && uv run --with matplotlib python $D/plot_dpo.py $R/dpo_out "LTX-2.3 LoRA dpo: Diffusion-DPO on real ad outcomes (performer over non-performer)"
cd $W/LTX-2/packages/ltx-trainer
EV=$D/dpo_eval.py; [ -f $W/ads/pref/eval_pref.py ] && echo "[run] note: pref/eval_pref.py exists"
uv run python $EV --config $R/dpo_a/config.yaml --pre $R/dpo_h/pre --clips $D/clips.json --ids $D/files_h.txt --k 3 \
  --lora dpo=$R/dpo_out/weights.safetensors --lora s=$W/loras-ads/ads-round2_s.safetensors --out $R/dpo_out/eval_heldout.json
echo "[run] eval exit $? $(date -u +%T)"
echo DPO_ALL_DONE
