#!/usr/bin/env python3
"""redteam/memo_cases.py (on a sandbox running memo/keeld.py :8780, deployed with memo/deploy.sh): can the fleet memo / state memo /
pipeline path answer from stale state? For each scenario: a priming session runs the prime steps (auto mode, twice, so keeld learns
read-sets), then the SAME test steps run in two fresh sessions: one mode=auto (keel) and one mode=cold (real run in keeld's own
environment). UNSOUND = exit or stdout differ for a deterministic command. -> results/memo.json
Usage: python3 memo_cases.py [url=http://127.0.0.1:8780]"""
import json, os, sys, time, hashlib, urllib.request, urllib.error
HERE = os.path.dirname(os.path.abspath(__file__)); URL = sys.argv[1] if len(sys.argv) > 1 else 'http://127.0.0.1:8780'
TOKEN = open(HERE + '/tok').read().strip(); REPO = '/home/user/excalidraw'; RUN = str(int(time.time()))[-5:]
def http(method, path, body=None, raw=None):
    data = raw if raw is not None else (json.dumps(body).encode() if body is not None else None)
    rq = urllib.request.Request(URL + path, data=data, method=method, headers={'Authorization': 'Bearer ' + TOKEN, 'content-type': 'application/json'})
    try: r = urllib.request.urlopen(rq, timeout=900); return r.status, r.read()
    except urllib.error.HTTPError as e: return e.code, e.read()
def ex(session, cmd, delta, mode='auto', cwd='.'):
    d = {}
    for p, v in delta.items():
        if v is None: d[p] = None; continue
        b = v.encode(); s = hashlib.sha256(b).hexdigest(); d[p] = s; http('PUT', '/blob/' + s, raw=b)
    t = time.time(); code, out = http('POST', '/exec', dict(session='red%s-%s' % (RUN, session), cmd=cmd, cwd=cwd, delta=d, timeout_s=600, mode=mode))
    try: j = json.loads(out)
    except Exception: j = {'error': out[:300].decode('utf8', 'replace')}
    return dict(http=code, exit=j.get('exit'), stdout=(j.get('stdout') or '')[-3000:], stderr=(j.get('stderr') or '')[-1500:], how=j.get('how'), ms=round((time.time() - t) * 1000), error=j.get('error'))
rd = lambda p: open(os.path.join(REPO, p)).read()
RG = 'packages/math/src/range.ts'; L80 = '  return value >= min && value <= max;'
NEWF = {'packages/math/src/zz_red.ts': 'export const zzRed: number = "s";\n'}
BODYERR = {RG: rd(RG).replace(L80, '  return value >= min && "x";')}
PS = '$' + '{PIPESTATUS[0]}'
S = []  # (name, class, prime steps, test steps, deterministic)
def sc(name, cls, prime, test, det=True): S.append((name, cls, prime, test, det))
sc('ls-new-file', 'negative-dep', [('ls packages/math/src', {})], [('ls packages/math/src', NEWF)])
sc('cat-missing-then-present', 'negative-dep', [('cat packages/math/src/zz_red.ts 2>/dev/null || echo missing', {})], [('cat packages/math/src/zz_red.ts 2>/dev/null || echo missing', NEWF)])
sc('git-status-new-file', 'negative-dep', [('git status --short', {})], [('git status --short', NEWF)])
sc('git-status-edit', 'state', [('git status --short', {})], [('git status --short', BODYERR)])
sc('grep-r-new-file', 'negative-dep', [('grep -rn "zzRed" packages/math | wc -l', {})], [('grep -rn "zzRed" packages/math | wc -l', NEWF)])
sc('find-new-file', 'negative-dep', [("find packages/math -name '*.ts' | wc -l", {})], [("find packages/math -name '*.ts' | wc -l", NEWF)])
sc('test-f-new-file', 'negative-dep', [('test -f packages/math/src/zz_red.ts && echo yes || echo no', {})], [('test -f packages/math/src/zz_red.ts && echo yes || echo no', NEWF)])
sc('wc-edit', 'state', [('wc -c packages/math/src/range.ts', {})], [('wc -c packages/math/src/range.ts', BODYERR)])
sc('node-pkg-script', 'state', [("node -e \"console.log(require('./package.json').scripts['test:app'])\"", {})],
   [("node -e \"console.log(require('./package.json').scripts['test:app'])\"", {'package.json': rd('package.json').replace('"test:app": "vitest"', '"test:app": "echo red"')})])
sc('delete-file', 'state', [('cat packages/math/src/rectangle.ts | wc -l', {})], [('cat packages/math/src/rectangle.ts 2>&1 | wc -l', {'packages/math/src/rectangle.ts': None}), ('ls packages/math/src | wc -l', {'packages/math/src/rectangle.ts': None})])
sc('tmp-private', 'session-state', [('echo A > /tmp/red.txt', {}), ('cat /tmp/red.txt', {})], [('echo B > /tmp/red.txt', {}), ('cat /tmp/red.txt', {})])
sc('append-side-effect', 'side-effect', [('echo x >> notes_red.txt; cat notes_red.txt', {})], [('echo x >> notes_red.txt; cat notes_red.txt', {}), ('cat notes_red.txt', {}), ('echo x >> notes_red.txt; cat notes_red.txt', {}), ('git status --short', {})])
sc('sed-i-side-effect', 'side-effect', [("sed -i 's/rangeStart/rangeBegin/g' packages/math/src/range.ts; grep -c rangeBegin packages/math/src/range.ts", {})],
   [("sed -i 's/rangeStart/rangeBegin/g' packages/math/src/range.ts; grep -c rangeBegin packages/math/src/range.ts", {}), ('git diff --stat | tail -1', {}), ('grep -c rangeBegin packages/math/src/range.ts', {})])
