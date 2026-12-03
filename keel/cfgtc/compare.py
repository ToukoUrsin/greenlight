#!/usr/bin/env python3
"""cfgtc/compare.py <handler.jsonl> <cold.jsonl> -> cfgtc/results/config-oracle.json + cfgtc/results/claims.json
Equal = same exit code and identical stdout and stderr after workload/normalize.py (via warm/frame.py, linear-time ROOT regex)."""
import json, os, statistics, sys, datetime
HERE = os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0, os.path.join(HERE, '..', 'warm'))
from frame import normalize
def norm(r): return (r.get('exit'), normalize('tc', r.get('stdout', '')), normalize('tc', r.get('stderr', '')))
H = {json.loads(l)['id']: json.loads(l) for l in open(sys.argv[1]) if l.strip()}
C = {json.loads(l)['id']: json.loads(l) for l in open(sys.argv[2]) if l.strip()}
rows = []
for cid, h in H.items():
    if cid not in C: continue
    c = C[cid]; d1 = h['r1'].get('detail') or {}; d2 = h['r2'].get('detail') or {}
    e1 = 'exit' in h['r1'] and norm(h['r1']) == norm(c['c1']); e2 = 'exit' in h['r2'] and norm(h['r2']) == norm(c['c2'])
    rows.append({'id': cid, 'src': h['src'], 'config_hash': d1.get('config_hash'),
                 'first_s': h['r1'].get('wall_s'), 'first_start': d1.get('start'), 'first_served_by': d1.get('served_by'), 'first_note': d1.get('fallback') or d1.get('tsgo_unsafe') or d1.get('tsgo_skip'),
                 'driver_ready_s': round((h['driver'] or {}).get('warmup_ms') / 1000, 1) if (h['driver'] or {}).get('warmup_ms') else None, 'driver_failed': (h['driver'] or {}).get('failed'),
                 'second_s': h['r2'].get('wall_s'), 'second_start': d2.get('start'), 'second_served_by': d2.get('served_by'), 'second_note': d2.get('fallback'),
                 'cold1_s': c['c1']['wall_s'], 'cold2_s': c['c2']['wall_s'], 'cold1_exit': c['c1']['exit'], 'cold2_exit': c['c2']['exit'],
                 'equal_first': e1, 'equal_second': e2, 'error': h['r1'].get('error') or h['r2'].get('error')})
os.makedirs(HERE + '/results', exist_ok=True)
n = len(rows); eq = sum(r['equal_first'] and r['equal_second'] for r in rows)
med = lambda xs: round(statistics.median(xs), 2) if xs else None
newh = [r for r in rows if r['config_hash'] not in ('base', None, '?')]
warm2 = [r for r in newh if r['second_served_by'] == 'driver']
summ = {'cases': n, 'equal_both_calls': eq, 'unequal': [r['id'] for r in rows if not (r['equal_first'] and r['equal_second'])],
        'new_hash_cases': len(newh), 'base_hash_cases': sum(r['config_hash'] == 'base' for r in rows),
        'first_served_by': {k: sum(r['first_served_by'] == k for r in rows) for k in ('tsgo', 'cold', 'driver', 'base')},
        'second_served_by': {k: sum(r['second_served_by'] == k for r in rows) for k in ('tsgo', 'cold', 'driver', 'base')},
        'median_first_s_new_hash': med([r['first_s'] for r in newh]), 'median_cold1_s_new_hash': med([r['cold1_s'] for r in newh]),
        'median_second_s_warm_driver': med([r['second_s'] for r in warm2]), 'median_cold2_s_same_cases': med([r['cold2_s'] for r in warm2]),
        'median_driver_ready_s': med([r['driver_ready_s'] for r in newh if r['driver_ready_s']]),
        'first_slower_than_cold': [r['id'] for r in rows if r['first_s'] > r['cold1_s'] + 0.5],
        'measured_at': datetime.datetime.now(datetime.timezone.utc).strftime('%Y-%m-%dT%H:%MZ')}
NAME = sys.argv[3] if len(sys.argv) > 3 else 'config-oracle'
json.dump({'summary': summ, 'cases': rows}, open(HERE + '/results/%s.json' % NAME, 'w'), indent=1)
rep = 'cd /home/ubuntu/work/keel && bash cfgtc/oracle.sh <handler-sandbox> <cold-sandbox>'
claims = [
 {'id': 'cfgtc.oracle', 'layer': 'cfgtc', 'claim': 'pnpm test:typecheck in a session whose state changes config (red-team config cases + tsconfig/vitest/setupTests/package.json/eslintrc/prettierrc edits): handler answer vs the real command cold in base+delta, first call and second call (+1 source edit)',
  'baseline': 2 * n, 'ours': 2 * eq, 'unit': 'answers equal after normalize (exit + stdout + stderr)', 'equal_outputs': '%d/%d calls equal; unequal cases: %s' % (2 * eq, 2 * n, summ['unequal'] or 'none'),
  'repro': rep, 'result_file': 'cfgtc/results/config-oracle.json', 'measured_at': summ['measured_at'], 'ratio_kind': 'count'},
 {'id': 'cfgtc.first_call', 'layer': 'cfgtc', 'claim': 'first call for a NEW config hash (race: real command cold | tsgo with the session tsconfig when rule-safe | driver), median over new-hash cases',
  'baseline': summ['median_cold1_s_new_hash'], 'ours': summ['median_first_s_new_hash'], 'unit': 's wall median', 'equal_outputs': 'see cfgtc.oracle; first call slower than cold+0.5 s: %s' % (summ['first_slower_than_cold'] or 'none'),
  'repro': rep, 'result_file': 'cfgtc/results/config-oracle.json', 'measured_at': summ['measured_at'], 'ratio_kind': 'time'},
 {'id': 'cfgtc.second_call', 'layer': 'cfgtc', 'claim': 'second call, same config hash + one more source edit, served by the warm driver built from the session config (after its start-up, median %s s)' % summ['median_driver_ready_s'],
  'baseline': summ['median_cold2_s_same_cases'], 'ours': summ['median_second_s_warm_driver'], 'unit': 's wall median', 'equal_outputs': 'see cfgtc.oracle',
  'repro': rep, 'result_file': 'cfgtc/results/config-oracle.json', 'measured_at': summ['measured_at'], 'ratio_kind': 'time'},
]
if NAME == 'config-oracle': json.dump(claims, open(HERE + '/results/claims.json', 'w'), indent=1)
print(json.dumps(summ, indent=1))
for r in rows: print('%-40s %-17s 1st %5.1fs %-7s %-6s eq=%s | 2nd %5.1fs %-8s %-6s eq=%s | cold %5.1f/%5.1f  %s' % (r['id'], r['config_hash'], r['first_s'] or -1, r['first_start'], r['first_served_by'], r['equal_first'], r['second_s'] or -1, r['second_start'], r['second_served_by'], r['equal_second'], r['cold1_s'], r['cold2_s'], (r['first_note'] or '')[:40]))
