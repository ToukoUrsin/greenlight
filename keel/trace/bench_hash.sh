#!/bin/bash
# Hashing a read set: memo's way (re-read and sha256 every path, sequential) vs keel-hash (stat cache).
# Needs a keel-trace read set of eslint: produced here if missing. Run on a keel-base sandbox:  bash bench_hash.sh
set -u
cd "$(dirname "$0")"; mkdir -p results ~/trace-tmp
RS=~/trace-tmp/hash-eslint.jsonl
if [ ! -s $RS ]; then (cd /home/user/excalidraw && ~/trace/keel-trace --out $RS -- bash -c 'pnpm test:code' >/dev/null 2>&1); fi
C=~/trace-tmp/hash-cache.pickle; [ -e $C ] && unlink $C
drop() { sync; echo 3 | sudo tee /proc/sys/vm/drop_caches >/dev/null; }
{
echo "read set: $(grep -c '"op":"r"' $RS) records"
drop; echo "memo-style, cold page cache:   $(python3 keelhash.py $RS --no-cache)"
echo "memo-style, warm page cache:   $(python3 keelhash.py $RS --no-cache)"
echo "memo-style, warm, again:       $(python3 keelhash.py $RS --no-cache)"
drop; echo "keel-hash first run (empty cache, cold page cache, 8 threads): $(python3 keelhash.py $RS --cache $C)"
drop; echo "keel-hash 2nd run, cold page cache (stat only): $(python3 keelhash.py $RS --cache $C)"
echo "keel-hash 3rd run, warm:        $(python3 keelhash.py $RS --cache $C)"
F=/home/user/excalidraw/packages/math/src/point.ts
cp $F ~/trace-tmp/point.ts.bak; echo "// edit" >> $F
echo "keel-hash after editing 1 file: $(python3 keelhash.py $RS --cache $C)"
echo "keel-hash == memo observe for every path (after the edit): $(python3 keelhash.py $RS --cache $C --verify)"
cp ~/trace-tmp/point.ts.bak $F; (cd /home/user/excalidraw && git status --short | head -3)
echo "after restoring the file (new mtime => 1 rehash, same sha): $(python3 keelhash.py $RS --cache $C --verify)"
} 2>&1 | tee results/hash.txt
