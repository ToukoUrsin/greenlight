#!/usr/bin/env bash
# claims/run.sh <claim-id> [--full] [--here]
#
# Reruns one claim from claims/claims.json and says whether the number came back.
# Default (cheap, no sandboxes): copy the repo the way it would be published (docs/gitignore.proposed excluded) to a fresh
#   directory, recompute the claim's result file from the raw recorded data with the owner's own script, rebuild the claims
#   there with claims/build.py and compare baseline/keel numbers to the published claims.json.
#   Claims whose result file IS the raw measurement (no summarising step) are re-read and checked the same way.
# --full: run the owner's full measurement command (the "repro" field) instead. Most need a Boat sandbox: set SANDBOX=<id>
#   (fills <...sandbox id> / <id>); a full rerun measures again, so numbers move by run-to-run noise.
# --here: work in this checkout instead of a copy (only for full reruns that must write into the owner's results/).
# Examples: bash claims/run.sh race.n10_xlarge ; bash claims/run.sh sub.clone ; SANDBOX=bx_xxx bash claims/run.sh sub.clone --full
set -euo pipefail
ID=${1:-}
if [ -z "$ID" ]; then echo "usage: claims/run.sh <claim-id> [--full] [--here]"; python3 -c "import json;print(' '.join(c['id'] for c in json.load(open('$(dirname "$0")/claims.json'))['claims']))"; exit 2; fi
shift; FULL=""; HEREMODE=""
for a in "$@"; do case $a in --full) FULL=1;; --here) HEREMODE=1;; esac; done
SRC=$(cd "$(dirname "$0")/.." && pwd)
# an id of mine that an owner now publishes under its own id resolves to the owner's id (claims.json "aliases")
ID=$(python3 -c "import json,sys; d=json.load(open(sys.argv[1])); print(d.get('aliases',{}).get(sys.argv[2], sys.argv[2]))" "$SRC/claims/claims.json" "$ID")
python3 -c "import json,sys; sys.exit(0 if sys.argv[2] in [c['id'] for c in json.load(open(sys.argv[1]))['claims']] else 1)" "$SRC/claims/claims.json" "$ID" \
  || { echo "unknown claim id: $ID"; exit 2; }

if [ -n "$HEREMODE" ]; then W=$SRC; elif [ -n "${KEEL_CLAIM_COPY:-}" ] && [ -d "${KEEL_CLAIM_COPY}" ]; then
  W=$KEEL_CLAIM_COPY   # run-all: one shared copy (made once, niced), claims run one at a time; never removed here
else
  W=$(mktemp -d /tmp/keel-claim-XXXXXX)
  [ -n "${KEEP:-}" ] || trap 'cd /tmp && rm -rf "$W"' EXIT   # KEEP=1 keeps the copy for inspection
  rsync -a --exclude .git --exclude-from="$SRC/docs/gitignore.proposed" "$SRC/" "$W/" || { rc=$?; [ $rc -eq 24 ] || exit $rc; }   # 24 = a file vanished while copying (owners still writing)
  echo "fresh copy: $W ($(du -sh "$W" | cut -f1))"
fi
cd "$W"

