#!/bin/bash
# Per-test-file coverage of excalidraw-app/** sources (covmap.sh covers packages/**). Runs every test file of the base
# commit (mine/testfiles.txt, 161) alone with v8 coverage in a hardlinked copy of ~/excalidraw (base stays untouched).
#   bash ~/workload/mine/covmap-app.sh   then   COV=~/cov-app COVROOT=/home/user/covapp-ws/excalidraw/ python3 mine/covexport.py covmap-app.jsonl.gz
set -e
B=/home/user/excalidraw; ws=/home/user/covapp-ws/excalidraw
if [ ! -d $ws ]; then
  mkdir -p $ws && rsync -a --exclude node_modules --exclude .git $B/ $ws/
  cd $B && for d in node_modules */node_modules */*/node_modules; do [ -d $d ] && mkdir -p $ws/$(dirname $d) && cp -al $d $ws/$d; done
  grep -rlF $B $ws/node_modules/.bin $ws/*/node_modules/.bin $ws/*/*/node_modules/.bin 2>/dev/null | while read f; do sed "s#$B#$ws#g" $f > $f.new && chmod --reference=$f $f.new && mv $f.new $f; done
fi
cd $ws; rm -rf ~/cov-app; mkdir -p ~/cov-app; : > ~/cov-app/index.tsv
nl -ba ~/workload/mine/testfiles.txt | nice -n 15 xargs -P ${P:-6} -L1 bash -c 'n=$0; f=$1; CI=true timeout 600 pnpm vitest run "$f" --pool=forks --minWorkers=1 --maxWorkers=1 --coverage.enabled=true --coverage.provider=v8 --coverage.reporter=json --coverage.reportsDirectory=$HOME/cov-app/$n --coverage.thresholds.lines=0 --coverage.thresholds.branches=0 --coverage.thresholds.functions=0 --coverage.thresholds.statements=0 --coverage.include="excalidraw-app/**" --coverage.all=false > $HOME/cov-app/$n.log 2>&1; echo -e "$n\t$f\t$?" >> ~/cov-app/index.tsv'
wc -l ~/cov-app/index.tsv
