#!/usr/bin/env python3
"""spec/smoke.py URL [equiv] [serve]: functional check of keel-spec against a deployed proxy.
 1. launcher equivalence: the spellings canon() merges give the same normalised output (control path /nospec/)
 2. a speculated typecheck + full test run are served into piped agent commands; outputs equal the /nospec/ run
 3. a workspace-writing-looking command taints the session, the fingerprint check clears it; a real write keeps it tainted"""
import hashlib, json, os, sys, time, urllib.request
HERE = os.path.dirname(os.path.abspath(__file__)); KEEL = os.path.dirname(HERE)
sys.path.insert(0, os.path.join(KEEL, 'workload')); sys.path.insert(0, HERE)
import normalize, specmodel as M
URL = sys.argv[1].rstrip('/'); TOKEN = open(os.path.join(KEEL, '.keel-token')).read().strip()
RUN = 'k%d' % (time.time() % 100000)

def call(method, path, body=None):
    data = json.dumps(body).encode() if isinstance(body, dict) else body
    rq = urllib.request.Request(URL + path, data=data, method=method, headers={'Authorization': 'Bearer ' + TOKEN, 'Content-Type': 'application/json'})
    return json.loads(urllib.request.urlopen(rq, timeout=900).read() or b'{}')

def ex(sess, cmd, delta=None, nospec=False):
    t = time.time()
    r = call('POST', ('/nospec' if nospec else '') + '/exec', dict(session=RUN + sess, cmd=cmd, cwd='.', delta=delta or {}, timeout_s=600))
    r['wall'] = round((time.time() - t) * 1000)
    return r

def norm(cmd, r):
    return normalize.normalize(normalize.tool_for_cmd(cmd), (r.get('stdout') or '') + (('\n' + r['stderr']) if r.get('stderr') else ''))

ok = True
def check(name, cond, extra=''):
    global ok
    ok &= bool(cond); print(('PASS ' if cond else 'FAIL ') + name, extra, flush=True)

if 'equiv' in sys.argv[2:] or len(sys.argv) == 2:
    f = 'packages/math/tests/line.test.ts'
    groups = {'vitest': ['npx vitest run %s 2>&1' % f, 'pnpm exec vitest --run %s 2>&1' % f, 'pnpm vitest run %s 2>&1' % f, 'node_modules/.bin/vitest --watch=false %s 2>&1' % f,
                         'npx vitest run --watch=false %s 2>&1' % f],
              'eslint': ['npx eslint --max-warnings=0 packages/math/src/line.ts 2>&1', 'pnpm exec eslint --max-warnings=0 packages/math/src/line.ts 2>&1',
                         'node_modules/.bin/eslint --max-warnings=0 packages/math/src/line.ts 2>&1'],
              'prettier': ['npx prettier --check packages/math/src/line.ts 2>&1', 'pnpm exec prettier --check packages/math/src/line.ts 2>&1'],
              'tsc': ['npx tsc 2>&1', 'pnpm exec tsc 2>&1', 'node_modules/.bin/tsc 2>&1']}
    for g, cmds in groups.items():
        outs = []
        for i, c in enumerate(cmds):
            r = ex('eq%s%d' % (g, i), c, nospec=True)
            outs.append((r['exit'], hashlib.sha256(norm(c, r).encode()).hexdigest()[:12], r['how'], r['wall']))
        check('launcher equivalence %s (%d spellings)' % (g, len(cmds)), len({o[:2] for o in outs}) == 1, str(outs))

if 'serve' in sys.argv[2:] or len(sys.argv) == 2:
    s = 'sv'
    print(call('POST', '/write', dict(session=RUN + s, delta={}, event='start')))
    time.sleep(1.0)
    st0 = call('GET', '/spec/stats')
    c1 = 'timeout 900 npx tsc 2>&1 | tail -20; echo "TSC_EXIT=${PIPESTATUS[0]}"'
    a = ex(s, c1); b = ex(s + 'n', c1, nospec=True)
    print('INFO typecheck (served only if the model predicted it at session start):', '%s %d ms (nospec %s %d ms) %s' % (a['how'], a['ms'], b['how'], b['ms'], json.dumps(a['detail'].get('spec'))[:300]))
    check('typecheck output equal to the unspeculated run', a['exit'] == b['exit'] and norm(c1, a) == norm(c1, b))
    c2 = 'pnpm exec vitest --run 2>&1 | tail -12'
    a = ex(s, c2); b = ex(s + 'n', c2, nospec=True)
    check('full vitest (other spelling + pipe) served/joined', a['how'].startswith('spec'), '%s %d ms (nospec %s %d ms) %s' % (a['how'], a['ms'], b['how'], b['ms'], json.dumps(a['detail'].get('spec'))[:300]))
    check('full vitest output equal to the unspeculated run', a['exit'] == b['exit'] and norm(c2, a) == norm(c2, b), repr(norm(c2, a)[-200:]) + ' VS ' + repr(norm(c2, b)[-200:]))
    c3 = 'timeout 600 pnpm test:app --watch=false 2>&1 | grep -E "FAIL|Test Files|Tests |^\\$" | head -20; pnpm test:typecheck; echo "rc=$?"'
    a = ex(s, c3); b = ex(s + 'n', c3, nospec=True)
    check('pnpm script spelling served from the direct tool result (frame re-added)', a['how'].startswith('spec'), '%s %d ms (nospec %s %d ms) %s' % (a['how'], a['ms'], b['how'], b['ms'], json.dumps(a['detail'].get('spec'))[:400]))
    check('framed output equal to the unspeculated run', a['exit'] == b['exit'] and norm(c3, a) == norm(c3, b), repr(norm(c3, a)[-300:]) + ' VS ' + repr(norm(c3, b)[-300:]))
    r = ex(s, "echo x > /tmp/k.txt; node -e 'console.log(1)'")
    time.sleep(4)
    stt = call('GET', '/spec/stats')
    check('writing-looking command taints, fingerprint clears it', stt['taints'] > st0['taints'] and stt['fp_equal'] > st0['fp_equal'] and stt['tainted_now'] == 0, json.dumps({k: stt[k] for k in ('taints', 'fp_checks', 'fp_equal', 'tainted_now')}))
    r = ex(s, "echo '// x' >> packages/math/src/line.ts; echo done")
    time.sleep(4)
    stt2 = call('GET', '/spec/stats')
    check('a real workspace write keeps the session tainted', stt2['tainted_now'] >= 1, json.dumps({k: stt2[k] for k in ('taints', 'fp_checks', 'fp_equal', 'tainted_now')}))
    print(json.dumps(call('GET', '/spec/stats')))
print('ALL PASS' if ok else 'SOME FAILED')
