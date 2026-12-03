#!/usr/bin/env python3
"""burst/report.py results/bench-*.jsonl ... : table of the burst measurements.
$ model: Boat bills per second per vCPU; large = 8 vCPU x $0.009/vCPU-h. A burst over k machines for W s costs k*8*W*0.009/3600
(machines reserved for the call); the cold baseline is one large for its wall time. Fleet CPU-s from /proc counters of all
fleet machines (idle machines add ~0)."""
import json, sys, collections, statistics as st
P = 8 * 0.009 / 3600   # $ per large-second
rows = [json.loads(l) for f in sys.argv[1:] for l in open(f)]
sc = [r for r in rows if r['kind'] == 'scale']
if sc:
    print('| machines (large) | wall s (median) | speedup vs cold 1 large | fleet CPU-s | $ reserved (k x wall) | equal: strict / verdict |')
    print('|---|---|---|---|---|---|')
    by = collections.defaultdict(list)
    for r in sc: by[r['k']].append(r)
    for k in sorted(by):
        rs = by[k]; w = st.median(r['wall_ms'] for r in rs) / 1000; cold = rs[0]['cold_ms'] / 1000
        print('| %d | %.1f (%s) | %.2fx (cold %.1f s) | %.0f | $%.5f vs cold $%.5f | %d/%d / %d/%d |' % (k, w, ', '.join('%.1f' % (r['wall_ms'] / 1000) for r in rs),
              cold / w, cold, st.median(r['fleet_cpu_s'] for r in rs), k * w * P, cold * P, sum(r['strict'] for r in rs), len(rs), sum(r['verdict'] for r in rs), len(rs)))
for kind in ('mut', 'tiny', 'conc'):
    for r in rows:
        if r['kind'] != kind: continue
        if kind == 'mut':
            print('mut %s k=%s wall %.1f s cold %.1f s strict=%s mod_pass=%s multiset=%s verdict=%s exit %s/%s local_rerun=%s' % (r['id'], r['k'], r['wall_ms'] / 1000, r['cold_ms'] / 1000,
                  r['strict'], r['mod_pass_lines'], r['line_multiset'], r['verdict'], r['exit'], r['cold_exit'], r['local_rerun']))
        elif kind == 'tiny':
            print('tiny %s wall %d ms burst %d render %d batches %s' % (r['file'], r['wall_ms'], r['burst_ms'], r['render_ms'], r['batches']))
        else:
            print('conc n=%d k=%s makespan %.1f s p50 %.1f s p90 %.1f s max %.1f s fleet CPU-s %.0f' % (r['n'], r['k'], r['makespan_s'], r['p50_ms'] / 1000, r['p90_ms'] / 1000, r['max_ms'] / 1000, r['fleet_cpu_s']))
