#!/usr/bin/env python3
"""shim/prove.py: the shapes real agents type, through the Exec API, warm (tool drop-ins) vs the real command cold.
  run:  python3 shim/prove.py run <keeld-or-front-url> <auto|cold> <out.jsonl> <state>...     state = base | m013 | ...
  cmp:  python3 shim/prove.py cmp <warm.jsonl> <cold.jsonl> [<cold2.jsonl>...]                 -> table (markdown)
cold = mode "cold" of keeld: the real tools, no drop-ins, no handlers. Equal = same exit code and the same text after
workload/normalize.py, stdout and stderr compared separately. P2 cold = P1 cold (keeld rewrites bare 'pnpm test' to the P1 line)."""
import json, sys, time, urllib.request, os
KD = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, KD + '/workload')
import normalize, re
def tool_of(cmd):
    """a line that runs vitest anywhere (pipes, chains, subshells) is normalised with the vitest rules; workload's tool_for_cmd
    looks at the start of the line only ('pnpm test:typecheck && ... && pnpm test:app' -> typecheck: no sorting of per-file lines)"""
    return 'test' if re.search(r'vitest|test:app|pnpm test(?= |$)', cmd) else normalize.tool_for_cmd(cmd)
SHAPES = [
 ('P1', 'pnpm test:app --watch=false'),
 ('P2', 'pnpm test'),
 ('P3', 'pnpm test:typecheck'),
 ('P4', 'npx vitest run packages/math'),
 ('S1', 'pnpm test:app --watch=false 2>&1 | tail -60; echo "TESTS_EXIT=${PIPESTATUS[0]}"'),
 ('S2', "pnpm test:app --watch=false 2>&1 | sed 's/\\x1b\\[[0-9;]*m//g' > /tmp/t2.log; grep -E 'Test Files|Tests |FAIL' /tmp/t2.log"),
 ('S3', '(pnpm test:typecheck > /tmp/a.log 2>&1; echo "tc $?"); (pnpm test:code > /tmp/b.log 2>&1; echo "lint $?"); (pnpm test:app --watch=false > /tmp/c.log 2>&1; echo "test $?"); tail -5 /tmp/*.log'),
 ('S4', 'pnpm test:typecheck && pnpm test:code && pnpm test:app --watch=false'),
 ('S5', 'for i in 1 2 3; do npx vitest run packages/math 2>&1 | tail -4; done'),
 ('S6', 'grep -n "export const" packages/math/src/point.ts | head -3; npx vitest run packages/math/tests/point.test.ts 2>&1 | tail -8'),
]
FIRST = {'base': 'P1', 'm013': 'S1', 'm014': 'S2', 'm041': 'S3'}     # the shape that meets the edit first (pays the test selection run)
def run(url, mode, out, states):
    tok = open(KD + '/.keel-token').read().strip()
    def req(method, path, body=None, raw=None, t=900):
        data = raw if raw is not None else (json.dumps(body).encode() if body is not None else None)
        r = urllib.request.Request(url.rstrip('/') + path, data=data, method=method, headers={'Authorization': 'Bearer ' + tok, 'Content-Type': 'application/json'})
        return urllib.request.urlopen(r, timeout=t).read()
    for st in states:
        dl = {} if st == 'base' else json.load(open(KD + '/workload/mutants/%s/delta.json' % st))
        for p, h in dl.items():
            if h: req('PUT', '/blob/' + h, raw=open(KD + '/workload/blobs/' + h, 'rb').read())
        sess = 'shimp-%s-%s-%d' % (mode, st, time.time())
        shapes = sorted(SHAPES, key=lambda s: s[0] != FIRST.get(st))
        have = set()
        if os.path.exists(out):      # resume: a (state, shape) already answered in this file is not run again
            have = {o['shape'] for o in map(json.loads, open(out)) if o['state'] == st and 'exit' in o}
        for sid, cmd in shapes:
            if (mode == 'cold' and sid == 'P2') or sid in have: continue
            t = time.time()
            try: o = json.loads(req('POST', '/exec', dict(session=sess, cmd=cmd, cwd='.', delta=dl, timeout_s=800, mode=mode)))
            except Exception as e: o = dict(error=repr(e)[:300])
            o.update(state=st, shape=sid, cmd=cmd, mode=mode, s=round(time.time() - t, 2), first=(sid == shapes[0][0]))
            with open(out, 'a') as f: f.write(json.dumps(o) + '\n')
            d = o.get('detail') or {}
            print('%s %s %-4s %6.1fs exit=%s how=%s shim=%s' % (mode, st, sid, o['s'], o.get('exit'), o.get('how'),
                  [(h.get('tool'), h.get('how'), h.get('ms'), (h.get('why') or '')[:60]) for h in d.get('shim') or []]), o.get('error', ''), flush=True)
