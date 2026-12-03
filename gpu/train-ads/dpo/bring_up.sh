#!/usr/bin/env bash
# Bring up a fresh Verda B200 for the DPO run, exactly like the other ads-train machines (box side; no heavy work here).
#   bash gpu/train-ads/dpo/bring_up.sh INSTANCE_ID
set -u
cd "$(dirname "$0")/../../.."
ID=$1; KEY=~/.ssh/verda_render_20260922
for i in $(seq 1 90); do
  J=$(bash gpu/train-ads/verda.sh GET /instances/$ID); ST=$(echo "$J" | jq -r .status); IP=$(echo "$J" | jq -r .ip)
  echo "$(date -u +%T) $ST $IP"; [ "$ST" = running ] && break; sleep 10
done
export GL_SSH="ssh -i $KEY -o StrictHostKeyChecking=accept-new -o ConnectTimeout=10 root@$IP"
for i in $(seq 1 40); do $GL_SSH true 2>/dev/null && break; sleep 10; done
$GL_SSH "mkdir -p /workspace/ads /workspace/gl /workspace/logs" || exit 2
hsec exec --only HF_TOKEN -- sh -c 'printf %s "$HF_TOKEN" | $GL_SSH "umask 077; cat > /root/.hf_token"' || exit 3
E="ssh -i $KEY -o StrictHostKeyChecking=accept-new"
rsync -a -e "$E" gpu/train-ads/ root@$IP:/workspace/ads/ && rsync -a -e "$E" gpu/train-ltx/ root@$IP:/workspace/gl/ || exit 4
$GL_SSH 'tmux new -d -s setup "bash /workspace/ads/remote_setup.sh > /workspace/logs/setup.log 2>&1"'
echo "SETUP STARTED $IP $(date -u +%T)"
