#!/bin/bash
cd /bulk2/runs/arctichack/live/ws/demo-151259/plain-m013+m014+m041/excalidraw
for v in $(env | cut -d= -f1 | grep -E '^(CLAUDE|ANTHROPIC)'); do unset $v; done
export KEEL_URL=https://box-node-65be19dc9b75e7b3-8791.on.boat.dev LIVE_SESSION=live-demo-151259-plain-m013-m014-m041 LIVE_WS=/bulk2/runs/arctichack/live/ws/demo-151259/plain-m013+m014+m041/excalidraw LIVE_STATE=/home/ubuntu/work/keel/live/runs/demo-151259/plain-m013+m014+m041 CLAUDE_CONFIG_DIR=/bulk2/runs/arctichack/live/cc/demo-151259/plain-m013+m014+m041 CI=true LIVE_KEEL_RUN=/home/ubuntu/work/keel/live/keel-run DISABLE_AUTOUPDATER=1 CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC=1
printf '\n  PLAIN   one Boat default sandbox (4 vCPU) per agent, every call cold\n\n  ready: same model (haiku), same ticket. Waiting for the start key...\n'
while [ ! -f /home/ubuntu/work/keel/live/runs/demo-151259/go ]; do sleep 0.05; done
date +%s.%N > /home/ubuntu/work/keel/live/runs/demo-151259/plain-m013+m014+m041/t0
exec hsec exec --only CLAUDE_GATEWAY_KEY -- sh -c 'export ANTHROPIC_AUTH_TOKEN="$CLAUDE_GATEWAY_KEY" ANTHROPIC_BASE_URL=http://127.0.0.1:8317; unset CLAUDE_GATEWAY_KEY ANTHROPIC_API_KEY; exec claude "$@"' sh --model haiku --dangerously-skip-permissions --disallowedTools Task,Agent,WebFetch,WebSearch -- "$(cat /home/ubuntu/work/keel/live/runs/demo-151259/plain-m013+m014+m041/prompt.txt)"
