#!/bin/bash
# fanout.sh: does clone throughput scale by forking the sandbox? (one sandbox is capped by serialized nested page faults)
# usage: bash substrate/fanout.sh <sandbox-id> [N forks=3] [secs=15] [conc=8]    costs N starts; forks are deleted at the end
# 1. parent alone: throughput.py   2. boat fork N times, start celld on each from the forked disk (template "bench" comes along)
# 3. parent + N forks at the same time: throughput.py   -> results/fanout-<stamp>.json
# NOTE (measured here, "fork_state" in the result): a fork does not get the parent's live disk. A marker the parent rewrote and
# fsynced every 0.25 s for 20 s before the fork request was missing on 3/3 forks; forks match the sandbox's periodic snapshot
# (lastSnapshotAttemptAt in `boat list`, about every 2 min). So build the template at least ~2 min before running this.
set -euo pipefail
HERE=$(cd "$(dirname "$0")" && pwd); SB=${1:?sandbox id}; N=${2:-3}; SECS=${3:-15}; CONC=${4:-8}
BOAT="/home/ubuntu/.ascii/bin/boat --no-update"; cd /tmp
STAMP=$(date -u +%Y%m%dT%H%M%S); RES=$HERE/results; mkdir -p "$RES"; W=$(mktemp -d /tmp/sub-fanout.XXXX)
run(){ $BOAT exec "$1" --timeout 300 --json -- bash -lc "$2" | python3 -c 'import json,sys; d=json.loads(sys.stdin.read().strip().split("\n")[-1]); sys.stdout.write(d.get("stdout",""))'; }
# fork-state probe: the parent writes+fsyncs its clock into a marker 4x per second; each fork reports the marker it sees
run "$SB" "rm -f ~/keel/fork-marker; setsid nohup sh -c 'for i in \$(seq 400); do date +%s.%N > ~/keel/fork-marker; sync ~/keel/fork-marker; sleep 0.25; done' >/dev/null 2>&1 </dev/null & echo started" >/dev/null
run "$SB" "sync; cd ~/keel/substrate && python3 throughput.py --secs $SECS --conc $CONC --warm 5 --check" | tail -1 > "$W/alone.json"
echo "parent alone: $(cat $W/alone.json)"
run "$SB" "date +%s.%N" > "$W/t-before-fork"
for i in $(seq 1 "$N"); do ( $BOAT fork "$SB" --no-env --wait --json | python3 -c 'import json,sys
i=""
for l in sys.stdin:
    try: d=json.loads(l)
    except ValueError: continue
    if d.get("id"): i=d["id"]
print(i)' > "$W/fork$i.id" ) & done; wait
FORKS=$(cat "$W"/fork*.id | grep . || true); echo "forks: $FORKS"
for f in $FORKS; do ( $BOAT rename "$f" "sub-fanout-$f" >/dev/null 2>&1 || true
  run "$f" "cat ~/keel/fork-marker 2>/dev/null || echo missing" | tail -1 > "$W/marker-$f"
  run "$f" "cd ~/keel/substrate && bash run-celld.sh >/dev/null && python3 throughput.py --secs 1 --conc 1 --warm 60 --check" | tail -1 > "$W/warm-$f.json" ) & done; wait
run "$SB" "date +%s.%N" > "$W/t-after-fork"
for f in $FORKS; do echo "warm-up on $f: $(cat $W/warm-$f.json)"; done
for s in $SB $FORKS; do ( run "$s" "cd ~/keel/substrate && python3 throughput.py --secs $SECS --conc $CONC" | tail -1 > "$W/together-$s.json" ) & done; wait
for f in $FORKS; do $BOAT delete "$f" --yes >/dev/null 2>&1 || echo "WARNING: could not delete $f"; done
python3 - "$W" "$RES/fanout-$STAMP.json" <<'E'
import glob, json, sys
w, out = sys.argv[1], sys.argv[2]
alone = json.load(open(w + "/alone.json")); tog = [json.load(open(f)) for f in sorted(glob.glob(w + "/together-*.json")) if open(f).read().strip()]
res = {"parent_alone": alone, "together": tog, "sandboxes": len(tog), "sum_clones_per_s": round(sum(t["clones_per_s"] for t in tog), 1),
       "scaling_vs_parent_alone": round(sum(t["clones_per_s"] for t in tog) / alone["clones_per_s"], 2), "warmup": [json.load(open(f)) for f in sorted(glob.glob(w + "/warm-*.json")) if open(f).read().strip()],
       "fork_state": {"parent_clock_before_fork_request": open(w + "/t-before-fork").read().strip(), "parent_clock_after_forks_ready": open(w + "/t-after-fork").read().strip(),
                      "marker_seen_on_each_fork (parent clock, rewritten+fsynced every 0.25 s)": [open(f).read().strip() for f in sorted(glob.glob(w + "/marker-*"))]}}
json.dump(res, open(out, "w"), indent=1)
print("parent alone: %s clones/s | %d sandboxes together: %s clones/s (%s) | scaling %sx" % (alone["clones_per_s"], len(tog), res["sum_clones_per_s"], [t["clones_per_s"] for t in tog], res["scaling_vs_parent_alone"]))
print("fork state:", json.dumps(res["fork_state"]))
for x in res["warmup"]: print("fork check:", x.get("cpu_model"), json.dumps(x.get("check")), "errors", x.get("errors"), x.get("first_error"))
print("wrote", out)
E
