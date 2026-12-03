#!/usr/bin/env python3
"""memo/bench.py: measures keeld per command: cold (untraced), strace -f (ptrace every syscall), strace --seccomp-bpf,
memo hit from another session; output identity; then the cross-session case. Server-side ms (inside keeld, excludes transport).
usage: python3 memo/bench.py [--quick] [--out memo/results/bench-<ts>.json]"""
import sys, os, json, time, hashlib
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from keelclient import Keel
k = Keel()
quick = '--quick' in sys.argv
CMDS = [('git status', 'git status'), ('git diff', 'git diff HEAD --stat'), ('grep -rn', 'grep -rn "useCallback" packages/excalidraw/components'),
        ('cat', 'cat packages/excalidraw/package.json'), ('ls -R', 'ls -R packages/excalidraw'), ('node -e 1', 'node -e 1'),
        ('pnpm test:other', 'pnpm test:other'), ('pnpm test:code', 'pnpm test:code')]
if quick: CMDS = CMDS[:6]
RUNID = hex(int(time.time()))[2:]
def same(a, b): return a['exit'] == b['exit'] and a['stdout'] == b['stdout'] and a['stderr'] == b['stderr']
def ex(s, c, mode, delta=None): return k.exec('%s-%s' % (RUNID, s), c, mode=mode, delta=delta)
rows = []
for label, c in CMDS:
    reps = 1 if c.startswith('pnpm') else 3
    best = lambda xs: sorted(xs, key=lambda r: r['ms'])[len(xs) // 2]
    cold = best([ex('cold', c, 'cold') for _ in range(reps)])
    st = best([ex('strace', c, 'strace') for _ in range(reps)])
    sc = best([ex('seccomp', c, 'seccomp') for _ in range(reps)])
    kl = best([ex('keel', c, 'keel') for _ in range(reps)]) if os.environ.get('KEEL_BENCH_KEEL') else None
    hit = best([ex('hit%d' % i, c, 'memo-only') for i in range(reps)])
    row = dict(cmd=c, cold_ms=round(cold['ms']), strace_ms=round(st['ms']), seccomp_ms=round(sc['ms']), hit_ms=round(hit['ms'], 1), hit_how=hit['how'],
               identical=same(cold, hit) and same(cold, sc) and same(cold, st), exit=cold['exit'],
               reads=sc['detail'].get('reads'), writes=sc['detail'].get('writes'), uncacheable=sc['detail'].get('uncacheable'),
               cold_cpu_s=cold['detail'].get('cpu_s'), seccomp_cpu_s=sc['detail'].get('cpu_s'), strace_cpu_s=st['detail'].get('cpu_s'),
               build_ms=sc['detail'].get('build_ms'), keel_ms=round(kl['ms']) if kl else None, keel_build_ms=kl['detail'].get('build_ms') if kl else None, keel_cpu_s=kl['detail'].get('cpu_s') if kl else None, check_ms=hit['detail'].get('check_ms'))
    rows.append(row); print(json.dumps(row), flush=True)

# cross-session: A runs; B has a one-file delta the command did not read -> hit; C touches a read file -> miss, output still right
def blob(txt): b = txt.encode(); return k.put_blob(b)
cross = []
base_util = k.req('GET', '/blob/' + blob('x'), raw=True)  # warm the connection
CASES = [('grep -rn "useCallback" packages/excalidraw/components', 'packages/utils/src/index.ts', 'packages/excalidraw/components/Card.tsx'),
         ('node -e 1', 'packages/excalidraw/components/Card.tsx', None),
         ('cat packages/excalidraw/package.json', 'packages/excalidraw/components/Card.tsx', 'packages/excalidraw/package.json')]
if not quick: CASES.append(('pnpm test:other', 'packages/excalidraw/components/Card.tsx', 'packages/excalidraw/locales/en.json'))
for c, unread, read in CASES:
    a = ex('A', c, 'auto')
    rB = {'path': unread, 'delta': {unread: blob('// edited by session B %s\nexport const b = 1;\n' % RUNID)}}
    b = ex('B', c, 'auto', rB['delta']); bcold = ex('Bc', c, 'cold', rB['delta'])
    out = dict(cmd=c, A_how=a['how'], A_ms=round(a['ms']), B_delta=unread, B_how=b['how'], B_ms=round(b['ms'], 1), B_identical_to_cold=same(b, bcold))
    if read:
        dC = {read: blob('// edited by session C %s\nexport const useCallback = 1;\n' % RUNID)}
        cc = ex('C', c, 'auto', dC); ccold = ex('Cc', c, 'cold', dC)
        out.update(C_delta=read, C_how=cc['how'], C_ms=round(cc['ms']), C_miss_on=(cc['detail'].get('miss_on') or [None])[0], C_identical_to_cold=same(cc, ccold),
                   C_output_differs_from_A=not same(cc, a))
    cross.append(out); print(json.dumps(out), flush=True)
res = dict(when=time.strftime('%Y-%m-%dT%H:%M:%SZ', time.gmtime()), rows=rows, cross=cross, stats=k.stats())
os.makedirs(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'results'), exist_ok=True)
p = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'results', 'bench-%s.json' % time.strftime('%H%M%S'))
json.dump(res, open(p, 'w'), indent=1); print('wrote', p)
