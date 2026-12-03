#!/bin/bash
# Per-test-file coverage: which test files execute which source lines. Output ~/cov/<n>/coverage-final.json + ~/cov/index.tsv
cd ~/excalidraw
python3 -c "import json;d=json.load(open('/tmp/base.json'));print('\n'.join(sorted(r['name'] for r in d['testResults'])))" | sed "s|^$PWD/||" > ~/testfiles.txt
rm -rf ~/cov; mkdir -p ~/cov; : > ~/cov/index.tsv
P=${P:-14}
nl -ba ~/testfiles.txt | xargs -P $P -L1 bash -c 'n=$0; f=$1; timeout 300 pnpm vitest run "$f" --pool=forks --minWorkers=1 --maxWorkers=1 --coverage.enabled=true --coverage.provider=v8 --coverage.reporter=json --coverage.reportsDirectory=$HOME/cov/$n --coverage.thresholds.lines=0 --coverage.thresholds.branches=0 --coverage.thresholds.functions=0 --coverage.thresholds.statements=0 --coverage.include="packages/**" --coverage.all=false > $HOME/cov/$n.log 2>&1; echo -e "$n\t$f\t$?" >> ~/cov/index.tsv'
wc -l ~/cov/index.tsv
