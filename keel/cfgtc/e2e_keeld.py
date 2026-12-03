#!/usr/bin/env python3
"""cfgtc/e2e_keeld.py: through keeld /exec (on a keeld machine with cfgtc deployed + KEELD_PATCH=1): a config-edited session is
answered by memo-cfg-tsc with the NEW config, first (race) then warm; an unedited-config session still goes to memo-tsc-1;
every answer is compared with keeld's own mode=cold run of the same state (exit + normalised stdout/stderr)."""
import hashlib, json, os, sys, time, urllib.request
sys.path.insert(0, '/home/user/cfgtc'); sys.path.insert(0, '/home/user/memowarm'); sys.path.insert(0, '/home/user/memo')
import oracle
from frame import normalize
URL = 'http://127.0.0.1:8780'; TOK = open('/home/user/cfgtc/token').read().strip()
def rq(m, p, body=None, data=None):
    r = urllib.request.Request(URL + p, data=data if data is not None else (json.dumps(body).encode() if body is not None else None), method=m, headers={'Authorization': 'Bearer ' + TOK, 'content-type': 'application/json'})
    return json.loads(urllib.request.urlopen(r, timeout=900).read())
def ex(sess, files, mode='auto'):
    d = {}
    for rel, txt in files.items():
        b = txt.encode(); s = hashlib.sha256(b).hexdigest(); rq('PUT', '/blob/' + s, data=b); d[rel] = s
    t = time.time(); r = rq('POST', '/exec', {'session': sess, 'cmd': 'pnpm test:typecheck', 'cwd': '.', 'delta': d, 'mode': mode}); r['wall_s'] = round(time.time() - t, 2); return r
N = lambda r: (r['exit'], normalize('tc', r['stdout']), normalize('tc', r['stderr']))
T = 'tsconfig.json'; cfg = oracle.sub(T, '"strict": true,', '"strict": true,\n    "noUnusedLocals": true,')
probe = oracle.probe(oracle.rd(oracle.PROBE_FILE)); stamp = str(int(time.time()))
rows = []
def show(tag, r, c):
    d = r.get('detail') or {}
    row = {'step': tag, 'how': r.get('how'), 'handler': d.get('handler'), 'guard': d.get('guard'), 'config_hash': d.get('config_hash'), 'start': d.get('start'),
           'served_by': d.get('served_by'), 'wall_s': r['wall_s'], 'cold_s': c['wall_s'], 'cold_how': c.get('how'), 'exit': r['exit'], 'cold_exit': c['exit'], 'equal': N(r) == N(c)}
    rows.append(row); print(json.dumps(row), flush=True)
r = ex('cfg1-' + stamp, {T: cfg}); c = ex('cfg1c-' + stamp, {T: cfg}, 'cold'); show('config edit, first call', r, c)
h = (r.get('detail') or {}).get('config_hash')
for i in range(240):
    s = json.loads(urllib.request.urlopen(urllib.request.Request('http://127.0.0.1:7096/stats', headers={'Authorization': 'Bearer ' + TOK})).read())['drivers'].get(h) or {}
    if s.get('ready') or s.get('failed'): break
    time.sleep(1)
# the Exec API delta is the session's whole state vs base: keep the tsconfig edit, add a source edit
r = ex('cfg1-' + stamp, {T: cfg, oracle.PROBE_FILE: probe}); c = ex('cfg1c-' + stamp, {T: cfg, oracle.PROBE_FILE: probe}, 'cold'); show('same session + source edit (warm)', r, c)
# tsconfig edited back to base bytes: keeld's guard still fires (file in the session's upper), config hash = base -> today's warm worker
r = ex('cfg1-' + stamp, {oracle.PROBE_FILE: probe}); c = ex('cfg1c-' + stamp, {oracle.PROBE_FILE: probe}, 'cold'); show('tsconfig reverted to base bytes (guarded, base hash)', r, c)
r = ex('cfg2-' + stamp, {T: cfg, oracle.PROBE_FILE: probe}); c = ex('cfg2c-' + stamp, {T: cfg, oracle.PROBE_FILE: probe}, 'cold'); show('other session, same config hash', r, c)
r = ex('plain-' + stamp, {oracle.PROBE_FILE: probe}); c = ex('plainc-' + stamp, {oracle.PROBE_FILE: probe}, 'cold'); show('no config edit (base hash, unguarded)', r, c)
json.dump(rows, open('/home/user/cfgtc/e2e.json', 'w'), indent=1)
