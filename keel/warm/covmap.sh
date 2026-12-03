#!/bin/bash
# Per-test-file v8 coverage (adapted from workload/mine/covmap.sh; own file list, also covers excalidraw-app).
# Out: ~/cov/<n>/coverage-final.json, ~/cov/index.tsv. Run in a pristine worktree.
cd ${REPO:-$HOME/excalidraw}
timeout 300 pnpm vitest list --filesOnly 2>/dev/null | grep -E '\.test\.(ts|tsx|js|jsx)$' | sort > ~/testfiles.txt
mkdir -p ~/cov; : > ~/cov/index.tsv
P=${P:-7}
nl -ba ~/testfiles.txt | xargs -P $P -L1 bash -c 'n=$0; f=$1; timeout 600 pnpm vitest run "$f" --pool=forks --minWorkers=1 --maxWorkers=1 --coverage.enabled=true --coverage.provider=v8 --coverage.reporter=json --coverage.reportsDirectory=$HOME/cov/$n --coverage.thresholds.lines=0 --coverage.thresholds.branches=0 --coverage.thresholds.functions=0 --coverage.thresholds.statements=0 --coverage.include="packages/**" --coverage.include="excalidraw-app/**" --coverage.all=false > $HOME/cov/$n.log 2>&1; echo -e "$n\t$f\t$?" >> ~/cov/index.tsv'
wc -l ~/cov/index.tsv; echo COVDONE
