#!/bin/bash
# runs ON the sandbox (called by spec/deploy3.sh): warm tsc drivers, warm test handler, handler registration in the local keeld
NW=${1:-2}; NF=${2:-3}
bash /home/user/memo/warm-local.sh 2 > /home/user/spec/warm-local.log 2>&1
mkdir -p /home/user/warmtest && tar xzf /home/user/testd-pack.tgz -C /home/user/warmtest
python3 - <<'EOF'
p = '/home/user/warmtest/testd.py'; s = open(p).read()
a = "    def do_POST(self):\n"
if "startswith('/reset')" not in s:
    assert a in s
    s = s.replace(a, a + "        if self.path.startswith('/reset'):\n            if not self.auth(): return\n            with MLOCK: MEMO.clear()\n            return self.reply(200, {'ok': True, 'memo_entries': 0})\n", 1)
    open(p, 'w').write(s)
EOF
bash /home/user/warmtest/testd-local.sh $NW $NF > /home/user/spec/testd-local.log 2>&1
echo "testd: $(tail -1 /home/user/spec/testd-local.log | cut -c1-260)"
python3 - <<'EOF'
import json, sys, subprocess, urllib.request
sys.path.insert(0, '/home/user/memowarm'); import patterns
tok = subprocess.check_output(['sudo', 'cat', '/var/keel/token']).decode().strip()
H = [{"name": "memo-test-1", "pattern": patterns.TEST, "tool": "test", "url": "http://127.0.0.1:7091", "how": "warm-proc", "argv": [], "timeout_s": 600}]
H += [{"name": "memo-tsc-%d" % i, "pattern": "^\\s*pnpm (run )?test:typecheck\\s*$", "tool": "typecheck", "url": "http://127.0.0.1:708%d" % i, "how": "warm-proc",
       "argv": [], "timeout_s": 300, "hedge_ms": 1000} for i in (1, 2)]
r = urllib.request.Request('http://127.0.0.1:8780/handlers', data=json.dumps({"replace": H}).encode(), method='POST',
                           headers={'Authorization': 'Bearer ' + tok, 'Content-Type': 'application/json'})
print('handlers:', urllib.request.urlopen(r).read()[:120])
EOF
curl -s localhost:8781/health
