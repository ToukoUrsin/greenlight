#!/bin/bash
# demo.sh: the substrate in ~1 minute, live. Run from the control box:
#   bash substrate/demo.sh [sandbox-id=bx_bb6r92te] [N=300]      (N=300: (b)+(b2) take ~15 s; N=1000: ~50 s)
# (a) forks one Boat sandbox the platform way and times it until a command has run in the fork   (costs ONE start; DEMO_FORK=0 skips)
# (b) N isolated microVM clones on ONE sandbox, each runs a real  node -e  with its own input; prints wall, p50, RAM per clone
# (b2) the same N inputs in clones of a VM where node is already running (forking a loaded process: what only a clone can do)
# (c) prompt: type any shell command, it runs in a fresh clone (own kernel, RAM, disk overlay), output + ms shown; empty line quits
# Works on a fresh fork of the sandbox too (starts celld there; the first calls then pay for lazy disk blocks: shown, not hidden).
# DEMO_FAULT_EVERY=k: the first try of every k-th clone is made to fail in celld, to show the retry (counted in the output).
# Last line: one sentence to read aloud. Never prints the bearer token (it stays in ~/.keel-token on the sandbox).
set -uo pipefail
SB=${1:-bx_bb6r92te}; N=${2:-300}; CONC=${DEMO_CONC:-32}; BACKING=${DEMO_BACKING:-hugetlb}
HERE=$(cd "$(dirname "$0")" && pwd); BOAT="/home/ubuntu/.ascii/bin/boat --no-update"; cd /tmp
ms(){ date +%s%3N; }
# run a bash line on a sandbox, print its stdout+stderr
run(){ $BOAT exec "$1" --timeout "${3:-600}" --json -- bash -lc "$2" 2>/dev/null | python3 -c 'import json,sys
for l in sys.stdin.read().strip().split("\n")[-1:]:
    try: d=json.loads(l)
    except ValueError: print(l); continue
    sys.stdout.write(d.get("stdout","")); sys.stdout.write(d.get("stderr",""))'; }
FORK=""; FORK_MS=""; RES_B=""; RES_Z=""; trap '[ -n "$FORK" ] && $BOAT delete "$FORK" --yes >/dev/null 2>&1' EXIT

echo "== 0. celld on $SB"
run "$SB" "curl -fsS -m 2 http://127.0.0.1:7070/health >/dev/null 2>&1 && echo 'celld already up' || bash ~/keel/substrate/run-celld.sh" 120
T=$(ms); run "$SB" "python3 ~/keel/substrate/demo_clones.py --one $(printf 'node -e "console.log(6*7)"' | base64 -w0)"; echo "   (first clone, as seen from here through boat exec: $(( $(ms) - T )) ms)"

echo; echo "== (a) the platform way: boat fork of one sandbox, until a command has run in the fork"
if [ "${DEMO_FORK:-1}" = 1 ]; then
  T=$(ms)
  FORK=$($BOAT fork "$SB" --no-env --wait --json 2>/dev/null | python3 -c 'import json,sys
i=""
for l in sys.stdin:
    try: d=json.loads(l)
    except ValueError: continue
    if d.get("id"): i=d["id"]
print(i)')
  T1=$(ms)
  if [ -n "$FORK" ]; then
    $BOAT rename "$FORK" "sub-demo-$FORK" >/dev/null 2>&1 || true
    OUT=$(run "$FORK" 'node -e "console.log(6*7)"' 120); T2=$(ms)
    FORK_MS=$(( T2 - T ))
    echo "   boat fork --wait: $(( T1 - T )) ms, + first command in the fork (node -e, prints $OUT): $(( T2 - T1 )) ms = $(( T2 - T )) ms for ONE isolated copy"
    $BOAT delete "$FORK" --yes >/dev/null 2>&1 && FORK=""
  else echo "   fork failed (no start budget?). Recorded: 4.5-10.7 s per fork (substrate/results/fork-*.json)"; fi
else echo "   skipped (DEMO_FORK=0). Recorded: 4.5-10.7 s per fork (substrate/results/fork-*.json)"; fi

clones(){   # $1 template: bench = a cold  node -e  process per clone; nodez = node was already running when the VM was snapshotted
  run "$SB" "cd ~/keel && (DEMO_FAULT_EVERY=${DEMO_FAULT_EVERY:-0} setsid nohup python3 substrate/demo_clones.py $N $CONC $BACKING $1 > ~/keel/demo.log 2>&1 < /dev/null &); echo started" 60 >/dev/null
  local SEEN=0 OUT; RES=""
  while :; do
    OUT=$(run "$SB" "tail -n +$((SEEN + 1)) ~/keel/demo.log" 60)
    if [ -n "$OUT" ]; then echo "$OUT" | grep -v '^{' ; SEEN=$(( SEEN + $(echo "$OUT" | wc -l) )); fi
    if echo "$OUT" | grep -q '^{\|Traceback\|failed'; then RES=$(echo "$OUT" | grep '^{' | tail -1); break; fi
    sleep 1
  done
  echo "$RES" | python3 -c 'import json,sys
try: d=json.loads(sys.stdin.read())
except ValueError: print("   demo_clones.py failed, see ~/keel/demo.log on the sandbox"); sys.exit(0)
print("   %d clones, %d correct outputs, %.1f s wall = %.0f clones/s (%d at a time)" % (d["clones"], d["correct_outputs"], d["wall_s"], d["clones_per_s"], d["concurrent"]))
print("   per clone: p50 %.0f ms end to end with %d running at once (the command itself %.0f ms)" % (d["p50_ms"], d["concurrent"], d["in_guest_node_p50_ms"]))
print("   RAM written per clone, MB, by template memory backing (hugetlb copies whole 2 MiB pages): %s; clones per backing: %s" % (d.get("ram_per_clone_mb_p50_by_backing"), d["backing"]))
print("   peak extra RAM for all running clones together: %.2f GB" % d["peak_extra_ram_gb_all_clones"])
if d.get("retried") or d.get("faults_injected"): print("   clones started a second time after a celld error: %d (errors injected on purpose: %d)" % (d["retried"], d.get("faults_injected", 0)))
if d.get("errors"): print("   errors:", d["errors"])'
}
echo; echo "== (b) $N isolated microVM clones on one sandbox, each starts a real process: node -e 'console.log(i*i, pid, ...)' with its own i"
clones bench; RES_B=$RES
echo; echo "== (b2) $N clones of a VM in which node was ALREADY RUNNING at snapshot time; each clone evaluates its own input (same JS)"
clones nodez; RES_Z=$RES
SBID=$SB DEMO_JSON=${DEMO_JSON:-$HERE/results/demo-last.json} FORK_MS=$FORK_MS RES_B=$RES_B RES_Z=$RES_Z python3 -c 'import json,os
try: b=json.loads(os.environ["RES_B"]); z=json.loads(os.environ["RES_Z"])
except ValueError: raise SystemExit(0)
f=os.environ.get("FORK_MS"); ram=lambda d: " / ".join("%s MB (%s)" % (v, k) for k, v in sorted((d.get("ram_per_clone_mb_p50_by_backing") or {}).items()))
out=os.environ.get("DEMO_JSON")
if out: json.dump({"measured_at": __import__("time").strftime("%Y-%m-%dT%H:%MZ", __import__("time").gmtime()), "sandbox": os.environ.get("SBID"), "platform_fork_until_first_command_s": int(f) / 1e3 if f else None, "cold_node_clones": b, "clones_of_running_node": z,
    "s_per_isolated_copy_platform_fork": int(f) / 1e3 if f else None, "s_per_isolated_copy_clone": round(b["wall_s"] / b["clones"], 4)}, open(out, "w"), indent=1)
print(); print("== SAY THIS: " + ("the platform forked ONE sandbox in %.1f s. " % (int(f) / 1e3) if f else "(platform fork not measured in this run.) ")
  + "keel made %d isolated microVM clones on one sandbox in %.1f s, each ran its own node process: %.0f ms each, %s of RAM each. " % (b["correct_outputs"], b["wall_s"], b["wall_s"] * 1e3 / b["clones"], ram(b))
  + "With node already running in the snapshot: %d clones in %.1f s, %.0f ms each, %s each." % (z["correct_outputs"], z["wall_s"], z["wall_s"] * 1e3 / z["clones"], ram(z)))'

if [ "${DEMO_NO_PROMPT:-0}" = 1 ]; then exit 0; fi
echo; echo "== (c) type a command: it runs in a fresh microVM clone that is thrown away afterwards (empty line quits)"
while IFS= read -r -e -p "clone> " CMD; do
  [ -z "$CMD" ] && break
  run "$SB" "python3 ~/keel/substrate/demo_clones.py --one $(printf '%s' "$CMD" | base64 -w0)" 300
done
