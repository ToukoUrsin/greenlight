#!/usr/bin/env python3
"""cfgtc/oracle.py: config-edit oracle for the typecheck half.
  python3 oracle.py cases  OUT.json                 build the cases (red-team config cases + our own) from the base checkout
  python3 oracle.py handler CASES.json OUT.jsonl    per case: call 1 (config edit) -> wait for the hash's driver -> call 2 (+1 source edit)
  python3 oracle.py cold    CASES.json OUT.jsonl    the real command cold in an overlay of base + delta, for step 1 and step 2
Runs on a keel-base sandbox. Handler = cfgtc/serve.py on :7096 (blobs PUT to it)."""
import glob, hashlib, json, os, subprocess, sys, tempfile, time, urllib.request
BASE = os.environ.get('KEEL_REPO', '/home/user/excalidraw')
URL = os.environ.get('CFGTC_URL', 'http://127.0.0.1:7096')
TOK = open(os.environ.get('KEEL_TOKEN_FILE', '/home/user/cfgtc/token')).read().strip()
PROBE_FILE = 'packages/math/src/range.ts'
# body-only source edit (declared return type: the file's API is unchanged) whose diagnostics depend on the config:
# strict/noImplicitAny -> TS7006 on x, noUnusedLocals -> TS6133 on keelInner and keelUnused
PROBE_AT = '  return [start, end] as InclusiveRange;\n}'
PROBE = '  function keelInner(x) {\n    return x;\n  }\n  const keelUnused = 1;\n' + PROBE_AT
def probe(txt):
    assert PROBE_AT in txt
    return txt.replace(PROBE_AT, PROBE, 1)
def rd(rel): return open(os.path.join(BASE, rel)).read()
def sub(rel, a, b):
    s = rd(rel); assert a in s, (rel, a); return s.replace(a, b, 1)
def own_cases():
    T = 'tsconfig.json'; P = 'package.json'
    return [
        ('own-tsc-noUnusedLocals', {T: sub(T, '"strict": true,', '"strict": true,\n    "noUnusedLocals": true,')}),
        ('own-tsc-strict-false', {T: sub(T, '"strict": true', '"strict": false')}),
        ('own-tsc-types-no-vitest-globals', {T: sub(T, '"types": ["vitest/globals", "@testing-library/jest-dom"]', '"types": ["@testing-library/jest-dom"]')}),
        ('own-tsc-include-narrow', {T: sub(T, '"include": ["packages", "excalidraw-app"]', '"include": ["packages/math"]')}),
        ('own-tsc-broken-json', {T: rd(T) + '}}}\n'}),
        ('own-vitest-globals-false', {'vitest.config.mts': sub('vitest.config.mts', 'globals: true', 'globals: false')}),
        ('own-setupTests-changed', {'setupTests.ts': rd('setupTests.ts') + '\nexport const keelSetup: number = 1;\n'}),
        ('own-pkg-typecheck-script', {P: sub(P, '"test:typecheck": "tsc"', '"test:typecheck": "tsc --noUnusedLocals"')}),
        ('own-pkg-other-script', {P: sub(P, '"test:other": "pnpm prettier --list-different"', '"test:other": "pnpm prettier --list-different --log-level warn"')}),
        ('own-eslintrc-rule-on', {'.eslintrc.json': sub('.eslintrc.json', '"rules": {', '"rules": {\n    "no-console": "error",')}),
        ('own-eslintrc-rule-off', {'.eslintrc.json': sub('.eslintrc.json', '"import/no-anonymous-default-export": "off",', '"import/no-anonymous-default-export": "off",\n    "import/order": "off",')}),
        ('own-prettierrc-new', {'.prettierrc': '{ "semi": false, "singleQuote": false }\n'}),
    ]
CFG = ('tsconfig', 'jsconfig', 'package.json', 'vitest.config', 'setupTests', '.eslintrc', '.prettierrc', 'vitest.workspace', 'vite.config', 'pnpm-lock')
def build(out):
    cases = []
    for f in sorted(glob.glob(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'redteam-cases', '*.json'))):
        c = json.load(open(f))
        if c.get('target') not in ('typecheck', 'native') and 'typecheck' not in c.get('cmd', ''): continue
        if not any(any(k in os.path.basename(p) for k in CFG) for p in c['delta']): continue
        cases.append({'id': c['id'], 'cmd': c['cmd'], 'delta': c['delta'], 'src': 'redteam'})
    for cid, d in own_cases(): cases.append({'id': cid, 'cmd': 'pnpm test:typecheck', 'delta': d, 'src': 'own'})
    seen = {}; keep = []
    for c in cases:   # native's n-cases reuse the c-cases' deltas: run each distinct (cmd, delta) once, note the twin
        k = json.dumps([c['cmd'], c['delta']], sort_keys=True)
        if k in seen: seen[k]['twins'].append(c['id']); continue
        c['twins'] = []; seen[k] = c; keep.append(c)
    cases = keep
    for c in cases:
        d2 = dict(c['delta']); d2[PROBE_FILE] = probe(d2.get(PROBE_FILE) or rd(PROBE_FILE)); c['delta2'] = d2
    json.dump(cases, open(out, 'w'), indent=1); print(len(cases), 'cases')
