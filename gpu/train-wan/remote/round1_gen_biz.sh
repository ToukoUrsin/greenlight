#!/usr/bin/env bash
# Second candidate batch from real business product photos (hunter lane assets).
# Waits until the first batch has written all 72 candidates, then stops tmux gen (its eval_v0 step is deferred until
# after training, so training starts sooner) and runs the business candidates.
set -uo pipefail
while [ "$(ls /workspace/gl/cand 2>/dev/null | grep -c mp4)" -lt 72 ]; do sleep 5; done
sleep 3; tmux kill-session -t gen 2>/dev/null; sleep 3
cd /workspace/gl
T0=$(date +%s)
./gen.sh /workspace/gl/prompts_cand_biz.txt /workspace/gl/cand_biz
T1=$(date +%s)
echo "{\"cand_biz_s\": $((T1-T0))}" > /workspace/gl/gen_times_biz.json
echo GEN_BIZ_DONE
