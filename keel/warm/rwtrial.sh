#!/bin/bash
# rwtrial.sh: rw's keel-vitest (transform cache, worker-local loading) inside a warm Vitest worker vs stock, same machine/checkout.
# 3 starts of vtworker.mjs on 127.0.0.1:7721 (REPO ~/vt1, 3 forks): stock, keel-vitest empty cache, keel-vitest filled cache.
# Each: warmup_ms (the full base run), then rerun 8 single test files (rerun_ms), Tests line + exit per file, importers of 3 files.
# -> ~/warm/rwtrial.jsonl. Needs rewrite/deploy-vt.sh run for this sandbox (/home/user/rwvt).
cd ~/warm; OUT=~/warm/rwtrial.jsonl; rm -f $OUT; rm -rf ~/rwcache; mkdir -p ~/rwcache
FILES="packages/math/tests/line.test.ts packages/excalidraw/tests/flip.test.tsx packages/excalidraw/tests/export.test.tsx packages/excalidraw/tests/contextmenu.test.tsx packages/excalidraw/components/Stats/stats.test.tsx packages/excalidraw/tests/history.test.tsx packages/element/src/__tests__/transform.test.ts packages/excalidraw/tests/data/restore.test.ts"
one() {  # $1 = label, rest = env
  label=$1; shift
  # cwd = the repo: the preload finds vitest via process.cwd()/node_modules
  (cd ${RW_REPO:-/home/user/vt1} && exec env "$@" KEEL_VT_STATS=/home/user/warm/rwstats-$label.jsonl REPO=${RW_REPO:-/home/user/vt1} PORT=7721 VT_WORKERS=3 CI=true setsid node /home/user/warm/vtworker.mjs > /home/user/warm/rw-$label.log 2>&1 < /dev/null) & pid=$!
  for t in $(seq 1 200); do curl -s -m 3 127.0.0.1:7721/ | grep -q ready && break; sleep 3; done
  h=$(curl -s -m 5 127.0.0.1:7721/)
  for f in $FILES; do
    r=$(curl -s -m 600 127.0.0.1:7721/run -d "{\"delta\":{},\"files\":[\"$f\"],\"inject\":{},\"only\":[\"$f\"]}")
    python3 -c "
import json,sys,re; r=json.loads(sys.argv[1]); s=re.sub(r'\x1b\[[0-9;]*m','',r['stdout'])
t=[l.strip() for l in s.split('\n') if l.strip().startswith('Tests')]
print(json.dumps(dict(label='$label', file='$f', exit=r['exit'], tests=t[:1], rerun_ms=r['detail']['rerun_ms'], render_ms=r['detail']['render_ms'])))" "$r" >> $OUT
  done
  i=$(curl -s -m 60 127.0.0.1:7721/importers -d '{"files":["packages/math/src/line.ts","packages/element/src/frame.ts","packages/excalidraw/data/restore.ts"]}')
  python3 -c "import json,sys; h=json.loads(sys.argv[1]); i=json.loads(sys.argv[2]); print(json.dumps(dict(label='$label', warmup_ms=h['warmup_ms'], base_errors=h['base_errors'], importers=len(i['tests']), importers_sha=__import__('hashlib').sha1(json.dumps(i).encode()).hexdigest()[:10])))" "$h" "$i" >> $OUT
  pkill -f 'node /home/user/warm/vtworker.mjs'; sleep 3
}
one stock KEEL_VT=0
one rwfill NODE_OPTIONS=--import=/home/user/rwvt/vt/preload.mjs KEEL_VT_CACHE=/home/user/rwcache KEEL_VT_WATCH=1 KEEL_VT_RUNMODE=1
one rwhit NODE_OPTIONS=--import=/home/user/rwvt/vt/preload.mjs KEEL_VT_CACHE=/home/user/rwcache KEEL_VT_WATCH=1 KEEL_VT_RUNMODE=1
echo DONE >> $OUT
