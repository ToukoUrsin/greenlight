#!/bin/bash
# a-dies2.sh <src id> <src ipv6> <second id> <second ipv6> <target id>: a second source. From the box.
# The second machine holds a complete copy (remote_fork.py fill) and serves it (remote_fork.py serve). The target is given both
# addresses (--src A,S). Then the source's page server is killed: the target's next clones, a request whose pages it never fetched,
# and a first contact from nothing are all served by the second machine. Own port (7172) and cache root: disturbs nothing else.
BOAT=/home/ubuntu/.ascii/bin/boat; cd /tmp; SRC=$1; SRCIP=$2; SEC=$3; SECIP=$4; DST=$5
x(){ $BOAT --no-update exec $1 --timeout 300 -- bash -lc "$2" | python3 -c 'import json,sys; o=json.load(sys.stdin); print(o["stdout"].rstrip() + ("\n[stderr] " + o["stderr"].strip() if o["stderr"].strip() else ""))'; }
RF="cd ~/keel-src/mesh; export MESH_PORT=7172 MESH_ROOT=/home/user/keel/mesh-die; python3 remote_fork.py"
SUM="python3 -c 'import json,sys; o=json.loads(sys.stdin.read().splitlines()[0]); u=o.get(\"uffd\") or {}; print(\"   -> exit\", o[\"exit\"], \"out\", repr((o.get(\"stdout\") or \"\").strip()[:40]), \"ms\", o.get(\"first_result_ms\", o.get(\"total_ms\")), \"pages fetched on fault\", u.get(\"fault_remote_fetches\"), \"MB\", round((u.get(\"rx_bytes_fault\",0)+u.get(\"rx_bytes_prefetch\",0))/1e6,1), \"served by source #\", u.get(\"source_index\"), \"err\", repr((o.get(\"stderr\") or o.get(\"error\") or u.get(\"error\") or \"\")[:90]))'"
NODE="--cmd 'node -e \"console.log(6*7)\"'"; BOTH="$SRCIP,$SECIP"
x $SRC "pkill -f '[m]esh serve.*717[2]'" >/dev/null   # own exec: a pattern in the same command line as the start would match it
x $SRC "sudo ufw allow 7172/tcp >/dev/null; cd ~/keel-src/mesh; (MESH_TOKEN=\$(cat ~/.keel-token) nohup ./mesh serve --root ~/keel/mesh/pub --port 7172 >/dev/null 2>&1 &) ; sleep 0.3; echo 'source #0 (A): page server up'"
echo "1. second machine: one clone (gets the working sets), fill, serve:"; x $SEC "$RF run --src $SRCIP --tpl benchp --ws node $NODE | $SUM; $RF fill --src $SRCIP --tpl benchp | cut -c1-200; $RF serve --tpl benchp"
echo "2. target, both sources alive, first contact (from nothing):"; x $DST "$RF run --src $BOTH --tpl benchp --flush --no-local --ws node $NODE | $SUM"
x $SRC "pkill -f '[m]esh serve.*7172'; echo 'source #0 (A): page server KILLED'"
echo "3. target, same request, 5 clones (a clone touches 20-40 pages outside the working set, not the same ones every time):"; x $DST "for i in 1 2 3 4 5; do $RF run --src $BOTH --tpl benchp --no-local --ws node $NODE | $SUM; done"
echo "4. target, a request whose pages it never fetched (git --version):"; x $DST "$RF run --src $BOTH --tpl benchp --no-local --ws node --timeout 20 --cmd 'git --version' | $SUM"
echo "5. target, first contact from nothing with only the second source alive:"; x $DST "$RF run --src $BOTH --tpl benchp --flush --no-local --ws node $NODE | $SUM"
x $SEC "pkill -f '[m]esh serve.*7172'; echo 'second source: page server stopped (cleanup)'"
