#!/usr/bin/env python3
"""front/realcheck.py <trace-cmds.json>: equality on REAL agent commands and on memo hits.
Part 1: every recorded agent command (workload/traces) that keel-front answers natively for a base session is also run by
        keeld with mode=cold (real bash -c) in a base session; exit/stdout/stderr must be byte-equal.
Part 2: memo path: read-only commands that are NOT native are learned by keeld (traced), then asked through the front in
        three session states (fresh / delta that touches the read set / delta that does not); a front memo answer must equal
        keeld cold in the same state, and a delta inside the read set must NOT be served from the memo."""
import os, sys, json, time, hashlib, http.client, urllib.parse
cmds = json.load(open(sys.argv[1]))
FRONT = os.environ.get('FRONT', 'http://127.0.0.1:8791'); KEELD = os.environ.get('KEELD', 'http://127.0.0.1:8780')
TOKEN = open(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'token')).read().strip()
class C:
    def __init__(self, url):
        u = urllib.parse.urlparse(url); self.c = http.client.HTTPConnection(u.hostname, u.port, timeout=150)
    def req(self, method, path, body=None):
        if body is not None and not isinstance(body, bytes): body = json.dumps(body).encode()
        self.c.request(method, path, body=body, headers={'Authorization': 'Bearer ' + TOKEN, 'Content-Type': 'application/json'})
        r = self.c.getresponse(); return r.status, r.read()
    def exec(self, session, cmd, delta=None, cwd='.', mode='auto'):
        st, d = self.req('POST', '/exec', dict(session=session, cmd=cmd, cwd=cwd, delta=delta or {}, timeout_s=120, mode=mode)); assert st == 200, (st, d[:200]); return json.loads(d)
front, keeld = C(FRONT), C(KEELD); run = str(int(time.time()) % 100000)
same = lambda a, b: (a['exit'], a['stdout'], a['stderr']) == (b['exit'], b['stdout'], b['stderr'])
# ---- part 1
HEAVY = ('vitest', 'test:', 'tsc', 'eslint', 'prettier', 'pnpm', 'npx', 'npm ', 'node ')
seen, nat, eq, bad = set(), 0, 0, []
keeld.exec('rc-base-' + run, 'true', mode='cold')
for c in cmds:
    if any(h in c['cmd'] for h in HEAVY) or c['cmd'] in seen or c.get('cwd', '.') not in ('.', ''): continue
    seen.add(c['cmd'])
    st, d = front.req('POST', '/front/try', dict(cmd=c['cmd']))
    if json.loads(d)['how'] != 'native': continue
    a = front.exec('rc-fresh-%s-%d' % (run, nat % 5), c['cmd'])
    if a['how'] != 'native': continue
    nat += 1; b = keeld.exec('rc-base-' + run, c['cmd'], mode='cold')
    if same(a, b): eq += 1
    elif len(bad) < 5: bad.append(dict(cmd=c['cmd'][:200], front=[a['exit'], a['stdout'][:150], a['stderr'][:150]], real=[b['exit'], b['stdout'][:150], b['stderr'][:150]]))
print(json.dumps(dict(part='real agent commands answered natively (distinct, base state)', distinct_small_cmds=len(seen), native=nat, equal=eq, mismatch=nat - eq, examples=bad)))
# ---- part 2
MC = ['grep -rn "pointFrom" packages/math/src | head -20', 'grep -rln "vectorFromPoint" packages/math/src', 'find packages/math/src -name "*.ts" | sort | head -30', 'md5sum packages/math/src/point.ts packages/common/src/utils.ts',
      'grep -c "" packages/math/src/*.ts', 'awk "NR<=5" packages/math/src/vector.ts', 'sort package.json | head -5', 'ls -R packages/math/src | wc -l', 'cut -c1-20 packages/common/src/colors.ts | head -5', 'cat packages/math/src/vector.ts | md5sum']
for c in MC: keeld.exec('rc-learn-' + run, c)           # cold + async trace
time.sleep(8)
def put(data):
    h = hashlib.sha256(data).hexdigest(); st, _ = front.req('PUT', '/blob/' + h, data); assert st == 200; return h
states = {'fresh': {}, 'delta-in-read-set': {'packages/math/src/vector.ts': put(b'export const pointFrom = 1; // changed\n')}, 'delta-elsewhere': {'excalidraw-app/zz_unrelated.txt': put(b'x\n')},
          'delta-add-del': {'packages/math/src/zz_new.ts': put(b'export const pointFrom = 2;\n'), 'packages/math/src/point.ts': None},
          'delta-newdir': {'packages/math/src/zzdir/a.ts': put(b'vectorFromPoint pointFrom\n'), 'packages/common/src/utils.ts': put(b'// utils\n')}}
res = {k: dict(front_memo=0, equal=0, mismatch=0, not_memo=0) for k in states}; stale = 0
for sname, dl in states.items():
    for i, c in enumerate(MC):
        sid = 'rc-%s-%s' % (sname[6:15] if sname.startswith('delta-') else sname, run)
        a = front.exec(sid, c, dl)
        b = keeld.exec(sid, c, dl, mode='cold')
        r = res[sname]
        if a['how'] == 'memo' and a['detail'].get('front'):
            r['front_memo'] += 1
            if same(a, b): r['equal'] += 1
            else: r['mismatch'] += 1
        else:
            r['not_memo'] += 1
            if not same(a, b): stale += 1
print(json.dumps(dict(part='memo hits served by the front vs keeld cold, same state', commands=len(MC), by_state=res, non_memo_answers_differing_from_cold=stale)))
