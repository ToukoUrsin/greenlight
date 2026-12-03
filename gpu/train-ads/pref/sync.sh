#!/usr/bin/env bash
# Box side of the held-out preference test: every 60 s, push every new RUNS/learn/ads-round2/runs/<name>/weights.safetensors to the GPU
# machine, queue it for eval_pref.py (already running there with the model loaded), and pull the results + README back.
#   bash gpu/train-ads/pref/sync.sh x.x.x.x 2026-12-03T14:05
set -u
IP=$1; UNTIL=$2
R2=/bulk3/runs/arctichack/learn/ads-round2
E="ssh -i $HOME/.ssh/verda_render_20260922 -o StrictHostKeyChecking=accept-new -o ConnectTimeout=15"
SENT=$R2/pref/sent; mkdir -p $SENT
while [ "$(date -u +%Y-%m-%dT%H:%M)" \< "$UNTIL" ]; do
  for w in $R2/runs/*/weights.safetensors; do
    [ -f "$w" ] || continue
    name=$(basename $(dirname $w)); m=$(stat -c %Y "$w")
    [ "$name" = s ] && continue                       # S is queued at start
    [ $(( $(date +%s) - m )) -lt 30 ] && continue     # still being written
    [ "$(cat $SENT/$name 2>/dev/null)" = "$m" ] && continue
    rsync -a -e "$E" "$w" root@$IP:/workspace/pref/loras/$name.safetensors || continue
    case "$name" in
      slider*) lines="$name=/workspace/pref/loras/$name.safetensors:1\n$name""_m1=/workspace/pref/loras/$name.safetensors:-1" ;;
      *) lines="$name=/workspace/pref/loras/$name.safetensors" ;;
    esac
    $E root@$IP "printf '$lines\n' >> /workspace/pref/queue.txt"
    echo "$m" > $SENT/$name; echo "$(date -u +%H:%M:%S) queued $name"
  done
  rsync -a -e "$E" --include='*.json' --include='README.md' --include='losses/' --include='losses/*.json' --exclude='*' root@$IP:/workspace/pref/out/ $R2/pref/ 2>/dev/null
  sleep 60
done
echo SYNC_DONE
