#!/usr/bin/env bash
# Round 1 generation on machine B: candidates (base Wan 2.2 + lightx2v), then held-out eval clips for v0.
set -uo pipefail
cd /workspace/gl
T0=$(date +%s)
./gen.sh /workspace/gl/prompts_candidates.txt /workspace/gl/cand
T1=$(date +%s)
./gen.sh /workspace/gl/prompts_eval.txt /workspace/gl/eval_v0
T2=$(date +%s)
echo "{\"candidates_s\": $((T1-T0)), \"eval_v0_s\": $((T2-T1))}" > /workspace/gl/gen_times.json
echo GEN_DONE
