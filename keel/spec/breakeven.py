#!/usr/bin/env python3
"""spec/breakeven.py [ROUND ...]: break-even accuracy of one speculation, from MEASURED cost and lead time.

A speculated call costs C CPU-s (wasted when the prediction misses) and saves W = min(lead, D) wait-seconds when it hits
(lead = time from the prediction to the agent's call, D = duration of the tool). With R = how many CPU-s one second of agent wait is
worth, speculation pays when p * W * R >= (1 - p) * C, i.e. p >= C / (C + W * R).
R from Boat list prices (race/cost.py): a waiting agent holds a default sandbox, 4 vCPU at $0.036/h, so 1 wait-s = 4 vCPU-s (R = 4).
R = 40 is shown too (the agent's wall time valued 10x its sandbox: a person or a paid model seat is waiting).
C and D per tool: medians of the speculative runs in spec/results/*/spec-log.jsonl (cpu_s, run_ms; large = 8 vCPU).
lead: medians from the served calls in the same logs, plus the recorded think-time lead from the simulator (results/loo.json)."""
import glob, json, os, statistics as st, sys
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import specmodel as M
rounds = sys.argv[1:] or [os.path.basename(os.path.dirname(p)) for p in glob.glob(os.path.join(HERE, 'results', '*', 'spec-log.jsonl'))]
C, D, leads, seen = {}, {}, {}, set()
for r in rounds:
    for l in open(os.path.join(HERE, 'results', r, 'spec-log.jsonl')):
        e = json.loads(l)
        k = (e.get('t'), e.get('session'), e.get('key'))
        if k in seen: continue           # the proxy log is cumulative on a machine
        seen.add(k)
        if e.get('kind') == 'spec' and e.get('status') == 'done' and e.get('cpu_s'):
            cls = 'test: whole suite' if (M.tool_of_seg(e['key']) == 'test' and '/' not in e['key']) else M.tool_of_seg(e['key']) if M.tool_of_seg(e['key']) != 'test' else 'test: named files'
            C.setdefault(cls, []).append(e['cpu_s']); D.setdefault(cls, []).append(e['run_ms'] / 1000)
        if e.get('kind') == 'served':
            for s in e.get('served', []):
                cls = 'test: whole suite' if (M.tool_of_seg(s['key']) == 'test' and '/' not in s['key']) else M.tool_of_seg(s['key']) if M.tool_of_seg(s['key']) != 'test' else 'test: named files'
                leads.setdefault(cls, []).append(s['lead_ms'] / 1000)
out = []
print('%-20s %5s %8s %8s %9s | break-even p at lead 3 s / measured lead / lead >= D   (R=4)   | same, R=40' % ('tool', 'n', 'CPU-s', 'wall s', 'lead s'))
for cls in sorted(C):
    c, d = st.median(C[cls]), st.median(D[cls])
    ld = st.median(leads[cls]) if cls in leads else None
    row = dict(tool=cls, n=len(C[cls]), cpu_s=round(c, 1), wall_s=round(d, 1), measured_lead_s=round(ld, 1) if ld is not None else None)
    for R in (4, 40):
        for name, w in (('lead3', min(3, d)), ('measured', min(ld, d) if ld is not None else None), ('full', d)):
            row['p_R%d_%s' % (R, name)] = round(c / (c + w * R), 2) if w else None
    out.append(row)
    f = lambda x: '  -  ' if x is None else '%.2f' % x
    print('%-20s %5d %8.1f %8.1f %9s | %s / %s / %s                                   | %s / %s / %s' % (
        cls, row['n'], c, d, f(row['measured_lead_s']) if ld is not None else '-', f(row['p_R4_lead3']), f(row['p_R4_measured']), f(row['p_R4_full']),
        f(row['p_R40_lead3']), f(row['p_R40_measured']), f(row['p_R40_full'])))
# the same tools if tests are selected per file (warm/: 1-21 files instead of 161): whole-suite C and D x 0.1
for row in list(out):
    if row['tool'] == 'test: whole suite':
        c, d = row['cpu_s'] * 0.1, row['wall_s'] * 0.1
        r2 = dict(tool='test: selected (x0.1, estimate)', cpu_s=round(c, 1), wall_s=round(d, 1))
        for R in (4, 40):
            r2['p_R%d_lead3' % R] = round(c / (c + min(3, d) * R), 2); r2['p_R%d_full' % R] = round(c / (c + d * R), 2)
        out.append(r2)
        print('%-20s %5s %8.1f %8.1f %9s | %.2f /  -   / %.2f                                   | %.2f /  -   / %.2f' % ('test: selected x0.1', 'est', c, d, '-', r2['p_R4_lead3'], r2['p_R4_full'], r2['p_R40_lead3'], r2['p_R40_full']))
json.dump(out, open(os.path.join(HERE, 'results', 'breakeven.json'), 'w'), indent=1)
