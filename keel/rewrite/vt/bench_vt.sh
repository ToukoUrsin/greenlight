#!/bin/bash
# keel-vitest numbers on a quiet keel-base sandbox:  bash rewrite/vt/bench_vt.sh [outdir] [sample-every=8]
# 1) full suite: stock, keel-vitest with an empty cache, keel-vitest with a full cache   2) one test file at a time, a fixed sample:
# stock vs keel-vitest (full cache)   3) the same suite with --no-isolate (module graph reused across test files in a worker).
# SKIP_STOCK=1 / SKIP_FULL=1 / SKIP_NOISOLATE=1 leave parts out. Verdicts of two full runs: python3 rewrite/vt/cmp_full.py <a.json> <b.json>
OUT=${1:-$HOME/rwt/bench}; EVERY=${2:-8}; REPO=${REPO:-/home/user/excalidraw}; HERE=$(cd "$(dirname "$0")" && pwd)
mkdir -p $OUT; cd $REPO; export CI=true KEEL_VT_CACHE=$OUT/cache KEEL_VT_STATS=$OUT/stats.jsonl
t(){ local name=$1; shift; local s=$(date +%s%N); "$@" > $OUT/$name.out 2> $OUT/$name.err; local c=$?; local e=$(date +%s%N)
  echo "{\"run\":\"$name\",\"exit\":$c,\"wall_ms\":$(( (e-s)/1000000 )),\"nproc\":$(nproc),\"duration\":\"$(sed 's/\x1b\[[0-9;]*m//g' $OUT/$name.out | grep -a 'Duration' | sed 's/^ *//')\",\"tests\":\"$(sed 's/\x1b\[[0-9;]*m//g' $OUT/$name.out | grep -a '^ *Tests ' | sed 's/^ *//')\"}" >> $OUT/bench.jsonl; }
if [ -z "${SKIP_FULL:-}" ]; then
[ -n "${SKIP_STOCK:-}" ] || t full-stock node_modules/.bin/vitest run --reporter=default --reporter=json --outputFile.json=$OUT/full-stock.json
t full-keel-emptycache $HERE/../keel-vitest run --reporter=default --reporter=json --outputFile.json=$OUT/full-keel1.json
t full-keel-fullcache $HERE/../keel-vitest run --reporter=default --reporter=json --outputFile.json=$OUT/full-keel2.json
fi
[ -s $OUT/files.txt ] || node_modules/.bin/vitest list --filesOnly 2>/dev/null | sed 's/^\[[^]]*\] *//' | grep -v '^$' > $OUT/files.txt
i=0; while read f; do i=$((i+1)); [ $((i % EVERY)) -eq 0 ] || continue; id=$(echo "$f" | tr '/.' '__')
  t "file-stock:$id" node_modules/.bin/vitest run "$f"; t "file-keel:$id" $HERE/../keel-vitest run "$f"
done < $OUT/files.txt
if [ -z "${SKIP_NOISOLATE:-}" ]; then
t full-keel-noisolate $HERE/../keel-vitest run --no-isolate --reporter=default --reporter=json --outputFile.json=$OUT/full-noisolate.json
[ -n "${SKIP_STOCK:-}" ] || t full-stock-2 node_modules/.bin/vitest run --reporter=default --reporter=json --outputFile.json=$OUT/full-stock2.json
fi
echo done > $OUT/DONE
