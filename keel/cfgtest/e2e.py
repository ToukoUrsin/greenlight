#!/usr/bin/env python3
"""cfgtest/e2e.py <out.json>: the same thing THROUGH keeld (patched by keeld_patch.py, memo-cfg-test registered), on the machine.
One session per scenario, real /exec calls with blobs; every answer compared with the real command cold in base+delta (coldns)."""
import json, os, sys, time, hashlib, urllib.request, urllib.error, uuid
HERE = os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0, HERE)
import oracle
K = 'http://127.0.0.1:8780'; T = oracle.TOKEN; BASE = oracle.BASE
def req(method, path, data):
    rq = urllib.request.Request(K + path, data=data, method=method, headers={'Authorization': 'Bearer ' + T, 'content-type': 'application/json'})
    try: return json.loads(urllib.request.urlopen(rq, timeout=1200).read() or b'{}')
    except urllib.error.HTTPError as e: return {'http': e.code, 'error': e.read().decode('utf8', 'replace')[:500]}
def ex(sess, cmd, files):
    delta = {}
    for p, c in files.items():
        b = c.encode(); s = hashlib.sha256(b).hexdigest(); req('PUT', '/blob/' + s, b); delta[p] = s
    t = time.time(); r = req('POST', '/exec', json.dumps(dict(session=sess, cmd=cmd, cwd='.', delta=delta, timeout_s=900)).encode()); r['wall_s'] = round(time.time() - t, 2)
    return r
def rd(p): return open(os.path.join(BASE, p)).read()
rows = []
def step(name, sess, cmd, files, state, tool):
    # keeld's delta is the WHOLE session state vs base (a path left out is reverted to base), so every call sends the state
    r = ex(sess, cmd, state); ref = oracle.cold(state, cmd)
    d = r.get('detail') or {}
    dd = oracle.diff(tool, r, ref) if 'exit' in r else str(r)[:300]
    row = dict(step=name, cmd=cmd, s=r['wall_s'], cold_s=ref['s'], how=r.get('how'), handler=d.get('handler'), guard=d.get('guard'), config_hash=d.get('config_hash'), config_call=d.get('config_call'),
               router_fallback=d.get('router_fallback'), exit=r.get('exit'), cold_exit=ref.get('exit'), equal=dd is None, diff=dd)
    rows.append(row); print(json.dumps(row)[:600], flush=True)
    json.dump(dict(at=time.strftime('%Y-%m-%dT%H:%M:%SZ', time.gmtime()), rows=rows), open(sys.argv[1], 'w'), indent=1)
    return d
u = uuid.uuid4().hex[:6]
# 1 tests: vitest.config globals false -> first (cold, start-up), then a source edit -> warm from the config process
cfg = {'vitest.config.mts': rd('vitest.config.mts').replace('globals: true', 'globals: false') + '// e2e ' + u + '\n'}   # unique text = a hash this machine has never seen
rng = rd('packages/math/src/range.ts'); edit = {'packages/math/src/range.ts': rng.replace('return a1 >= b0;', 'return a1 < b0;')}
MATH = 'npx vitest run packages/math'
d = step('test first call (config edit)', 'cfg-e2e-t-' + u, MATH, cfg, cfg, 'test')
h = d.get('config_hash'); t = time.time()
while h and time.time() - t < 120:
    g = oracle.http(oracle.CFGD + '/')[1]
    if (g['instances'].get(h) or {}).get('cert') or h in g['bad']: break
    time.sleep(0.3)
step('test second call (+ source edit)', 'cfg-e2e-t-' + u, MATH, edit, {**cfg, **edit}, 'test')
# 2 tests: setupTests.ts changed
st = {'setupTests.ts': rd('setupTests.ts') + '\n(globalThis as any).__keelProbe = "' + u + '";\n'}
d = step('test first call (setupTests.ts edit)', 'cfg-e2e-s-' + u, MATH, st, st, 'test')
h = d.get('config_hash'); t = time.time()
while h and time.time() - t < 120:
    g = oracle.http(oracle.CFGD + '/')[1]
    if (g['instances'].get(h) or {}).get('cert') or h in g['bad']: break
    time.sleep(0.3)
step('test second call (+ source edit)', 'cfg-e2e-s-' + u, MATH, edit, {**st, **edit}, 'test')
# 3 lint: .eslintrc rule switched off (import/order), unique marker so the hash is new on this machine
if '--no-lint' not in sys.argv:
    rc = {'.eslintrc.json': rd('.eslintrc.json').replace('"import/no-anonymous-default-export": "off",', '"import/no-anonymous-default-export": "off",\n    "no-var": "error",\n    "prefer-const": "off",')}
    LINT = 'pnpm test:code'; bad = {'packages/math/src/range.ts': rng + '\nvar keelProbe' + u + ' = 1;\nexport { keelProbe' + u + ' };\n'}
    step('lint first call (.eslintrc edit)', 'cfg-e2e-l-' + u, LINT, rc, rc, 'lint')
    step('lint second call (+ source edit)', 'cfg-e2e-l-' + u, LINT, bad, {**rc, **bad}, 'lint')
    step('lint third call (file step)', 'cfg-e2e-l-' + u, 'npx eslint --max-warnings=0 --ext .js,.ts,.tsx packages/math/src/range.ts', {}, {**rc, **bad}, 'lint')