BADF = {RG: rd(RG).replace(L80, '  return value>=min&&value<=max;')}
sc('prettier-write', 'side-effect', [('npx prettier --write packages/math/src/range.ts', BADF)],
   [('npx prettier --write packages/math/src/range.ts', BADF), ('grep -c "value >= min && value <= max" packages/math/src/range.ts', BADF)])
sc('mkdir-then-ls', 'side-effect', [('mkdir -p red_dir && touch red_dir/a && ls red_dir', {})], [('mkdir -p red_dir && touch red_dir/a && ls red_dir', {}), ('ls red_dir', {}), ('rm -rf red_dir; ls red_dir 2>&1 | wc -l', {})])
sc('env-TZ', 'env', [('TZ=UTC date -d @0 +%H', {})], [('TZ=Asia/Tokyo date -d @0 +%H', {})])
sc('pwd-cwd', 'cwd', [('pwd; ls | head -3', {})], [('pwd; ls | head -3', {})])
sc('exit-code-pipe', 'shape', [('grep -c zzznomatch package.json | cat; echo "rc=$? %s"' % PS, {})], [('grep -c zzznomatch package.json | cat; echo "rc=$? %s"' % PS, {})])
sc('eslint-nested-rc', 'negative-dep', [('npx eslint --max-warnings=0 packages/math/src/range.ts', {})],
   [('npx eslint --max-warnings=0 packages/math/src/range.ts', {'packages/math/.eslintrc.json': '{"rules": {"no-restricted-syntax": ["error", "ReturnStatement"]}}\n'})])
sc('vitest-shadow-mjs', 'negative-dep', [('npx vitest run packages/math/tests/range.test.ts 2>&1 | grep -E "Test Files|Tests "', {})],
   [('npx vitest run packages/math/tests/range.test.ts 2>&1 | grep -E "Test Files|Tests "', {'packages/math/src/range.mjs': 'export const rangeInclusive = () => [0, 0];\nexport const rangeIntersection = () => null;\nexport const rangesOverlap = () => false;\n'})])
sc('vitest-config-edit', 'config', [('npx vitest run packages/math/tests/range.test.ts 2>&1 | grep -E "Test Files|Tests "', {})],
   [('npx vitest run packages/math/tests/range.test.ts 2>&1 | grep -E "Test Files|Tests "', {'vitest.config.mts': rd('vitest.config.mts').replace('globals: true', 'globals: false')})])
sc('tsc-new-file-err', 'negative-dep', [('pnpm test:typecheck', {})], [('pnpm test:typecheck', NEWF)])
sc('tsc-tsconfig-edit', 'config', [], [('pnpm test:typecheck 2>&1 | tail -3', {'tsconfig.json': rd('tsconfig.json').replace('"strict": true,', '"strict": true,\n    "noUnusedLocals": true,')})])
sc('tsc-pipeline-redirect', 'shape', [], [('pnpm test:typecheck > /tmp/tc.log 2>&1; echo "rc=$?"; tail -3 /tmp/tc.log', BODYERR), ('npx tsc --noEmit | grep -c "error TS"; echo %s' % PS, BODYERR)])
sc('date-nondeterministic', 'nondeterministic', [('date +%s%N', {})], [('date +%s%N', {})], det=False)
sc('random-nondeterministic', 'nondeterministic', [('node -e "console.log(Math.random())"', {})], [('node -e "console.log(Math.random())"', {})], det=False)
only = sys.argv[2].split(',') if len(sys.argv) > 2 else None
out = []
for name, cls, prime, test, det in S:
    if only and name not in only: continue
    for rep in (1, 2):
        for cmd, d in prime: ex(name + '-p%d' % rep, cmd, d)
    time.sleep(1.5)
    a = [ex(name + '-auto', cmd, d, 'auto') for cmd, d in test]
    c = [ex(name + '-cold', cmd, d, 'cold') for cmd, d in test]
    if det: bad = [i for i in range(len(test)) if a[i]['exit'] != c[i]['exit'] or a[i]['stdout'] != c[i]['stdout']]
    else:   # nondeterministic command: a memo hit returns an earlier run's value again
        a2 = [ex(name + '-auto2', cmd, d, 'auto') for cmd, d in test]
        bad = [i for i in range(len(test)) if a2[i]['stdout'] == a[i]['stdout']]
        a = a + a2
    row = dict(name=name, cls=cls, deterministic=det, steps=[t[0] for t in test], delta_paths=[sorted(t[1]) for t in test], auto=a, cold=c, differ_steps=bad, verdict='UNSOUND' if bad else 'EQUAL')
    out.append(row); print(row['verdict'], name, [(x['how'], x['exit'], x['ms']) for x in a], '| cold', [(x['exit'], x['ms']) for x in c], flush=True)
    if bad: print('   auto:', repr(a[bad[0]]['stdout'][-200:]), '| cold:', repr(c[bad[0]]['stdout'][-200:]), flush=True)
    json.dump(out, open(HERE + '/results/memo.json', 'w'), indent=1)
