#!/bin/bash
# demo.sh: "this warm process now also runs on N other machines". From the box (15 s for node on 4 targets):
#   bash mesh/demo.sh <src sandbox id> <src ipv6> <target id> [<target id> ...]        env: REQ=node|tsc  K=<clones per target>
# Each target has only the binaries (mesh/prep-target.sh): no template memory, no guest image. The script (0) checks the page
# server and the targets, (1) forgets anything cached on the targets (flush = first contact) and, on all targets at once,
# restores the warm template that lives on SRC and runs one request in it, (2) prints the line to read aloud, (3) runs the
# request again (pages now local), (4) fan-out: fetches the rest of the template memory and starts K clones per target at once
# from the local copy (Firecracker file backend: clones share pages), at most one running per core (the rest queue). REQ=tsc = warm typecheck against the 4 GB tsc template
# (fan-out off unless K is set: its memory is 2.6 GB of non-zero pages).
KEEL=$(cd "$(dirname "$0")/.." && pwd); BOAT=/home/ubuntu/.ascii/bin/boat; cd /tmp
SRC=$1; SRCIP=$2; shift 2; REQ=${REQ:-node}; T=$(mktemp -d /tmp/mesh-demo.XXXXXX)
if [ "$REQ" = tsc ]; then TPL=wtscp; KC=${K:-0}; PRE="python3 tsc_req.py > /tmp/mesh-tsc-files.json;"
  ARGS="--tpl wtscp --ws tsc --timeout 180 --message '{\"paths\":[\"packages/math/src/point.ts\"]}' --files /tmp/mesh-tsc-files.json"
else TPL=benchp; KC=${K:-16}; PRE=""
  ARGS="--tpl benchp --ws node --cmd 'node -e \"console.log(require(\\\"os\\\").uptime().toFixed(0), process.pid, 6*7)\"'"; fi
ex(){ $BOAT --no-update exec $1 --timeout 300 -- bash -lc "$2" | python3 -c 'import json,sys; sys.stdout.write(json.load(sys.stdin)["stdout"])'; }
rf(){ ex $1 "cd ~/keel-src/mesh; $PRE python3 remote_fork.py $2" > $T/$1.$3; }
say(){ python3 $KEEL/mesh/demo_say.py "$@"; }
ex $SRC "cd ~/keel-src/mesh; pgrep -f '[m]esh serve --root' >/dev/null || python3 remote_fork.py publish --tpl benchp --tpl wtscp >/dev/null; sleep 0.2; pgrep -f '[m]esh serve --root' >/dev/null && echo 'source $SRC ($SRCIP): page server up, template $TPL stays there' || echo 'source $SRC: PAGE SERVER DOWN (run mesh/publish.sh there)'" &
for id in "$@"; do ex $id "sudo sysctl -qw vm.unprivileged_userfaultfd=1; sudo chmod 666 /dev/kvm /dev/userfaultfd; test -x ~/keel-src/mesh/mesh || bash ~/keel-src/mesh/build.sh >/dev/null" & done; wait
t0=$(date +%s%N); for id in "$@"; do rf $id "run --src $SRCIP --flush --no-local $ARGS" fc & done; wait; t1=$(date +%s%N)
say fc $T $REQ $(( (t1-t0)/1000000 )) "$@"
for id in "$@"; do rf $id "run --src $SRCIP --no-local $ARGS" again & done; wait
say again $T $REQ 0 "$@"
if [ "$KC" -gt 0 ]; then
  for id in "$@"; do rf $id "fill --src $SRCIP --tpl $TPL --only mem > /tmp/mesh-demo-fill.json; python3 remote_fork.py run --src $SRCIP $ARGS --n $KC --parallel \$(nproc) --quiet; cat /tmp/mesh-demo-fill.json" fan & done; wait
  say fan $T $REQ $KC "$@"
fi
