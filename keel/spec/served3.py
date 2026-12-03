#!/usr/bin/env python3
"""spec/served3.py ROUND...: per call, both arms of same-host rounds (spec/run_ab3.sh). For calls served from speculation: the wait in
the control arm vs with speculation, by lead (finished before the call / joined while running); for the rest: predicted-but-not-served and
never-predicted heavy calls. Answers: does speculation turn the remaining wait into ~0 for predicted calls? -> results/served3.json"""
import collections, json, os, sys
HERE = os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0, HERE)
import specmodel as M
B = collections.defaultdict(lambda: collections.Counter()); rows = []
for rnd in sys.argv[1:]:
    d = os.path.join(HERE, 'results', rnd); A = {}
    for side in ('spec', 'nospec'):
        for l in open(os.path.join(d, 'calls-%s.jsonl' % side)):
            r = json.loads(l)
            if r.get('kind') == 'call': A.setdefault((r['trace'], r['idx']), {})[side] = r
    for k, v in sorted(A.items()):
        if 'spec' not in v or 'nospec' not in v: continue
        s, n = v['spec'], v['nospec']
        segs, heavy = M.segments(s['cmd'])
        nh = 'control: warm handler' if n.get('how') == 'warm-proc' else 'control: keeld ran the command cold'
        if not heavy: b = 'light'
        elif (s.get('how') or '').startswith('spec'):
            sp = (s.get('detail') or {}).get('spec') or {}
            allseg = len(sp.get('served', [])) == len(segs)
            b = (('served, result ready' if s['how'] == 'spec' else 'served, joined a running one') if allseg else 'served, some launches of the command') + ' | ' + nh
        else: b = 'heavy, not served | ' + nh
        T = B[b]; T['calls'] += 1; T['nospec_ms'] += n.get('ms') or 0; T['spec_ms'] += s.get('ms') or 0
        rows.append(dict(round=rnd, trace=k[0], idx=k[1], bucket=b, nospec_ms=round(n.get('ms') or 0), spec_ms=round(s.get('ms') or 0), nospec_how=n.get('how'), spec_how=s.get('how'), cmd=s['cmd'][:100]))
out = []
print('%-78s %5s %10s %10s %8s' % ('bucket', 'calls', 'control s', 'spec s', 'change'))
for b, T in sorted(B.items()):
    ch = 100 * (T['spec_ms'] - T['nospec_ms']) / T['nospec_ms'] if T['nospec_ms'] else 0
    out.append(dict(bucket=b, calls=T['calls'], control_s=round(T['nospec_ms'] / 1000, 2), spec_s=round(T['spec_ms'] / 1000, 2), change_pct=round(ch, 1)))
    print('%-78s %5d %10.2f %10.2f %+7.1f%%' % (b, T['calls'], T['nospec_ms'] / 1000, T['spec_ms'] / 1000, ch))
json.dump(dict(rounds=sys.argv[1:], buckets=out, calls=rows), open(os.path.join(HERE, 'results', 'served3.json'), 'w'), indent=1)
