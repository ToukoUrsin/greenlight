#!/bin/bash
# celld-remote-test.sh <source ipv6> (on a TARGET sandbox that holds no template): apply mesh/celld-remote-template.patch to a copy
# of substrate/, start that celld on port 7079 with its own root, register the source's template benchp as a remote template,
# run 3 jobs through celld's normal /run. Proves "celld takes a remote template directly"; substrate/ itself is not touched.
SRC=$1; S=~/keel-src; T=$(cat ~/.keel-token); H="Authorization: Bearer $T"
python3 -c "import shutil; shutil.rmtree('$HOME/keel-src/sub-p', ignore_errors=True); shutil.copytree('$HOME/keel-src/substrate', '$HOME/keel-src/sub-p')"
patch -s $S/sub-p/celld.py < $S/mesh/celld-remote-template.patch || exit 1
pkill -f '[s]ub-p/celld.py'; sleep 0.2; fusermount3 -u ~/keel/celld-remote/templates/benchp/mnt 2>/dev/null
python3 -c "import shutil; shutil.rmtree('$HOME/keel/celld-remote', ignore_errors=True)"
KEEL_ROOT=~/keel/celld-remote CELLD_ROOT=~/keel/celld-remote CELLD_PORT=7079 CELLD_BIND=::1 CELLD_HUGE=0 KEEL_MESH_BIN=$S/mesh/mesh nohup setsid python3 $S/sub-p/celld.py > /tmp/celld-remote.log 2>&1 < /dev/null &
for i in $(seq 1 50); do curl -fsS -m 1 http://[::1]:7079/health >/dev/null 2>&1 && break; sleep 0.1; done
echo "register:"; curl -s -H "$H" -X POST http://[::1]:7079/template/remote -d '{"name":"benchp","src":"'$SRC'","ws":"node"}' | python3 -c 'import json,sys; o=json.load(sys.stdin); print({k:o.get(k) for k in ("name","register_ms","remote","error")})'
for i in 1 2 3; do curl -s -H "$H" -X POST http://[::1]:7079/run -d '{"template":"benchp","cmd":"node -e \"console.log(6*7)\""}' | python3 -c 'import json,sys; o=json.load(sys.stdin); print("run", {k:o.get(k) for k in ("exit","stdout","error")}, o.get("timings"))'; done
pkill -f '[s]ub-p/celld.py'; tail -3 /tmp/celld-remote.log