recompute() {
  case $1 in
    race.queue)
      python3 race/report.py race/results/20261203T103304Z --keel-machines xlarge:1 >/dev/null;;
    race.n10*|race.n100*|race.final*|race.latest*)
      # the run directory the published claim was read from
      d=$(python3 -c "import json,os,sys; print(os.path.dirname([c for c in json.load(open('claims/claims.json'))['claims'] if c['id']==sys.argv[1]][0]['result_file']))" "$1")
      m=$(cat "$d/keel-machines.txt" 2>/dev/null || echo large:3)
      python3 race/report.py "$d" --keel-machines "$m" >/dev/null;;
    race.micro*)
      d=$(grep -o 'micro-[0-9]*T[0-9]*Z' race/results/micro-log.md | tail -1); m=$(cat race/results/$d/keel-machines.txt)
      python3 race/report.py race/results/$d --keel-machines "$m" >/dev/null && python3 race/micro_summary.py race/results/$d >/dev/null;;
    wl.*)
      # workload's own repro pins the trace list (WL_TRACE_LIST=workload/results/traces-1225.txt); other wl ids re-read their file
      cmd=$(python3 -c "import json,sys; print([c for c in json.load(open('claims/claims.json'))['claims'] if c['id']==sys.argv[1]][0]['repro'].split('   #')[0])" "$ID")
      case "$cmd" in WL_TRACE_LIST=*) bash -c "$cmd" >/dev/null;; *) echo "(no summarising step: the result file is the raw measurement; re-reading it)";; esac;;
    sub.*)
      b=$(ls substrate/results/bench-*.json | sort | tail -1); s=$(basename "$b" .json); s=${s#bench-}
      python3 substrate/report.py "$b" "substrate/results/fork-$s.jsonl" > substrate/results/report-latest.md;;
    rw.lint_oracle_v2)
      python3 rewrite/oracle_summary.py rewrite/results/oracle2 > rewrite/results/oracle-v2-summary.json;;
    spec.sim)
      # needs the exact trace set the published loo.json used; spec/results/loo.json records only n_traces, not the names,
      # and workload/traces files are rewritten in place, so neither a count nor mtimes pin it. Recompute only when a list exists.
      if python3 -c "import json,sys; sys.exit(0 if json.load(open('spec/results/loo.json')).get('traces') else 1)"; then
        T=$(mktemp -d); python3 -c "import json; [print(t) for t in json.load(open('spec/results/loo.json'))['traces']]" | while read -r t; do cp "workload/traces/$(basename "$t")" "$T/"; done
        timeout 600 python3 spec/specmodel.py loo --traces "$T" >/dev/null
      else
        echo "(no summarising step: the result file is the raw measurement; re-reading it) spec.sim: loo.json has no trace list, so the model run is not recomputed"
      fi;;
    *) echo "(no summarising step: the result file is the raw measurement; re-reading it)";;
  esac
}

if [ -n "$FULL" ]; then
  CMD=$(python3 -c "import json,sys; print([c for c in json.load(open('claims/claims.json'))['claims'] if c['id']==sys.argv[1]][0]['repro'].split('   #')[0])" "$ID")
  if echo "$CMD" | grep -q '<'; then
    [ -n "${SANDBOX:-}" ] || { echo "needs a sandbox: SANDBOX=<id> bash claims/run.sh $ID --full   (command: $CMD)"; exit 2; }
    CMD=$(echo "$CMD" | sed -E "s/<[^>]*(sandbox id|id)>/$SANDBOX/g")
  fi
  echo "full rerun: $CMD"
  bash -c "$CMD"
else
  recompute "$ID"
fi

BEFORE=$(mktemp /tmp/keel-claims-before-XXXX.json); cp "$SRC/claims/claims.json" "$BEFORE"
if [ -n "$HEREMODE" ] || [ -n "${KEEP:-}" ] || [ -n "${KEEL_CLAIM_COPY:-}" ]; then trap 'rm -f "$BEFORE"' EXIT; else trap 'cd /tmp && rm -rf "$W" "$BEFORE"' EXIT; fi
python3 claims/build.py >/dev/null
python3 - "$BEFORE" claims/claims.json "$ID" "$FULL" <<'EOF'
import json, sys
old = {c["id"]: c for c in json.load(open(sys.argv[1]))["claims"]}
new = {c["id"]: c for c in json.load(open(sys.argv[2]))["claims"]}
cid, full = sys.argv[3], sys.argv[4]
o, n = old[cid], new.get(cid, {})
def same(a, b):
    if a is None or b is None: return a == b
    return abs(a - b) <= 0.01 * max(abs(a), abs(b), 1e-9)
print(f"{cid}: {o.get('claim','')[:110]}")
for k in ("baseline", "ours", "ratio", "equal_outputs", "verdict"):
    print(f"  {k:14} published={o.get(k)!s:28} rerun={n.get(k)!s}")
if n.get("status") != "measured":
    print("RESULT: NOT REPRODUCED (" + n.get("error", n.get("status", "?")) + ")"); sys.exit(1)
ok = same(o.get("baseline"), n.get("baseline")) and same(o.get("ours"), n.get("ours"))
if full:
    print("RESULT: " + ("same numbers" if ok else "new measurement (compare ratio and verdict; noise expected)") + f", verdict {o.get('verdict')} -> {n.get('verdict')}")
else:
    print("RESULT: " + ("REPRODUCED from raw data" if ok else "DIFFERS from published claims.json")); sys.exit(0 if ok else 1)
EOF
