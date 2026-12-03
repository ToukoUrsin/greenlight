#!/bin/bash
# native/bench_cold.sh: cold tsc vs tsgo on the base commit, all cores and pinned to 4 cores (= Boat default size),
# plus tsgo --incremental reuse after a body edit and an exported-API edit. Run on a keel-base sandbox (idle).
# usage: bash bench_cold.sh [repo=/home/user/excalidraw] [tsgo=/home/user/tsgo/node_modules/.bin/tsgo]
R="$1"; [ -z "$R" ] && R=/home/user/excalidraw; G="$2"; [ -z "$G" ] && G=/home/user/tsgo/node_modules/.bin/tsgo; cd $R
[ -f .keel-tsgo.json ] || python3 -c "import json;c=json.load(open('tsconfig.json'));c['compilerOptions'].pop('baseUrl');c['compilerOptions']['paths']={'*':['./*']};json.dump(c,open('.keel-tsgo.json','w'),indent=1)"
t() { local lab=$1; shift; /usr/bin/time -f "$lab wall=%e cpu=%U+%S maxrss_kb=%M" "$@" >/tmp/bench.out 2>/tmp/bench.time; local rc=$?; echo "$(tail -1 /tmp/bench.time) exit=$rc lines=$(wc -l </tmp/bench.out)"; }
echo "nproc=$(nproc)"
for i in 1 2 3; do t tsc-all node_modules/.bin/tsc; t tsgo-all $G -p .keel-tsgo.json; done
for i in 1 2 3; do t tsc-4cpu taskset -c 0-3 node_modules/.bin/tsc; t tsgo-4cpu taskset -c 0-3 $G -p .keel-tsgo.json; done
t tsgo-4cpu-single taskset -c 0-3 $G -p .keel-tsgo.json --singleThreaded
BI=/tmp/keel-tsgo.tsbuildinfo; rm -f $BI
t tsgo-inc-first $G -p .keel-tsgo.json --incremental --tsBuildInfoFile $BI
t tsgo-inc-nochange $G -p .keel-tsgo.json --incremental --tsBuildInfoFile $BI
t tsgo-inc-nochange-4cpu taskset -c 0-3 $G -p .keel-tsgo.json --incremental --tsBuildInfoFile $BI
F=packages/element/src/align.ts; cp $F /tmp/orig.ts
sed -i '0,/return /s//return \/* body edit *\/ /' $F
git diff --stat
t tsgo-inc-body-4cpu taskset -c 0-3 $G -p .keel-tsgo.json --incremental --tsBuildInfoFile $BI
t tsc-body-4cpu taskset -c 0-3 node_modules/.bin/tsc
cp /tmp/orig.ts $F
t tsgo-inc-restore-4cpu taskset -c 0-3 $G -p .keel-tsgo.json --incremental --tsBuildInfoFile $BI
sed -i 's/^export interface Alignment {/export interface Alignment {\n  keelRequired: number;/' $F
t tsgo-inc-api-4cpu taskset -c 0-3 $G -p .keel-tsgo.json --incremental --tsBuildInfoFile $BI
cp /tmp/bench.out /tmp/inc-api.out
t tsgo-cold-api-4cpu taskset -c 0-3 $G -p .keel-tsgo.json
cmp /tmp/bench.out /tmp/inc-api.out && echo "incremental api output == cold tsgo output"
t tsc-api-4cpu taskset -c 0-3 node_modules/.bin/tsc
cp /tmp/orig.ts $F
t tsgo-inc-restore2-4cpu taskset -c 0-3 $G -p .keel-tsgo.json --incremental --tsBuildInfoFile $BI
git status --short | head
