#!/bin/bash
# Stock vitest, one process per test file: bash base_run.sh <outdir> <jobs>   (reference answers + per-file timing)
OUT=${1:-$HOME/rwt/base}; J=${2:-3}; REPO=${REPO:-/home/user/excalidraw}
mkdir -p $OUT; cd $REPO
[ -s $OUT/files.txt ] || CI=true node_modules/.bin/vitest list --filesOnly 2>$OUT/list.err | sed 's/^\[[^]]*\] *//' | grep -v '^$' > $OUT/files.txt
run_one(){ f=$1; id=$(echo "$f" | tr '/.' '__'); [ -f $OUT/$id.meta ] && return; s=$(date +%s%N)
  CI=true node_modules/.bin/vitest run "$f" --reporter=default --reporter=json --outputFile.json=$OUT/$id.json > $OUT/$id.out 2> $OUT/$id.err; c=$?
  e=$(date +%s%N); echo "$f $c $(( (e-s)/1000000 ))" > $OUT/$id.meta; }
export -f run_one; export OUT
xargs -P $J -I{} bash -c 'run_one {}' < $OUT/files.txt
echo done > $OUT/DONE
