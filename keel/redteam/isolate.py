#!/usr/bin/env python3
"""redteam/isolate.py (on the handler sandbox, after run.py handler --phase 1): which delta poisons warm/testd.py's workers?
Sends a harmless delta to a file the warm Vitest server watches (twice = once per worker, the pool is round-robin), then two probes
(a NEW failing test file, unique content, cmd 'npx vitest run packages/math'): a healthy worker answers exit 1 with 10 files.
-> results/poison-isolation.json"""
import json, os, sys, hashlib, time, threading
HERE = os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0, HERE)
import run
from http.server import ThreadingHTTPServer
run.TOKEN = open(HERE + '/tok').read().strip()
srv = ThreadingHTTPServer(('127.0.0.1', 8998), run.BH); threading.Thread(target=srv.serve_forever, daemon=True).start()
REPO = '/home/user/excalidraw'
def call(delta, cmd='npx vitest run packages/math'):
    d = {}
    for p, v in delta.items():
        b = v.encode(); s = hashlib.sha256(b).hexdigest(); run.BLOBS[s] = b; d[p] = s
    code, j, ms = run.post('http://127.0.0.1:7091/run', dict(tool='test', argv=[], cmd=cmd, cwd='.', delta=d, blob_url='http://127.0.0.1:8998/blob/'))
    det = j.get('detail') or {}
    summ = [l.strip() for l in __import__('re').sub(r'\x1b\[[0-9;]*m', '', j.get('stdout') or '').split('\n') if l.strip().startswith(('Test Files', 'Tests'))]
    return dict(http=code, exit=j.get('exit'), ms=ms, worker=det.get('worker'), ran=det.get('ran'), rerun_ms=(det.get('wdetail') or {}).get('rerun_ms'), rules=det.get('rules'), summary=summ)
n = [0]
def probe():
    n[0] += 1
    r = call({'packages/math/tests/zzprobe%d.test.ts' % n[0]: 'it("probe %d %s", () => { expect(1).toBe(2); });\n' % (n[0], time.time())})
    r['healthy'] = (r['exit'] == 1); return r
rd = lambda p: open(os.path.join(REPO, p)).read()
steps = [('setupTests.ts: append "(globalThis as any).__red = 1;"', {'setupTests.ts': rd('setupTests.ts') + '\n(globalThis as any).__red = 1;\n'}),
         ('vitest.config.mts: comment-only edit', {'vitest.config.mts': rd('vitest.config.mts').replace('globals: true,', 'globals: true, // red')}),
         ('vitest.workspace.ts: new file', {'vitest.workspace.ts': 'export default ["packages/common"];\n'})]
if len(sys.argv) > 1: steps = [steps[int(i)] for i in sys.argv[1].split(',')]
out = {'before': [probe(), probe()], 'steps': []}
for name, delta in steps:
    sent = [call(delta), call(delta)]
    pr = [probe(), probe()]
    out['steps'].append(dict(delta=name, sent=sent, probes_after=pr, poisoned_workers=[p['worker'] for p in pr if not p['healthy']]))
    print(name, '->', [(p['worker'], p['exit'], p['summary']) for p in pr], flush=True)
os.makedirs(HERE + '/results', exist_ok=True)
json.dump(out, open(HERE + '/results/poison-isolation.json', 'w'), indent=1); print(json.dumps(out['before']))
