#!/bin/bash
# a-dies.sh <src id> <src ipv6> <target id>: what a target can still do when the source's page server dies. From the box.
# Uses its own page server (port 7172) and its own cache root on the target, so it disturbs nothing else.
BOAT=/home/ubuntu/.ascii/bin/boat; cd /tmp; SRC=$1; SRCIP=$2; DST=$3
x(){ $BOAT --no-update exec $1 --timeout 200 -- bash -lc "$2" | python3 -c 'import json,sys; o=json.load(sys.stdin); print(o["stdout"].rstrip() + ("\n[stderr] " + o["stderr"].strip() if o["stderr"].strip() else ""))'; }
RF="cd ~/keel-src/mesh; export MESH_PORT=7172 MESH_ROOT=/home/user/keel/mesh-die; python3 remote_fork.py"
SUM="python3 -c 'import json,sys; o=json.loads(sys.stdin.read().splitlines()[0]); u=o.get(\"uffd\") or {}; print(\"   -> mode\", o.get(\"mode\"), \"exit\", o[\"exit\"], \"out\", repr((o.get(\"stdout\") or \"\").strip()[:40]), \"ms\", o.get(\"total_ms\"), \"remote fetches\", u.get(\"fault_remote_fetches\"), \"source\", u.get(\"source_index\"), \"fail_page\", u.get(\"fail_page\"), \"in_ws\", u.get(\"fail_in_ws\"), \"err\", repr((o.get(\"stderr\") or o.get(\"error\") or u.get(\"error\") or \"\")[:90]))'"
NODE="--cmd 'node -e \"console.log(6*7)\"'"
up(){ x $SRC "sudo ufw allow 7172/tcp >/dev/null; cd ~/keel-src/mesh; (MESH_TOKEN=\$(cat ~/.keel-token) nohup ./mesh serve --root ~/keel/mesh/pub --port 7172 >/dev/null 2>&1 &) ; sleep 0.3; echo page server up"; }
down(){ x $SRC "pkill -f '[m]esh serve.*7172'; echo page server KILLED"; }
up
echo "1. first contact on target (working set prefetch), node -e:"; x $DST "$RF run --src $SRCIP --tpl benchp --flush --no-local --ws node $NODE | $SUM"
down
echo "2. same request again, source dead (pages are in the local cache), 5 clones:"; x $DST "for i in 1 2 3 4 5; do $RF run --src $SRCIP --tpl benchp --no-local --ws node $NODE | $SUM; done"
echo "3. a request whose pages were never fetched (git --version), source dead:"; x $DST "$RF run --src $SRCIP --tpl benchp --no-local --ws node --timeout 20 --cmd 'git --version' | $SUM"
up
echo "4. source back: fill the whole template (mem + disk), then kill the source again:"; x $DST "$RF fill --src $SRCIP --tpl benchp | cut -c1-230"
down
echo "5. never-fetched request after the fill, source dead (plain file restore):"; x $DST "$RF run --src $SRCIP --tpl benchp --timeout 20 --cmd 'git --version' | $SUM; $RF run --src $SRCIP --tpl benchp $NODE --n 5 | tail -1"
