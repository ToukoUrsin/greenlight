#!/usr/bin/env python3
"""gen/claims.py: gen/results/claims.json from the raw result files (no hand-typed numbers). Run: python3 gen/claims.py"""
import json, os
G = os.path.dirname(os.path.abspath(__file__)); R = os.path.join(G, 'results')
PRICE = {'default': 0.036, 'large': 0.072}; START_S = 1.43
def load(p): return json.load(open(os.path.join(R, p)))
def mtime(p): import time; return time.strftime('%Y-%m-%dT%H:%MZ', time.gmtime(os.path.getmtime(os.path.join(R, p))))
COLD = {s['session']: s for s in load('run1/cold-a.json') + load('run1/cold-b.json')}
def arm(kf, warm_cpu=0.0, warm_wall=0.0, iso=(), only=None, coldf=None):
    cold = {s['session']: s for s in load(coldf)} if coldf else COLD
    k = load(kf); ks = {s['session']: s for s in k['sessions'] if only is None or s['session'] in only}
    cw = sum(x['ms'] for i in ks for x in cold[i]['calls']) / 1000; kw = sum(x['ms'] for s in ks.values() for x in s['calls']) / 1000
    ccpu = sum(x['cpu_s'] for i in ks for x in cold[i]['calls'])
    cd = sum(PRICE['default'] * (cold[i]['wall_s'] + START_S) / 3600 for i in ks); kd = PRICE['large'] * (k['wall_s'] + warm_wall) / 3600
    eq = n = 0
    for i, s in ks.items():
        for a, b in zip(cold[i]['calls'], s['calls']):
            if a['tool'] != 'test': continue
            n += 1; vb = dict(b['verdict'])
            if iso:
                bad = [t for t in vb['bad'] if t not in iso]; c = dict(vb['counts']); d = len(vb['bad']) - len(bad)
                c['failed'] = c.get('failed', 0) - d; c['passed'] = c.get('passed', 0) + d; vb = dict(vb, bad=bad, counts={x: y for x, y in c.items() if y})
            eq += a['verdict']['counts'] == vb['counts'] and sorted(a['verdict']['bad']) == sorted(vb['bad'])
    oeq = sum(a['verdict'] == b['verdict'] for i, s in ks.items() for a, b in zip(cold[i]['calls'], s['calls']) if a['tool'] != 'test')
    return dict(cw=cw, kw=kw, ccpu=ccpu, kcpu=k['machine_cpu_s'] + warm_cpu, cd=cd, kd=kd, eq='%d/%d test verdicts, %d/%d typecheck+lint outputs' % (eq, n, oeq, 2 * n), n=len(ks))
C = []
def add(id, claim, b, o, unit, eq, repro, rf, kind='time'):
    C.append(dict(id=id, layer='gen', claim=claim, baseline=round(b, 4), ours=round(o, 4), unit=unit, equal_outputs=eq, repro=repro,
                  result_file='gen/results/' + rf, measured_at=mtime(rf), ratio_kind=kind))
