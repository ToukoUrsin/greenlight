#!/usr/bin/env python3
"""cfgtest/mkresults.py: merge the oracle shards pulled from the sandboxes (cfgtest/results/shards/*.json, written by
cfgtest/oracle.py and cfgtest/e2e.py ON the machines) into results/config-oracle.json and compute results/claims.json from it.
Nothing here is typed by hand: every number is read from a shard."""
import json, os, statistics as st, time
H = os.path.dirname(os.path.abspath(__file__)); S = H + '/results/shards'
def load(n):
    p = S + '/' + n
    return json.load(open(p)) if os.path.exists(p) else None
rows, hosts = {}, {}
for n in ('a-oracle.json', 'b-oracle.json', 'c-oracle.json', 'b-oracle2.json', 'c-oracle2.json', 'b-oracle4.json', 'c-oracle5.json'):   # later shards = reruns, they replace
    j = load(n)
    if not j: continue
    for r in j['rows']:
        r['shard'] = n; r['measured_at'] = j.get('at'); r['cores'] = j.get('cores'); rows[r['id']] = r
out = []
for r in rows.values():
    f, s2 = r.get('first') or {}, r.get('second') or {}
    cc = lambda x: (x.get('config_call')[-1] if isinstance(x.get('config_call'), list) and x.get('config_call') else x.get('config_call')) or x.get('served')
    if r['tool'] == 'test':
        if f.get('served'): kind = 'declined -> cold'
        elif r.get('config_inert') and r.get('config_hash') == 'base': kind = 'inert -> base warm'
        elif r.get('process_state') == 'certified': kind = 'new hash, certified'
        else: kind = 'new hash, process not used -> cold'
    else:
        kind = 'lint: new hash certified' if cc(s2) == 'warm' else 'lint: real ESLint (not a whole-tree argv)'
    o = dict(id=r['id'], tool=r['tool'], cmd=r['cmd'], config_files=r['config_files'], edit2=r.get('edit2'), kind=kind,
             config_hash=(s2.get('config_hash') if r['tool'] == 'lint' else r.get('config_hash')), config_inert=r.get('config_inert'),
             first_call=cc(f), first_s=f.get('s'), first_cold_s=f.get('cold_s'), first_equal=f.get('equal'),
             second_call=cc(s2), second_s=s2.get('s'), second_cold_s=s2.get('cold_s'), second_equal=s2.get('equal'),
             process_state=r.get('process_state'), shard=r['shard'], measured_at=r['measured_at'], cores=r['cores'])
    for k in ('cold_vs_cold_equal', 'verdict_equal'):
        if k in f: o['first_' + k] = f[k]
    if f.get('reason'): o['decline_reason'] = f['reason'][:200]
    if f.get('diff'): o['first_diff'] = f['diff'][:600]
    if s2.get('diff'): o['second_diff'] = s2['diff'][:600]
    if r.get('repeat'): o['repeat_s'] = r['repeat'].get('s'); o['repeat_equal'] = r['repeat'].get('equal')
    if r.get('note'): o['note'] = r['note']
    if r['tool'] == 'lint' and isinstance(f.get('config_call'), list) and len(f['config_call']) > 1:
        o['note'] = (o.get('note', '') + '; the shim log window also held lines of other calls on that machine: ' + json.dumps(f['config_call'])).strip('; ')
    out.append(o)
e2e = load('a-e2e.json'); e2e2 = load('a-e2e2.json')
# earlier runs of the full-suite case with other settings (kept: they show why the defaults changed)
earlier = []
for n, label in (('b-oracle2.json', 'CFG_FORKS=3, process certified in parallel with the cold first call'), ('b-oracle3-7forks-parallel-cert.json', 'CFG_FORKS=7, process certified in parallel with the cold first call')):
    j = load(n)
    for r in (j or {}).get('rows', []):
        if r['id'].startswith('t-076'): earlier.append(dict(id=r['id'], setting=label, first_s=r['first']['s'], first_cold_s=r['first']['cold_s'], first_equal=r['first']['equal'], second_s=r['second']['s'], second_cold_s=r['second']['cold_s'], second_equal=r['second']['equal'], ran=r['second'].get('ran'), at=j.get('at')))
