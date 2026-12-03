#!/usr/bin/env bash
# ON the GPU machine: start the KTO run as soon as the DPO training ends (its eval then overlaps KTO preprocessing), same beta as DPO.
until grep -q "train A exit" /workspace/logs/dpo.log 2>/dev/null; do sleep 15; done
BETA=$(/workspace/LTX-2/.venv/bin/python -c "import json; print(json.load(open('/workspace/runs/dpo_out/sweep.json'))['chosen'])" 2>/dev/null || echo 3000)
echo "kto beta $BETA $(date -u +%T)"
bash /workspace/dpo/run_kto.sh ${1:-600} $BETA > /workspace/logs/kto.log 2>&1
