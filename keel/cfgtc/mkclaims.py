#!/usr/bin/env python3
"""cfgtc/mkclaims.py: cfgtc/results/claims.json from the result files (nothing typed in by hand).
  config-oracle.json (22 cases, compare.py), config-oracle-deferred.json (first-call rerun, driver starts after the answer),
  e2e-keeld.json (through keeld /exec, e2e_keeld.py)."""
import json, os, statistics
R = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'results'); J = lambda f: json.load(open(os.path.join(R, f)))
o = J('config-oracle.json'); s = o['summary']; rep = 'bash cfgtc/oracle.sh <handler-sandbox> <cold-sandbox>  (python3 cfgtc/compare.py ...; python3 cfgtc/mkclaims.py)'
med = lambda xs: round(statistics.median(xs), 2) if xs else None
claims = [
 {'id': 'cfgtc.oracle', 'layer': 'cfgtc', 'claim': 'pnpm test:typecheck in sessions whose state changes config (11 red-team config cases, n-300, own tsconfig/vitest.config/setupTests/package.json/eslintrc/prettierrc edits): answer vs the real command cold in base+delta at the workspace path; call 1 = config edit, call 2 = + body edit',
  'baseline': 2 * s['cases'], 'ours': 2 * s['equal_both_calls'], 'unit': 'calls equal after normalize (exit + stdout + stderr)', 'equal_outputs': 'unequal: %s' % (s['unequal'] or 'none'),
  'repro': rep, 'result_file': 'cfgtc/results/config-oracle.json', 'measured_at': s['measured_at'], 'ratio_kind': 'count'},
 {'id': 'cfgtc.second_call', 'layer': 'cfgtc', 'claim': 'second call with the same NEW config hash (+1 body edit): warm tsc driver built from the session config (%d of %d new-hash cases; driver ready median %s s after start)' % (s['second_served_by']['driver'], s['new_hash_cases'], s['median_driver_ready_s']),
  'baseline': s['median_cold2_s_same_cases'], 'ours': s['median_second_s_warm_driver'], 'unit': 's wall median', 'equal_outputs': 'see cfgtc.oracle', 'repro': rep, 'result_file': 'cfgtc/results/config-oracle.json', 'measured_at': s['measured_at'], 'ratio_kind': 'time'},
 {'id': 'cfgtc.base_hash_configs', 'layer': 'cfgtc', 'claim': 'config edits tsc does not read (vitest.config, setupTests, .eslintrc on/off, .prettierrc): config hash = base -> today\'s warm worker (keeld\'s guard sends these cold today)',
  'baseline': med([r['cold1_s'] for r in o['cases'] if r['config_hash'] == 'base']), 'ours': med([r['first_s'] for r in o['cases'] if r['config_hash'] == 'base']), 'unit': 's wall median, first call', 'equal_outputs': 'see cfgtc.oracle', 'repro': rep, 'result_file': 'cfgtc/results/config-oracle.json', 'measured_at': s['measured_at'], 'ratio_kind': 'time'},
 {'id': 'cfgtc.first_call_v1', 'layer': 'cfgtc', 'claim': 'LOSS (v1, driver warming during the first call): first call of a new hash vs cold (cold on another large sandbox); %d of %d slower' % (len(s['first_slower_than_cold']), s['new_hash_cases']),
  'baseline': s['median_cold1_s_new_hash'], 'ours': s['median_first_s_new_hash'], 'unit': 's wall median', 'equal_outputs': 'see cfgtc.oracle', 'repro': rep, 'result_file': 'cfgtc/results/config-oracle.json', 'measured_at': s['measured_at'], 'ratio_kind': 'time'},
]
if os.path.exists(os.path.join(R, 'config-oracle-deferred.json')):
    d = J('config-oracle-deferred.json'); ds = d['summary']
    claims.append({'id': 'cfgtc.first_call', 'layer': 'cfgtc', 'claim': 'first call of a new hash, final build (driver starts after the answer), same machine, cold run after: %s' % ', '.join(r['id'] for r in d['cases']),
        'baseline': ds['median_cold1_s_new_hash'], 'ours': ds['median_first_s_new_hash'], 'unit': 's wall median', 'equal_outputs': '%d/%d calls equal' % (2 * ds['equal_both_calls'], 2 * ds['cases']),
        'repro': 'cfgtc/oracle.py handler|cold cases.json <out> <ids> on one sandbox', 'result_file': 'cfgtc/results/config-oracle-deferred.json', 'measured_at': ds['measured_at'], 'ratio_kind': 'time'})
if os.path.exists(os.path.join(R, 'e2e-keeld.json')):
    e = J('e2e-keeld.json'); w = [r for r in e if r['served_by'] == 'driver']
    claims.append({'id': 'cfgtc.keeld_e2e', 'layer': 'cfgtc', 'claim': 'through keeld /exec (patched guard): tsconfig-edited sessions answered by memo-cfg-tsc vs keeld mode=cold; warm steps served by the config-hash driver',
        'baseline': med([r['cold_s'] for r in w]), 'ours': med([r['wall_s'] for r in w]), 'unit': 's wall median (warm steps)', 'equal_outputs': '%d/%d steps equal' % (sum(r['equal'] for r in e), len(e)),
        'repro': 'KEELD_PATCH=1 bash cfgtc/deploy.sh <keeld id>; python3 /home/user/cfgtc/e2e_keeld.py', 'result_file': 'cfgtc/results/e2e-keeld.json', 'measured_at': s['measured_at'], 'ratio_kind': 'time'})
json.dump(claims, open(os.path.join(R, 'claims.json'), 'w'), indent=1)
for c in claims: print(c['id'], c['baseline'], '->', c['ours'], c['unit'], '|', c['equal_outputs'])
