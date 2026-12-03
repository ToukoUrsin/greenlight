#!/usr/bin/env python3
"""redteam/leak.py (handler sandbox): does warm's tsc handler carry one request's delta into the next request?
  python3 leak.py wait   -> block until both drivers answer base (warm)
  python3 leak.py        -> sequential on :7081: base, NEW failing test file, base, body error, base  -> results/tsc-leak.json"""
import json, os, sys, hashlib, time, threading
HERE = os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0, HERE)
import run
from http.server import ThreadingHTTPServer
run.TOKEN = open(HERE + '/tok').read().strip()
srv = ThreadingHTTPServer(('127.0.0.1', 8995), run.BH); threading.Thread(target=srv.serve_forever, daemon=True).start()
REPO = '/home/user/excalidraw'
def call(url, delta, cmd='pnpm test:typecheck'):
    d = {}
    for p, v in delta.items():
        b = v.encode(); s = hashlib.sha256(b).hexdigest(); run.BLOBS[s] = b; d[p] = s
    code, j, ms = run.post(url, dict(tool='typecheck', argv=[], cmd=cmd, cwd='.', delta=d, blob_url='http://127.0.0.1:8995/blob/'))
    errs = [l for l in ((j.get('stdout') or '') + (j.get('stderr') or '')).split('\n') if 'error TS' in l]
    return dict(http=code, exit=j.get('exit'), ms=ms, errors=errs[:5], n_errors=len(errs))
U = ['http://127.0.0.1:7081/run', 'http://127.0.0.1:7082/run']
if len(sys.argv) > 1 and sys.argv[1] == 'wait':
    for u in U:
        for i in range(120):
            r = call(u, {})
            if r['http'] == 200: print('ready', u, r, flush=True); break
            time.sleep(5)
    sys.exit(0)
RG = 'packages/math/src/range.ts'; src = open(os.path.join(REPO, RG)).read()
steps = [('base', {}), ('new failing test file', {'packages/math/tests/zzleak.test.ts': 'export const zzLeak: number = "s";\n'}), ('base again', {}),
         ('new failing src file', {'packages/math/src/zz_leak.ts': 'export const zzLeak2: number = "s";\n'}), ('base again', {}),
         ('body error', {RG: src.replace('  return value >= min && value <= max;', '  return value >= min && "x";')}), ('base again', {})]
out = []
for name, d in steps:
    r = call(U[0], d); r['step'] = name; out.append(r); print(name, r, flush=True)
leak = any(o['step'] == 'base again' and o['exit'] != 0 for o in out)
json.dump(dict(leak=leak, steps=out), open(HERE + '/results/tsc-leak.json', 'w'), indent=1); print('LEAK' if leak else 'no leak')
