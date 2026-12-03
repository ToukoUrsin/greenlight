#!/bin/bash
# rewrite/shim_rerun.sh [workdir=/home/user/rwso]: after shim_oracle.py finished, rerun the rows that were not byte-identical
# (first pass: Corepack's one-time download notice landed in whichever run used pnpm first) and keep the first pass in results.pass1.jsonl.
W=${1:-/home/user/rwso}; cd $W
cp results.jsonl results.pass1.jsonl
python3 - <<'EOF'
import json
rows=[json.loads(l) for l in open('results.jsonl') if l.strip()]
keep=[r for r in rows if r.get('skipped') or (r.get('equal') and r.get('equal_repeat'))]
open('results.jsonl','w').write(''.join(json.dumps(r)+'\n' for r in keep)); print('rerun', len(rows)-len(keep))
EOF
sudo rm -rf diff; python3 /home/user/rwdist/shim_oracle.py $W/steps.json $W 4
