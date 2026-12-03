#!/usr/bin/env bash
# The rest of the day on GPU 3, unattended: stop the performer run at step STOP (light touch, and leaves time for the
# non-performer run), start the non-performer run, and evaluate the performer LoRA meanwhile.
# The non-performer run is stopped at DEADLINE (UTC epoch) at the latest; its last checkpoint is what gets used.
# usage: chain.sh STOP NEG_STEPS DEADLINE_EPOCH
set -uo pipefail
STOP=$1; NS=$2; DL=$3; W=/workspace/wan
P=$W/train/gl-wan-ads-v1/out/gl-wan-ads-v1-step$(printf %08d $STOP).safetensors
while [ ! -f $P ]; do sleep 10; done; sleep 30
tmux kill-session -t wan_train_p; sleep 15
t0=$(stat -c %Y $W/train/gl-wan-ads-v1/cache_times.json); t1=$(stat -c %Y $P)
echo "{\"stopped_at_step\": $STOP, \"of_max\": 400, \"train_s\": $((t1-t0)), \"started\": $t0, \"ended\": $t1, \"ckpt\": \"$P\", \"clips\": $(grep -c . $W/train/gl-wan-ads-v1/dataset.jsonl), \"rank\": 32, \"lr\": \"1e-4\", \"note\": \"run set to 400 steps, stopped at $STOP by chain.sh\"}" > $W/train/gl-wan-ads-v1/times.json
cp $P $W/train/gl-wan-ads-v1/out/gl-wan-ads-v1.safetensors
tmux new -d -s wan_train_n "bash -c '$W/gl/train.sh gl-wan-ads-v1-neg $W/ds/n.jsonl $NS 32 1e-4 50 2>&1 | tee $W/logs/train_gl-wan-ads-v1-neg.log'"
$W/gl/finish.sh gl-wan-ads-v1 $W/train/gl-wan-ads-v1/out/gl-wan-ads-v1.safetensors 1.0 2>&1 | tee $W/logs/finish_p.log
while tmux has-session -t wan_train_n 2>/dev/null && [ $(date +%s) -lt $DL ]; do sleep 15; done
if tmux has-session -t wan_train_n 2>/dev/null; then tmux kill-session -t wan_train_n; echo "neg stopped at deadline" > $W/train/gl-wan-ads-v1-neg/STOPPED; fi
echo CHAIN_DONE
