#!/bin/bash
# run-ablation.sh (ON the celld sandbox): stock full suite timed again on the idle box, then the zygote WITHOUT the app graph
# (template zyg0: vitest runtime + jsdom + setup file only) on the same 12 files -> ~/keel/zyg/sample-zyg0.json
cd ~/keel/substrate || exit 1
while pgrep -f "zbench.py|run-verify.sh" >/dev/null; do sleep 2; done
echo "== stock full suite, idle box $(date -u +%T)"
cd ~/excalidraw && S=$(date +%s.%N) && CI=true npx vitest run --reporter=dot > /tmp/stock-idle.out 2>&1; RC=$?; E=$(date +%s.%N)
python3 -c "import json,sys; json.dump({'stock_full_suite_wall_s': round($E - $S, 1), 'exit': $RC, 'cpus': 16}, open('/home/user/keel/zyg/stock-idle.json', 'w')); print(open('/home/user/keel/zyg/stock-idle.json').read())"
tail -4 /tmp/stock-idle.out | cut -c1-200
cd ~/keel/substrate
echo "== template zyg0 (no app graph) $(date -u +%T)"; TPL=zyg0 ZYG_ENV="KEEL_WARM_IMPORTS=" python3 zygote/zbench.py build 3072 2 | cut -c1-120
echo "== sample 12 on zyg0 $(date -u +%T)"; TPL=zyg0 python3 zygote/zbench.py sample 12 | tail -1
echo "== done $(date -u +%T)"