def cmp(warm, colds):
    C = {}
    for f in colds:
        for l in open(f):
            o = json.loads(l); C[(o['state'], o['shape'])] = o
    for (st, sh) in list(C):
        if sh == 'P1': C.setdefault((st, 'P2'), C[(st, sh)])
    rows = []; W = {}
    for l in open(warm):
        o = json.loads(l); W[(o['state'], o['shape'])] = o       # the last run of a (state, shape) counts
    for (st, sh), o in W.items():
        c = C.get((st, sh)); tool = tool_of(o['cmd'])
        hits = (o.get('detail') or {}).get('shim') or []
        how = '+'.join('%s:%s' % (h.get('tool'), h.get('how')) for h in hits) or o.get('how')
        if c is None or 'exit' not in c or 'exit' not in o: eq, cs = 'no cold ref' if 'exit' in o else 'ERROR', None
        else:
            cs = c['s']
            N = lambda t: normalize.normalize(tool, t)
            # second level: the same text without the lines of PASSING files/tests (' ✓ ...'). Vitest prints them in finish order, so a
            # 'tail -60' window holds other passing files in every run, and a passing test over 300 ms gets a time (normalize drops it)
            P = lambda t: [l for l in N(t).split('\n') if not l.lstrip().startswith('✓')]
            diff = [k for k in ('stdout', 'stderr') if N(o[k]) != N(c[k])]
            soft = [k for k in ('stdout', 'stderr') if P(o[k]) != P(c[k])]
            if o['exit'] != c['exit']: diff.insert(0, 'exit %s vs %s' % (o['exit'], c['exit'])); soft.insert(0, 'exit')
            eq = 'equal' if not diff else ('equal but passing-lines' if not soft else 'DIFF ' + ','.join(diff))
        rows.append((st, sh, o['s'], cs, o.get('exit'), how, eq, o.get('first')))
    if os.environ.get('COMPACT'):      # one line per shape: warm s / cold s + mark per state (= equal, ~ equal but passing-lines, ! differ, ? no cold ref yet)
        sts = []; by = {}
        for r in rows:
            if r[0] not in sts: sts.append(r[0])
            by[(r[1], r[0])] = r
        print('shape  ' + '  '.join('%-14s' % s for s in sts))
        for sh, cmd in SHAPES:
            cells = []
            for s in sts:
                r = by.get((sh, s))
                if not r: cells.append('-'); continue
                mark = {'equal': '=', 'no cold ref': '?', 'ERROR': 'E'}.get(r[6], '~' if r[6].startswith('equal but') else '!')
                cells.append('%4.1f /%4s %s%s' % (r[2], '%.0f' % r[3] if r[3] else '?', mark, '*' if r[7] else ' '))
            print('%-5s  ' % sh + '  '.join('%-14s' % c for c in cells))
    else:
        print('| state | shape | warm s | cold s | exit | answered by | vs real cold |'); print('|---|---|---|---|---|---|---|')
        for st, sh, s, cs, x, how, eq, first in rows:
            print('| %s | %s%s | %.1f | %s | %s | %s | %s |' % (st, sh, '*' if first else '', s, '%.0f' % cs if cs else '-', x, how, eq))
    n = len(rows); print('\n%d calls, %d under 10 s, max %.1f s; %d equal, %d equal but for the listing of passing files/tests, %d differ, %d without cold ref' % (n, sum(r[2] < 10 for r in rows), max(r[2] for r in rows),
          sum(r[6] == 'equal' for r in rows), sum(r[6].startswith('equal but') for r in rows), sum(r[6].startswith('DIFF') for r in rows), sum(r[6] == 'no cold ref' for r in rows)))
if __name__ == '__main__':
    if sys.argv[1] == 'run': run(sys.argv[2], sys.argv[3], sys.argv[4], sys.argv[5:])
    else: cmp(sys.argv[2], sys.argv[3:])
