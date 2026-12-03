#!/usr/bin/env bash
# race/copy-baseline.sh <run-dir> [machines]: new run dir holding only the baseline side of <run-dir> (calls, outputs, cpu, pool),
# so the keel side can be replayed again (race/rerun-side.sh <new> keel) without touching the original result. Prints the new dir.
set -euo pipefail
S=$(cd "$1" && pwd); R=$(cd "$(dirname "$0")" && pwd)
D=$R/results/$(date -u +%Y%m%dT%H%M%SZ)-keelrerun; mkdir -p $D/outs $D/mismatch
cp $S/calls-baseline.jsonl $S/pool.json $D/; cp $S/cpu-*.json $D/ 2>/dev/null || true
cp $S/mismatch/baseline-* $D/mismatch/ 2>/dev/null || true
python3 - $S $D <<'EOF'
import json, os, shutil, sys
s, d = sys.argv[1], sys.argv[2]
for l in open(s + "/calls-baseline.jsonl"):
    r = json.loads(l)
    p = os.path.join(s, "outs", str(r.get("out_sha")))
    if r.get("kind") == "call" and os.path.exists(p):
        shutil.copy(p, os.path.join(d, "outs"))
EOF
echo "${2:-large:3}" > $D/keel-machines.txt
echo "baseline copied from $(basename $S)" > $D/NOTE.txt
echo $D