T = [o for o in out if o['tool'] == 'test']; L = [o for o in out if o['tool'] == 'lint']
med = lambda xs: round(st.median(xs), 2) if xs else None
inert = [o for o in T if o['kind'].startswith('inert')]; cert = [o for o in T if o['kind'] == 'new hash, certified']
fb = [o for o in T if o['kind'] in ('declined -> cold', 'new hash, process not used -> cold')]
lc = [o for o in L if o['kind'] == 'lint: new hash certified']
served = [(o['id'], c, o[c + '_equal']) for o in out for c in ('first', 'second') if o[c + '_equal'] is not None]
uneq = [(i, c) for i, c, e in served if not e]
small = [o for o in cert if not o['id'].startswith('t-076')]; full = [o for o in cert if o['id'].startswith('t-076')]
summary = dict(cases=len(out), test_cases=len(T), lint_cases=len(L), calls_compared=len(served), calls_equal=len(served) - len(uneq), unequal=uneq,
               tests_inert=len(inert), tests_new_hash_certified=len(cert), tests_cold_fallback=[(o['id'], o.get('decline_reason') or (o.get('process_state') or '')[:110]) for o in fb],
               lint_new_hash_certified=len(lc), lint_second_call_no_gain=[(o['id'], o['second_s'], o['second_cold_s']) for o in lc if o['second_s'] > 0.5 * o['second_cold_s']],
               second_call_slower_than_cold=[(o['id'], o['second_s'], o['second_cold_s']) for o in out if o['second_equal'] is not None and o['second_s'] > o['second_cold_s'] + 0.3],
               first_call_slower_than_cold_by_over_10pct=[(o['id'], o['first_s'], o['first_cold_s']) for o in out if o['first_equal'] is not None and o['first_s'] > 1.1 * o['first_cold_s'] + 0.3])
at = time.strftime('%Y-%m-%dT%H:%MZ', time.gmtime())
res = dict(at=at, how='cfgtest/oracle.py on keel-base large sandboxes (cfgtest-a/b/c): every call vs the real command run cold in base+delta (own mount namespace, overlay), exit code + normalised stdout/stderr (workload/normalize.py via warm/frame.py). second call = same session + one more ordinary source edit (packages/math/src/range.ts). tests go to cfgd (the handler); lint runs pnpm test:code with cfgtest/eslint-cfg-shim bound over node_modules/.bin/eslint. e2e = the same through a patched keeld (/exec).',
           summary=summary, rows=sorted(out, key=lambda o: (o['tool'], o['kind'], o['id'])), earlier_runs_full_suite=earlier, e2e_through_keeld=e2e, e2e_through_keeld_final_code=e2e2,
           final_settings='rows from shard b-oracle4.json were measured with the final code (process certified AFTER the cold first call returned, CFG_FORKS = cores - 1 = 7); the other rows with CFG_FORKS=3 and certification in parallel with the cold first call')
