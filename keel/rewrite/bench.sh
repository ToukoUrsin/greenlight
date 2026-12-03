#!/bin/bash
# Single-changed-file and full-repo timings: real ESLint command vs keel-lint, same workspace, outputs compared.
# Usage (keel-base sandbox, after build + certify.sh; nothing else running): bash bench.sh > bench.jsonl
REPO=${REPO:-/home/user/excalidraw}; OUT=${OUT:-/home/user/rw}
BIN=${KEEL_LINT:-$OUT/target/release/keel-lint}
export KEEL_MANIFEST=$OUT/manifest.json KEEL_STATS=/tmp/bench-stats.json
ARGS="--max-warnings=0 --ext .js,.ts,.tsx ."
cd "$REPO"
ms() { local s=$(date +%s%N); "$@"; local rc=$?; echo $(( ($(date +%s%N) - s) / 1000000 )) > /tmp/bench-ms; return $rc; }
one() { # label
  local label=$1 certs=/tmp/bench-certs.$$.$RANDOM
  ms node_modules/.bin/eslint $ARGS > /tmp/r.out 2> /tmp/r.err; local rrc=$? rms=$(cat /tmp/bench-ms)
  KEEL_CERTS=$certs ms "$BIN" eslint $ARGS > /tmp/m1.out 2> /tmp/m1.err; local m1rc=$? m1ms=$(cat /tmp/bench-ms); local st1=$(cat $KEEL_STATS)
  KEEL_CERTS=$certs ms "$BIN" eslint $ARGS > /tmp/m2.out 2> /tmp/m2.err; local m2rc=$? m2ms=$(cat /tmp/bench-ms); local st2=$(cat $KEEL_STATS)
  local same=true
  cmp -s /tmp/r.out /tmp/m1.out && cmp -s /tmp/r.err /tmp/m1.err && [ $rrc = $m1rc ] && cmp -s /tmp/r.out /tmp/m2.out && cmp -s /tmp/r.err /tmp/m2.err && [ $rrc = $m2rc ] || same=false
  echo "{\"case\":\"$label\",\"real_ms\":$rms,\"keel_first_ms\":$m1ms,\"keel_repeat_ms\":$m2ms,\"exit\":$rrc,\"identical\":$same,\"first\":$st1,\"repeat\":$st2}"
}
one "unchanged-base"
for f in packages/math/src/point.ts packages/common/src/utils.ts packages/excalidraw/data/restore.ts packages/element/src/binding.ts packages/excalidraw/components/App.tsx; do
  cp "$f" /tmp/bench-orig
  printf '\n// bench marker %s\n' "$RANDOM" >> "$f"          # new content, lint-clean
  one "edit-clean:$f"
  cp /tmp/bench-orig "$f"
  python3 - "$f" <<'PY'
import sys, re
p = sys.argv[1]; s = open(p).read()
i = [m.end() for m in re.finditer(r'^import [^;]*?;\n', s, re.M | re.S)][-1]
open(p, 'w').write(s[:i] + '\nconst unusedThing = 42;\n' + s[i:])
PY
  one "edit-unused-var:$f"
  cp /tmp/bench-orig "$f"
done
