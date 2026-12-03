#!/usr/bin/env python3
"""memo/bench_fleet.py [N]: N sessions at once on one keeld sandbox. Each session gets its own one-file delta
(packages/utils/src/shape.ts with session-specific content; none of the commands below read it), then runs a short agent-like command list.
Reports per-call p50/p95 by how, total wall, sessions mounted and sandbox memory before/after (from /stats)."""
import sys, os, json, time, threading
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from keelclient import Keel
N = int(sys.argv[1]) if len(sys.argv) > 1 else 100
CMDS = ['grep -rn "useCallback" packages/excalidraw/components', 'cat packages/excalidraw/package.json', 'ls -R packages/excalidraw', 'node -e 1', 'pnpm test:other']
R = hex(int(time.time()))[2:]
SHAPE = open(os.path.join(os.environ.get('KEEL_SRC', '/bulk2/runs/arctichack/src/excalidraw'), 'packages/utils/src/shape.ts'), 'rb').read()
k0 = Keel(); s0 = k0.stats()
res, lock = [], threading.Lock()
def worker(i):
    k = Keel()
    delta = {'packages/utils/src/shape.ts': k.put_blob(SHAPE + ('\n// session %d edit\nexport const keelS%d = %d;\n' % (i, i, i)).encode())}
    for c in CMDS:
        t = time.time(); r = k.exec('%s-f%03d' % (R, i), c, delta=delta)
        with lock: res.append(dict(cmd=c, how=r['how'], ms=r['ms'], client_ms=(time.time() - t) * 1000, exit=r['exit']))
# warm-up: one session runs the list once; the memo entries are built by the async tracer, wait for them
for c in CMDS: k0.exec('%s-warm' % R, c)
for _ in range(60):
    time.sleep(2)
    if all(k0.exec('%s-probe' % R, c, mode='memo-only')['how'] == 'memo' for c in CMDS): break
t0 = time.time()
th = [threading.Thread(target=worker, args=(i,)) for i in range(N)]
[t.start() for t in th]; [t.join() for t in th]
wall = time.time() - t0
s1 = k0.req('GET', '/stats?upper=1')
by = {}
for r in res: by.setdefault((r['cmd'][:30], r['how']), []).append(r['ms'])
out = dict(sessions=N, calls=len(res), wall_s=round(wall, 1), mem_avail_mb_before=s0.get('mem_avail_mb'), mem_avail_mb_after=s1.get('mem_avail_mb'),
           sessions_mounted=s1.get('sessions'), upper_kb_total=s1.get('upper_kb'),
           per=[dict(cmd=c, how=h, n=len(v), p50_ms=round(sorted(v)[len(v) // 2], 1), p95_ms=round(sorted(v)[int(len(v) * .95)], 1)) for (c, h), v in sorted(by.items())])
print(json.dumps(out, indent=1))
p = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'results', 'bench-fleet-%s.json' % time.strftime('%H%M%S'))
json.dump(out, open(p, 'w'), indent=1); print('wrote', p)