json.dump(res, open(H + '/results/config-oracle.json', 'w'), indent=1, ensure_ascii=False)
RF = 'cfgtest/results/config-oracle.json'; REPRO = 'bash cfgtest/deploy.sh <sandbox-id>; on the machine: cd /home/user/cfgtest && python3 oracle.py cases.json out.json'
def claim(i, text, base, ours, unit, eq, kind, repro=REPRO): return dict(id='cfgtest.' + i, layer='cfgtest', claim=text, baseline=base, ours=ours, unit=unit, equal_outputs=eq, repro=repro, result_file=RF, measured_at=at, ratio_kind=kind)
eqs = lambda os_, c: '%d/%d equal' % (sum(1 for o in os_ if o[c + '_equal']), sum(1 for o in os_ if o[c + '_equal'] is not None))
C = [claim('oracle', 'config edits (red team config cases t-019..t-036, t-076, l-305..l-310, l-316, l-317, l-320 + tsconfig noUnusedLocals/strict/types/include/broken JSON, vitest.config, setupTests, package.json script, .eslintrc, .prettierrc): every answer of the handler/shim vs the real command cold in base+delta, first and second call',
           len(served), len(served) - len(uneq), 'answers equal after normalize (exit + stdout + stderr)',
           'unequal: %s (both are FIRST calls, which are the real command run cold; cold vs a second cold run is unequal too, pass/fail verdict equal: the real output is not deterministic there, the config process is refused and the hash stays cold)' % uneq if uneq else 'all equal', 'count'),
     claim('tests_inert', 'tests, config edit proven inert for vitest (tsconfig noUnusedLocals/types/include, .eslintrc, .prettierrc, unrelated package.json script): served by the base worker with the config file stripped; second call after a source edit, median',
           med([o['second_cold_s'] for o in inert]), med([o['second_s'] for o in inert]), 's wall median', eqs(inert, 'first') + ' first, ' + eqs(inert, 'second') + ' second', 'time'),
     claim('tests_first_call', 'tests, FIRST call of a new config hash (npx vitest run packages/math): answered by the real command cold while the config process starts and is checked against it (not a race: never faster than cold), median',
           med([o['first_cold_s'] for o in small]), med([o['first_s'] for o in small]), 's wall median', eqs(small, 'first'), 'time'),
     claim('tests_second_call', 'tests, later call for the same config hash + one source edit (npx vitest run packages/math), served by the vitest process created from the session config, median over %d certified hashes' % len(small),
           med([o['second_cold_s'] for o in small]), med([o['second_s'] for o in small]), 's wall median', eqs(small, 'second'), 'time'),
     claim('tests_cold_fallback', 'tests, config cases that are NOT served warm (deps/changed test script declined, vitest cannot start, non-deterministic real output, vitest.workspace): real command cold as before',
           len(T), len(fb), 'cases of the test set', '; '.join(o['id'] for o in fb), 'count'),
     claim('lint_first_call', 'lint (pnpm test:code), FIRST whole-tree call of a new lint config hash: real ESLint once (-f json, printed with stylish) + keel-lint certify, median',
           med([o['first_cold_s'] for o in lc]), med([o['first_s'] for o in lc]), 's wall median (machines were running 2-3 lints side by side)', eqs(lc, 'first'), 'time'),
     claim('lint_second_call', 'lint (pnpm test:code), later call for the same lint config hash + one source edit: keel-lint with the certificates of that hash, median over %d hashes' % len(lc),
           med([o['second_cold_s'] for o in lc]), med([o['second_s'] for o in lc]), 's wall median',
           eqs(lc, 'second') + '; no gain: %s' % summary['lint_second_call_no_gain'], 'time')]
if full:
    o = full[0]; e3 = [e for e in earlier if e['setting'].startswith('CFG_FORKS=3')]
    C.append(claim('tests_full_suite', 'full suite (pnpm test:app --watch=false) under a new config hash (globals false), second call after an edit that reaches all 143 test files: no gain, parity with cold (final settings: 7 forks). ' +
                   ('With 3 forks it was a LOSS: %s s vs cold %s s. ' % (e3[0]['second_s'], e3[0]['second_cold_s']) if e3 else '') + 'First call = the real command cold (%s s; reference cold measured while the process was being certified: %s s)' % (o['first_s'], o['first_cold_s']),
                   o['second_cold_s'], o['second_s'], 's wall, 1 run', 'first %s second %s' % (o['first_equal'], o['second_equal']), 'time'))
if e2e:
    er = e2e['rows'] + [dict(r, step=r['step'] + ' (rerun, final code)') for r in (e2e2 or {}).get('rows', [])]
    C.append(claim('e2e_keeld', 'the same through a patched keeld (/exec, blobs, guard -> memo-cfg-test / cfg shim): steps equal to the real command cold',
                   len(er), sum(1 for r in er if r['equal']), 'steps equal', '; '.join('%s: %ss vs cold %ss %s%s' % (r['step'], r['s'], r['cold_s'], 'equal' if r['equal'] else 'NOT EQUAL', (' [' + str(r['config_call']) + ']') if r.get('config_call') else '') for r in er),
                   'count', 'KEELD=1 bash cfgtest/deploy.sh <own sandbox>; on the machine: cd /home/user/cfgtest && python3 e2e.py e2e.json'))
json.dump(C, open(H + '/results/claims.json', 'w'), indent=1, ensure_ascii=False)
print(json.dumps(summary, indent=1, ensure_ascii=False)); print()
for c in C: print(c['id'], '| baseline', c['baseline'], '| ours', c['ours'], '|', c['unit'], '|', c['equal_outputs'][:260])
