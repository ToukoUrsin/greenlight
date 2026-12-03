#!/bin/bash
# warm-hugetlb.sh: warm's typecheck driver (keel/warm/tsc_driver.js) served from memory clones, thp vs hugetlb template
# memory, measured with warm's own benchmark (keel/warm/bench_clones.py, body-only edits). Runs ON the celld sandbox.
# Needs ~/warm = a copy of keel/warm (from the control box: tar -C keel -czf w.tgz warm; boat scp w.tgz <id>:/home/user/; tar -xzf).
# usage: bash warm-hugetlb.sh [levels=1,4,8] [calls per level=16]   -> ~/keel/warm-clones-{thp,hugetlb}.json
set -euo pipefail
H="Authorization: Bearer $(cat ~/.keel-token)"; C=http://127.0.0.1:7070; LEVELS=${1:-1,4,8}; CALLS=${2:-16}
api(){ curl -s -H "$H" -X POST "$C$1" -d "$2"; }
cd ~/warm; mkdir -p mutants-body
if [ -z "$(ls mutants-body)" ]; then   # body-only = mutants warm measured as api_change=false; without that file: all mutants
  if [ -f results/bench_proc_4vcpu.json ]; then python3 -c 'import json; [print(r["id"]) for r in json.load(open("results/bench_proc_4vcpu.json"))["rows"] if not r["api_change"]]'; else ls mutants; fi |
    while read -r i; do ln -sfn "../mutants/$i" "mutants-body/$i"; done
fi
[ -f ~/fc/keel-guest-warm.ext4 ] || OUT=$HOME/fc/keel-guest-warm.ext4 EXTRA_DIRS=$HOME/warm:/warm bash ~/keel/substrate/mk-guest-image.sh | tail -1
curl -s -H "$H" $C/templates | grep -q '"wtsc"' || api /template '{"name":"wtsc","image":"'$HOME'/fc/keel-guest-warm.ext4","mem_mib":4096,"vcpus":2,"ready_timeout":300,"init":"cd /home/user/excalidraw && REPO=/home/user/excalidraw exec node --max-old-space-size=3072 /warm/tsc_driver.js --stdio"}' | head -c 300
for b in thp hugetlb; do
  api /backing '{"template":"wtsc","backing":"'$b'"}' >/dev/null
  for i in $(seq 1 60); do   # until a clone really runs on this backing (the thp copy of the template is made in the background)
    api /run '{"template":"wtsc","cmd":"true"}' | grep -q '"backing": "'$b'"' && break; sleep 1; done
  echo "$b: a probe clone reports $(api /run '{"template":"wtsc","cmd":"true"}' | grep -o '"backing": "[a-z0-9]*"')"
  TPL=wtsc python3 bench_clones.py mutants-body "$LEVELS" "$CALLS" | sed "s/^/$b conc /"
  cp bench_clones.json ~/keel/warm-clones-$b.json
done
grep -E 'HugePages_(Total|Free)|MemAvailable' /proc/meminfo
curl -s -H "$H" $C/stats | python3 -c 'import json,sys; d=json.load(sys.stdin); print("fallbacks to thp (pool too small for all parallel clones):", d["counters"].get("hugetlb_fallback_low_pool", 0))'
