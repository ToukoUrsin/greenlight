#!/usr/bin/env python3
"""memo/bench_vitest.py: full suite as agents run it ('timeout 900 npx vitest run 2>&1 | tail -15'), same edit in 3 sessions:
two on one machine at once (dedupe: one run, one waiter), then one on another machine (state memo replicated), vs cold."""
import sys, os, json, time, threading, hashlib, re
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'workload'))
import normalize as NZ
from keelclient import Keel
k = Keel()
SRC = os.environ.get('KEEL_SRC', '/bulk2/runs/arctichack/src/excalidraw')
R = hex(int(time.time()))[2:]
m = lambda s: int(hashlib.sha256(s.encode()).hexdigest(), 16) % 3
delta = {'packages/excalidraw/components/Card.tsx': k.put_blob((open(SRC + '/packages/excalidraw/components/Card.tsx').read() + '\n// v %s\n' % R).encode())}
cmd = 'timeout 900 npx vitest run 2>&1 | tail -15'
ss = [s for s in ('%s-v%d' % (R, i) for i in range(40))]
same = [s for s in ss if m(s) == 0][:2]; other = [s for s in ss if m(s) == 1][:1]
res = {}
def go(s, mode='auto'):
    a = Keel().exec(s, cmd, delta=delta, mode=mode); res[s + mode] = a
ts = [threading.Thread(target=go, args=(s,)) for s in same] + [threading.Thread(target=go, args=(other[0] + 'c', 'cold'))]
[t.start() for t in ts]; [t.join() for t in ts]
go(other[0])
c = res[other[0] + 'c' + 'cold']
nz = lambda a: NZ.normalize('test', a['stdout'] + a['stderr'])
for s in same + other:
    a = res[s + 'auto']
    print(json.dumps(dict(session=s, machine=a['detail'].get('machine'), how=a['how'], ms=round(a['ms']), cold_ms=round(c['ms']), exit=a['exit'], cold_exit=c['exit'],
        byte_identical=(a['stdout'], a['stderr']) == (c['stdout'], c['stderr']), equal_after_normalize=nz(a) == nz(c), detail={x: a['detail'].get(x) for x in ('pipe', 'dedupe_wait_ms', 'remote', 'from_session')})), flush=True)
print('cold tail:', c['stdout'][-400:])
