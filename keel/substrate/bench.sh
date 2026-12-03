#!/bin/bash
# bench.sh: celld numbers + both baselines. Run from the control box (needs the boat CLI); heavy work runs on the sandbox.
# usage: bash substrate/bench.sh <sandbox-id> [--quick] [--forks N] [--forks-only]   (N boat forks = N starts; default 3, 0 = skip)
#        (a fork carries the parent's last periodic snapshot, ~2 min cadence, not its live disk: see fanout.sh)
#        --forks-only: skip step 1 (reuses the newest results/bench-*.json for the report) and run only the fork baseline + fan-out
# 1. on the sandbox: bench.py = clone-per-call vs plain fork+exec of the same command, p50/p99, clones/s, max live, pages/call
# 2. from here:      boat fork --wait + boat exec true on each fresh fork (the platform's own "new machine per call")
# 3. on each fork:   fanout_probe.py = restore clones from the template snapshotted on the parent (other host / CPU?)
set -euo pipefail
HERE=$(cd "$(dirname "$0")" && pwd); SB=${1:?sandbox id}; shift
QUICK=""; FORKS=3; FORKS_ONLY=""
while [ $# -gt 0 ]; do case $1 in --quick) QUICK=--quick;; --forks) FORKS=$2; shift;; --forks-only) FORKS_ONLY=1;; esac; shift; done
BOAT="/home/ubuntu/.ascii/bin/boat --no-update"; cd /tmp
STAMP=$(date -u +%Y%m%dT%H%M%S); RES=$HERE/results; mkdir -p "$RES"
bx(){ local id=$1 to=$2; shift 2; $BOAT exec "$id" --timeout "$to" --json -- bash -lc "$*"; }
out(){ python3 -c 'import json,sys; d=json.loads(sys.stdin.read().strip().split("\n")[-1]); sys.stdout.write(d.get("stdout","")); sys.stderr.write(d.get("stderr",""))'; }
ms(){ echo $(( ($(date +%s%N) - $1) / 1000000 )); }

tar -C "$HERE/.." -czf /tmp/sub-substrate.tgz --exclude results substrate
$BOAT scp /tmp/sub-substrate.tgz "$SB":/home/user/sub-substrate.tgz >/dev/null 2>&1
$BOAT scp "$HERE/../.keel-token" "$SB":/home/user/.keel-token >/dev/null 2>&1
bx "$SB" 900 'mkdir -p ~/keel && tar -C ~/keel -xzf ~/sub-substrate.tgz && cd ~/keel/substrate && { [ -f ~/fc/keel-guest.ext4 ] || bash mk-guest-image.sh; } && bash run-celld.sh' | out
if [ -n "$FORKS_ONLY" ]; then
  cp "$(ls -t "$RES"/bench-*.json | head -1)" "$RES/bench-$STAMP.json"
  bx "$SB" 300 'python3 ~/keel/substrate/fanout_probe.py bench >/dev/null; sync' | out   # template must exist and restore on the parent first
else
echo "== celld bench on $SB =="
bx "$SB" 3000 "cd ~/keel/substrate && python3 bench.py $QUICK --out ~/keel/bench-results.json > ~/keel/bench.log 2>&1; tail -3 ~/keel/bench.log; sync" | out
bx "$SB" 60 'cat ~/keel/bench-results.json' | out > "$RES/bench-$STAMP.json"
fi

echo "== baseline: boat fork --wait + boat exec true, and fan-out restore on the fork =="
: > "$RES/fork-$STAMP.jsonl"
for i in $(seq 1 "$FORKS"); do
  t=$(date +%s%N); F=$($BOAT fork "$SB" --no-env --wait --json | python3 -c 'import json,sys
i=""
for l in sys.stdin:
    try: d=json.loads(l)
    except ValueError: continue
    if d.get("id"): i=d["id"]
print(i)'); fork_ms=$(ms $t)
  [ -n "$F" ] || { echo "fork failed"; break; }
  $BOAT rename "$F" "sub-fork-$i" >/dev/null 2>&1 || true
  t=$(date +%s%N); $BOAT exec "$F" --timeout 60 --json -- true >/dev/null; exec1_ms=$(ms $t)
  t=$(date +%s%N); $BOAT exec "$F" --timeout 60 --json -- true >/dev/null; exec2_ms=$(ms $t)
  t=$(date +%s%N); $BOAT exec "$F" --timeout 60 --json -- true >/dev/null; exec3_ms=$(ms $t)
  probe=$(bx "$F" 600 'cd ~/keel/substrate && python3 fanout_probe.py bench' | out 2>/dev/null | tail -1)
  [ -n "$probe" ] || probe='{"error":"no probe output"}'
  echo "{\"fork\":\"$F\",\"fork_wait_ms\":$fork_ms,\"first_exec_true_ms\":$exec1_ms,\"exec_true_ms\":[$exec2_ms,$exec3_ms],\"fanout\":$probe}" | tee -a "$RES/fork-$STAMP.jsonl"
  $BOAT delete "$F" --yes >/dev/null 2>&1 || echo "WARNING: could not delete $F"
done
python3 "$HERE/report.py" "$RES/bench-$STAMP.json" "$RES/fork-$STAMP.jsonl" | tee "$RES/report-$STAMP.md"
cp "$RES/report-$STAMP.md" "$RES/report-latest.md"
