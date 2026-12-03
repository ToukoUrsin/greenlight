#!/usr/bin/env python3
"""front/coverage.py <trace-cmds.json> [front-url]: which share of the RECORDED agent tool calls would keel-front answer natively?
Dry run (POST /front/try: runs the native path on the base tree only, read-only, nothing is proxied or executed).
trace-cmds.json = [{session, cmd, cwd, ms}] extracted from workload/traces/*.jsonl (see status/front.md)."""
import json, sys, os, urllib.request, collections
cmds = json.load(open(sys.argv[1])); URL = sys.argv[2] if len(sys.argv) > 2 else 'http://127.0.0.1:8791'
T = open(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'token')).read().strip()
def call(body):
    rq = urllib.request.Request(URL + '/front/try', data=json.dumps(body).encode(), headers={'Authorization': 'Bearer ' + T, 'Content-Type': 'application/json'})
    return json.loads(urllib.request.urlopen(rq).read())
HEAVY = ('vitest', 'test:', 'tsc', 'eslint', 'prettier', 'pnpm', 'npx', 'npm ', 'node ')
n = collections.Counter(); ms = collections.Counter(); first = collections.Counter(); ex = []
for c in cmds:
    heavy = any(h in c['cmd'] for h in HEAVY); cls = 'heavy' if heavy else 'small'
    r = call(dict(cmd=c['cmd'])) if c.get('cwd', '.') in ('.', '') else {'how': 'declined'}
    n[cls, r['how']] += 1; ms[cls, r['how']] += c.get('ms', 0)
    if cls == 'small' and r['how'] == 'declined':
        w = c['cmd'].split()[0] if c['cmd'].split() else ''; first[w] += 1
        if len(ex) < 0: ex.append(c['cmd'][:120])
small = n['small', 'native'] + n['small', 'declined']
print(json.dumps(dict(calls=len(cmds), small_calls=small, small_native=n['small', 'native'], small_native_share=round(n['small', 'native'] / max(1, small), 3),
    heavy_calls=n['heavy', 'native'] + n['heavy', 'declined'], heavy_native=n['heavy', 'native'],
    recorded_ms_small_native=ms['small', 'native'], recorded_ms_small_declined=ms['small', 'declined'], declined_small_by_first_word=first.most_common(12))))