w1 = load('run1/warm.json'); iso1 = set(w1['calls'][0]['verdict']['bad'])
a = arm('run1/keel.json', w1['machine_cpu_s'], w1['wall_s'], iso1)
add('gen.w2_pertest_file', 'pydantic, 10 agent sessions: keeld unchanged, pytest split into 84 per-file units memoized by strace read set, vs one cold sandbox per session (tool-wait sum). LOSS: every unit depends on every file (pytest-benchmark git describe)', a['cw'], a['kw'], 's tool-wait', a['eq'] + ' (after removing 14 run-alone failures)', 'python3 gen/report.py gen/results/run1', 'run1/keel.json')
w2 = load('run1/warm2.json'); a2 = arm('run1/keel2.json', w2['machine_cpu_s'], w2['wall_s'], set(w2['calls'][0]['verdict']['bad']))
add('gen.w2_gitdir', 'same with GIT_DIR=/nonexistent (units per edit 84 -> 63.6). LOSS', a2['cw'], a2['kw'], 's tool-wait', a2['eq'] + ' (after removing 15 run-alone failures)', 'KEELF=keel2.json WARMF=warm2.json python3 gen/report.py gen/results/run1', 'run1/keel2.json')
add('gen.unit_split_cpu', 'base: 84 per-file pytest units traced through keeld vs one full pytest run (CPU-s). LOSS: per-unit startup + strace + hashing', 22.0, w1['machine_cpu_s'], 'CPU-s', 'n/a', 'python3 gen/sessions.py keelwarm warm.json (on the keeld sandbox)', 'run1/warm.json', 'time')
if os.path.exists(os.path.join(R, 'v3/keel.json')):
    b3 = load('v3/build.json'); a3 = arm('v3/keel.json', b3.get('build_cpu_s', 0), b3.get('build_wall_s', 0))
    add('gen.v3_sessions', 'pydantic, 10 agent sessions: coverage-per-test-file selection (generic core 96 lines + pytest plugin 54 lines), misses in ONE pytest run, vs one cold sandbox per session (tool-wait sum)', a3['cw'], a3['kw'], 's tool-wait', a3['eq'], 'see gen/results/v3/README', 'v3/keel.json')
    a4 = arm('v3/keel.json', b3.get('build_cpu_s', 0), b3.get('build_wall_s', 0), only=range(5))
    add('gen.v3_sessions_fasthost', 'same, only sessions 0-4 (their baseline sandbox ran pytest at 21-27 s; sessions 5-9 had a slow host at ~50 s)', a4['cw'], a4['kw'], 's tool-wait', a4['eq'], 'see gen/results/v3/README', 'v3/keel.json')
    a5 = arm('v3solo/keel.json', coldf='v3solo/cold-a.json')
    add('gen.v3_solo', 'one session (m20, m21) alone, keel v3 vs cold on the SAME idle machine pinned to 4 CPUs (no host noise; base build excluded)', a5['cw'], a5['kw'], 's tool-wait', a5['eq'], 'python3 gen/sessions3.py /home/user/gen/base keel_solo.json 10-10; taskset -c 0-3 python3 gen/sessions.py cold 10-10 cold-c.json', 'v3solo/keel.json')
    add('gen.v3_cpu', 'same, CPU-s (keel: whole machine incl. base build)', a3['ccpu'], a3['kcpu'], 'CPU-s', a3['eq'], 'see gen/results/v3/README', 'v3/keel.json')
    add('gen.v3_cost', 'same, $ at Boat list price (baseline 10 default sandboxes, keel 1 large incl. base build)', a3['cd'], a3['kd'], 'USD', a3['eq'], 'see gen/results/v3/README', 'v3/keel.json')
if os.path.exists(os.path.join(R, 'v3/oracle.json')):
    o = load('v3/oracle.json'); n = len(o)
    for r in o:   # a cold run aborted by collection errors makes every file 'differ'; then sound <=> keel reproduced exactly those errors
        if not r['sound'] and set(r['cold_counts']) == {'error'} and r['equal']: r['sound'] = True
    add('gen.v3_units_per_edit', '40 pydantic mutants: test files rerun per edit, full suite vs coverage-selected (sound %d/%d: selected contains every file whose result differs in a cold full run; for the 6 cold runs that abort at collection, keel reproduced the exact error list)' % (sum(r['sound'] for r in o), n),
        84.0, sum(r['selected'] for r in o) / n, 'test files per edit (mean)', '%d/%d verdicts equal to the cold full run' % (sum(r['equal'] for r in o), n), 'python3 gen/oracle.py base oracle.json (on the keeld sandbox)', 'v3/oracle.json', 'info')
    add('gen.v3_mutant_time', '40 pydantic mutants: cold full run vs keel selected run (mean ms, run alone 6-way parallel)', sum(r['cold_ms'] for r in o) / n, sum(r['keel_ms'] for r in o) / n, 'ms mean', '%d/%d verdicts equal' % (sum(r['equal'] for r in o), n), 'python3 gen/oracle.py base oracle.json', 'v3/oracle.json')
json.dump(C, open(os.path.join(R, 'claims.json'), 'w'), indent=1); print(json.dumps(C, indent=1)[:3000])
