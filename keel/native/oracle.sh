#!/bin/bash
# native/oracle.sh <sandbox-id> [per_class=22] [seed=7] [tag=rerun]: rerun the tsc-vs-tsgo oracle on a keel-base sandbox (xlarge: ~10 min
# for ~250 edits with 10 workers), fetch results to native/results/oracle-<tag>.jsonl, print the rule evaluation + disagreement table.
# Batches in results/: batch1 = seed 7 x22 + 123 workload mutants, batch2-heldout = seed 11 x22, batch3-heldout = seed 23 x18
# (dupes of earlier batches removed), traces = python3 native/trace_cases.py workload <dir> (agent states at each typecheck).
set -e
ID=$1; PER=${2:-22}; SEED=${3:-7}; TAG=${4:-rerun}
B=/home/ubuntu/.ascii/bin/boat; D=$(cd "$(dirname "$0")" && pwd); cd /tmp
$B exec --no-update $ID --timeout 60 -- bash -lc "mkdir -p /home/user/native" >/dev/null
for f in gen_edits.py oracle_run.py; do $B scp --no-update $D/$f $ID:/home/user/native/ >/dev/null 2>&1; done
$B exec --no-update $ID --timeout 3000 -- bash -lc "set -e; [ -x /home/user/tsgo/node_modules/.bin/tsgo ] || (mkdir -p /home/user/tsgo && cd /home/user/tsgo && npm init -y >/dev/null && npm i @typescript/native-preview@7.0.0-dev.20260707.2 >/dev/null 2>&1);
  cd /home/user/excalidraw; [ -f .keel-tsgo.json ] || python3 -c \"import json;c=json.load(open('tsconfig.json'));c['compilerOptions'].pop('baseUrl');c['compilerOptions']['paths']={'*':['./*']};json.dump(c,open('.keel-tsgo.json','w'),indent=1)\";
  cd /home/user/native; rm -rf cases-$TAG results-$TAG.jsonl; python3 gen_edits.py /home/user/excalidraw cases-$TAG $PER $SEED; python3 oracle_run.py /home/user/excalidraw cases-$TAG results-$TAG.jsonl 10" | tail -c 400
$B scp --no-update $ID:/home/user/native/results-$TAG.jsonl $D/results/oracle-$TAG.jsonl
python3 $D/eval_rule.py $D/results/oracle-$TAG.jsonl; python3 $D/classify.py $D/results/oracle-$TAG.jsonl
