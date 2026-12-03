#!/usr/bin/env python3
"""gen/report.py DIR: table from DIR/{cold-a.json,cold-b.json,warm.json,keel.json} (outputs of gen/sessions.py). Prints markdown.
Prices = race/cost.py (Boat list: default $0.036/h, large $0.072/h, per-second). Baseline sandbox start = START_S (measured boat new)."""
import json, os, sys
D = sys.argv[1]; START_S = float(os.environ.get('START_S', '1.43'))
PRICE = {'default': 0.036, 'large': 0.072}
cold = json.load(open(os.path.join(D, 'cold-a.json'))) + json.load(open(os.path.join(D, 'cold-b.json')))
cold = {s['session']: s for s in cold}
keel = json.load(open(os.path.join(D, os.environ.get('KEELF', 'keel.json')))); warm = json.load(open(os.path.join(D, os.environ.get('WARMF', 'warm.json'))))
ks = {s['session']: s for s in keel['sessions']}
base_iso = set(warm['calls'][0]['verdict']['bad'])          # tests that fail only when their file runs alone (base)
L = ['| session | cold tool-wait s | keel tool-wait s | test eq exact | test eq mod base-isolation | tc/lint eq | units rerun per apply |', '|---|---|---|---|---|---|---|']
tot = dict(cw=0, kw=0, ccpu=0, n_exact=0, n_mod=0, n_t=0, n_o=0, n_oeq=0, cdol=0)
reruns = []; per_tool = {}
for i in sorted(ks):
    c, k = cold[i], ks[i]
    cw = sum(x['ms'] for x in c['calls']) / 1000; kw = sum(x['ms'] for x in k['calls']) / 1000
    ex = mo = oe = 0; nt = no = 0; rr = []
    for a, b in zip(c['calls'], k['calls']):
        assert a['step'] == b['step'] and a['tool'] == b['tool']
        per_tool.setdefault(a['tool'], [0, 0]); per_tool[a['tool']][0] += a['ms']; per_tool[a['tool']][1] += b['ms']
        if a['tool'] == 'test':
            nt += 1; va, vb = a['verdict'], b['verdict']
            ex += va == vb
            # same verdict once the base-isolation failures are taken out of keel's side (counts adjusted)
            bad_b = [t for t in vb['bad'] if t not in base_iso]; n_iso = len(vb['bad']) - len(bad_b)
            cb = dict(vb['counts']); cb['failed'] = cb.get('failed', 0) - n_iso; cb['passed'] = cb.get('passed', 0) + n_iso
            cb = {x: y for x, y in cb.items() if y}
            mo += (sorted(va['bad']) == bad_b and va['counts'] == cb)
            if b['step'].startswith('apply'): rr.append(len(b['rerun']))
        else:
            no += 1; oe += a['verdict'] == b['verdict']
    reruns += rr
    tot['cw'] += cw; tot['kw'] += kw; tot['n_exact'] += ex; tot['n_mod'] += mo; tot['n_t'] += nt; tot['n_o'] += no; tot['n_oeq'] += oe
    tot['ccpu'] += sum(x['cpu_s'] for x in c['calls'])
    tot['cdol'] += PRICE['default'] * (c['wall_s'] + START_S) / 3600
    L.append('| s%d | %.1f | %.1f | %d/%d | %d/%d | %d/%d | %s |' % (i, cw, kw, ex, nt, mo, nt, oe, no, rr))
n = len(ks)
kdol = PRICE['large'] * keel['wall_s'] / 3600; wdol = PRICE['large'] * warm['wall_s'] / 3600
L += ['', '| total (%d sessions) | baseline: 1 default sandbox/session, cold | keel: 1 large (8 vCPU), keeld unchanged |' % n, '|---|---|---|',
      '| tool-wait sum s | %.0f | %.0f (%.2fx) |' % (tot['cw'], tot['kw'], tot['cw'] / max(tot['kw'], 1e-9)),
      '| tool-wait per session mean s | %.1f | %.1f |' % (tot['cw'] / n, tot['kw'] / n),
      '| makespan s | %.0f (sessions in parallel on own sandboxes: max session) | %.0f (all sessions concurrent) |' % (max(cold[i]['wall_s'] for i in ks) + START_S, keel['wall_s']),
      '| CPU-s | %.0f (tool rusage) | %.0f (whole machine /proc/stat, incl. strace+keeld) + %.0f base build |' % (tot['ccpu'], keel['machine_cpu_s'], warm['machine_cpu_s']),
      '| $ | %.5f | %.5f + %.5f base build |' % (tot['cdol'], kdol, wdol),
      '| test verdict identical | - | %d/%d exact, %d/%d after removing %d base-isolation failures |' % (tot['n_exact'], tot['n_t'], tot['n_mod'], tot['n_t'], len(base_iso)),
      '| typecheck+lint output identical | - | %d/%d |' % (tot['n_oeq'], tot['n_o']),
      '| units rerun per mutant edit (of 84) | 84 (whole suite) | mean %.1f, min %d, max %d, list %s |' % (sum(reruns) / max(1, len(reruns)), min(reruns or [0]), max(reruns or [0]), sorted(reruns)),
      '', 'per tool tool-wait s (cold | keel): ' + ', '.join('%s %.0f | %.0f' % (t, a / 1000, b / 1000) for t, (a, b) in per_tool.items()),
      'base-isolation failures (pass in the full run, fail when the file runs alone): ' + ', '.join(sorted(base_iso))]
print('\n'.join(L))
