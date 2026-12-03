#!/usr/bin/env python3
"""memo/bench_pipe.py: real agent command shapes (tool wrapped in timeout/pipes/redirects, from workload traces) through keel
auto vs the same command cold in a fresh session. Sequences run in one session (e.g. write /tmp/tc.log, then tail it)."""
import sys, os, json, time
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from keelclient import Keel
k = Keel()
SRC = os.environ.get('KEEL_SRC', '/bulk2/runs/arctichack/src/excalidraw')
R = hex(int(time.time()))[2:]
def ed(rel, fn): return {rel: k.put_blob(fn(open(os.path.join(SRC, rel)).read()).encode())}
TE = ed('packages/utils/src/shape.ts', lambda t: t + '\nexport const keelBad: number = "x%s";\n' % R)
LEAF = ed('packages/excalidraw/components/Card.tsx', lambda t: t + '\nconst keelUnused%s = 1;\n' % R)
CASES = [
 ('npx tsc in pipe, type error', TE, ['(timeout 900 npx tsc 2>&1 | tail -20; echo "EXIT=$?")']),
 ('typecheck to /tmp then tail', TE, ['pnpm test:typecheck >/tmp/tc.log 2>&1; echo "tc exit $?"', 'tail -5 /tmp/tc.log']),
 ('typecheck | tail, clean', LEAF, ['timeout 600000 pnpm test:typecheck 2>&1 | tail -40']),
 ('bin/tsc to /tmp, then tail', TE, ['(timeout 900 node_modules/.bin/tsc > /tmp/tsc.log 2>&1; echo "tsc=$?"); tail -3 /tmp/tsc.log']),
 ('light: cat + ls', LEAF, ['cat packages/excalidraw/components/Card.tsx | tail -3; ls packages | head -3']),
 ('lint to /tmp then tail', LEAF, ['timeout 900000 pnpm test:code >/tmp/lint.log 2>&1; echo "lint exit $?"', 'tail -8 /tmp/lint.log']),
]
if '--only' in sys.argv:
    CASES = [c for c in CASES if sys.argv[sys.argv.index('--only') + 1] in c[0]]
if '--vitest' in sys.argv:
    CASES.append(('full vitest | tail', LEAF, ['timeout 900 npx vitest run 2>&1 | tail -15']))
rows = []
for i, (label, delta, cmds) in enumerate(CASES):
    for j, cmd in enumerate(cmds):
        a = k.exec('%s-p%d' % (R, i), cmd, delta=delta)
        c = k.exec('%s-pc%d' % (R, i), cmd, delta=delta, mode='cold')
        row = dict(case=label, step=j, cmd=cmd, how=a['how'], ms=round(a['ms']), cold_ms=round(c['ms']), exit=a['exit'], cold_exit=c['exit'],
                   identical=(a['exit'], a['stdout'], a['stderr']) == (c['exit'], c['stdout'], c['stderr']), pipe=a['detail'].get('pipe'), machine=a['detail'].get('machine'))
        if not row['identical']: row['diff'] = dict(a=(a['stdout'] + '|' + a['stderr'])[-500:], c=(c['stdout'] + '|' + c['stderr'])[-500:])
        rows.append(row); print(json.dumps(row), flush=True)
p = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'results', 'bench-pipe-%s.json' % time.strftime('%H%M%S'))
json.dump(rows, open(p, 'w'), indent=1); print('wrote', p)