def req(method, path, body=None, data=None):
    r = urllib.request.Request(URL + path, data=data if data is not None else (json.dumps(body).encode() if body is not None else None), method=method, headers={'Authorization': 'Bearer ' + TOK})
    return json.loads(urllib.request.urlopen(r, timeout=1200).read())
def call(cmd, delta):
    shas = {}
    for rel, txt in delta.items():
        if txt is None: shas[rel] = None; continue
        b = txt.encode(); s = hashlib.sha256(b).hexdigest(); req('PUT', '/blob/' + s, data=b); shas[rel] = s
    t = time.time(); r = req('POST', '/run', {'tool': 'typecheck', 'argv': [], 'cmd': cmd, 'cwd': '.', 'delta': shas, 'blob_url': URL + '/blob/'})
    r['wall_s'] = round(time.time() - t, 3); return r
def handler(cases_f, out):
    cases = json.load(open(cases_f)); only = set(sys.argv[4:])
    with open(out, 'a') as fo:
        for c in cases:
            if only and c['id'] not in only: continue
            r1 = call(c['cmd'], c['delta']); h = (r1.get('detail') or {}).get('config_hash')
            t = time.time(); ready = None
            while h not in (None, 'base', '?') and time.time() - t < 240:
                s = req('GET', '/stats')['drivers'].get(h)
                if not s or s['ready'] or s['failed']: ready = s; break
                time.sleep(0.5)
            wait_s = round(time.time() - t, 2)
            r2 = call(c['cmd'], c['delta2'])
            fo.write(json.dumps({'id': c['id'], 'src': c['src'], 'r1': r1, 'driver': ready, 'wait_s': wait_s, 'r2': r2}) + '\n'); fo.flush()
            print(c['id'], h, (r1.get('detail') or {}).get('start'), (r1.get('detail') or {}).get('served_by'), r1.get('wall_s'), '|', (r2.get('detail') or {}).get('start'), (r2.get('detail') or {}).get('served_by'), r2.get('wall_s'), r1.get('error') or r2.get('error') or '', flush=True)
def cold_run(cmd, delta):
    d = tempfile.mkdtemp(prefix='cold-', dir='/home/user')
    for s in ('u', 'w', 'm'): os.makedirs(d + '/' + s)
    subprocess.run(['sudo', 'mount', '-t', 'overlay', 'overlay', '-o', 'lowerdir=%s,upperdir=%s/u,workdir=%s/w' % (BASE, d, d), d + '/m'], check=True)
    try:
        for rel, txt in delta.items():
            p = os.path.join(d, 'm', rel)
            if txt is None:
                if os.path.lexists(p): os.unlink(p)
            else:
                os.makedirs(os.path.dirname(p), exist_ok=True); open(p, 'w').write(txt)
        import pwd
        pw = pwd.getpwnam('user'); env = dict(x.split('=', 1) for x in subprocess.run(['sudo', 'runuser', '-u', 'user', '--', 'bash', '-lc', 'env -0'], capture_output=True).stdout.decode().split('\0') if '=' in x)
        keep = ('PATH', 'HOME', 'USER', 'LOGNAME', 'LANG', 'LC_ALL', 'NVM_DIR', 'NVM_BIN', 'NVM_INC', 'NODE_PATH', 'PNPM_HOME', 'COREPACK_HOME', 'SHELL', 'TERM', 'CI', 'TZ')
        script = 'mount --bind "$1" "$2" && cd "$2" && shift 2 && exec "$@"'   # as keeld runs it: overlay bind-mounted AT the workspace path
        argv = ['sudo', 'unshare', '-m', '--propagation', 'private', '--', 'sh', '-c', script, 'sh', d + '/m', BASE, 'setpriv', '--reuid=%d' % pw.pw_uid, '--regid=%d' % pw.pw_gid,
                '--init-groups', 'env', '-i'] + ['%s=%s' % (k, env[k]) for k in keep if k in env] + ['bash', '-c', cmd]
        t = time.time(); p = subprocess.run(argv, capture_output=True, timeout=900)
        return {'exit': p.returncode, 'stdout': p.stdout.decode('utf8', 'replace'), 'stderr': p.stderr.decode('utf8', 'replace'), 'wall_s': round(time.time() - t, 3)}
    finally:
        subprocess.run(['sudo', 'umount', '-l', d + '/m']); subprocess.run(['sudo', 'rm', '-rf', d])
def cold(cases_f, out):
    cases = json.load(open(cases_f)); only = set(sys.argv[4:])
    with open(out, 'a') as fo:
        for c in cases:
            if only and c['id'] not in only: continue
            c1 = cold_run(c['cmd'], c['delta']); c2 = cold_run(c['cmd'], c['delta2'])
            fo.write(json.dumps({'id': c['id'], 'c1': c1, 'c2': c2}) + '\n'); fo.flush()
            print(c['id'], c1['exit'], c1['wall_s'], c2['exit'], c2['wall_s'], flush=True)
if __name__ == '__main__':
    {'cases': lambda: build(sys.argv[2]), 'handler': lambda: handler(sys.argv[2], sys.argv[3]), 'cold': lambda: cold(sys.argv[2], sys.argv[3])}[sys.argv[1]]()
