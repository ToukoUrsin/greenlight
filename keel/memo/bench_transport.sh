#!/usr/bin/env bash
# memo/bench_transport.sh [N]: per-call overhead of running 'true' from this box: keel lib (one keep-alive HTTPS conn to keeld)
# vs keel CLI (new process + new TLS conn per call) vs boat exec (one CLI call per command).
N=${1:-30}; HERE=$(cd "$(dirname "$0")" && pwd); ID=${KEEL_SANDBOX:-bx_a3w8px9r}
echo "keel lib, persistent connection, mode=cold (really runs true in the session overlay):"; python3 $HERE/keelclient.py bench-transport $N cold
echo "keel lib, persistent connection, memo hit:"; python3 $HERE/keelclient.py bench-transport $N auto
python3 - "$N" "$ID" "$HERE" <<'EOF'
import subprocess, sys, time, json
n, sid, here = int(sys.argv[1]), sys.argv[2], sys.argv[3]
def t(cmd, k):
    xs = []
    for _ in range(k):
        a = time.time(); subprocess.run(cmd, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, cwd='/tmp'); xs.append((time.time() - a) * 1000)
    xs.sort(); return dict(n=k, p50_ms=round(xs[k // 2], 1), min_ms=round(xs[0], 1), p90_ms=round(xs[int(k * .9)], 1))
print('keel CLI (process per call):', json.dumps(t([here + '/keel', 'exec', '-s', 'transport', '--', 'true'], min(n, 15))))
print('boat exec true:', json.dumps(t(['/home/ubuntu/.ascii/bin/boat', '--no-update', 'exec', sid, '--', 'true'], min(n, 15))))
EOF
