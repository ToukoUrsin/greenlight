#!/bin/bash
# rewrite/shard/bench.sh <files.txt> <outdir> [ks=2,3,4,6,8]: on a QUIET keel-base sandbox, one file at a time:
# whole file (after one warm-up run that fills the keel-vitest cache) vs K shards started together on this machine.
HERE=$(cd "$(dirname "$0")" && pwd); LIST=$(readlink -f "$1"); OUT=$(readlink -m "$2"); KS=${3:-2,3,4,6,8}; mkdir -p $OUT; cd /home/user/excalidraw
export CI=true KEEL_VT_CACHE=${KEEL_VT_CACHE:-$OUT/cache}
n=0; while read -r f; do n=$((n+1)); node $HERE/shard.mjs oracle --file "$f" --ks $KS --warm --out $OUT/tmp.json && { cat $OUT/tmp.json; echo; } >> $OUT/bench.jsonl; done < "$LIST"
echo done > $OUT/bench.done
