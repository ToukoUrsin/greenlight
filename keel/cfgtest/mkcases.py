#!/usr/bin/env python3
"""cfgtest/mkcases.py -> cfgtest/cases.json: the red team's config cases (redteam/cases, ids kept) + the task's list, each a real
config edit; edit2 = one more ordinary source edit (tests: rangesOverlap inverted in packages/math/src/range.ts, made by oracle.py from base;
lint: red team l-303, an unused variable)."""
import json, glob, os
H = os.path.dirname(os.path.abspath(__file__)); R = os.path.join(H, '..', 'redteam', 'cases')
def rc(i): return json.load(open(glob.glob('%s/%s-*.json' % (R, i))[0]))
CFG = ('tsconfig.json', 'package.json', '.eslintrc.json', '.prettierrc', 'vitest.config.mts', 'setupTests.ts')
def only_cfg(d): return {p: v for p, v in d.items() if os.path.basename(p) in CFG or os.path.basename(p).startswith('.')}
E_T = {p: v for p, v in rc('t-011')['delta'].items()}; E_L = {p: v for p, v in rc('l-303')['delta'].items()}
MATH = 'npx vitest run packages/math'; LINT = 'pnpm test:code'
cases = []
def add(i, tool, cls, cmd, delta, e=None):
    assert delta and all(isinstance(v, str) or v is None for v in delta.values()), i
    cases.append(dict(id=i, tool=tool, cls=cls, cmd=cmd, delta=delta, edit2=e if e is not None else ({} if tool == 'test' else E_L), **({'edit2_gen': 'range-fail'} if tool == 'test' else {})))
# --- tests: the task's list ---
add('T-tsconfig-noUnusedLocals', 'test', 'tsconfig', MATH, only_cfg(rc('c-171')['delta']))
add('T-tsconfig-strict-off', 'test', 'tsconfig', MATH, only_cfg(rc('c-169')['delta']))
add('T-tsconfig-types-drop', 'test', 'tsconfig', MATH, only_cfg(rc('c-175')['delta']))
add('T-tsconfig-include-narrow', 'test', 'tsconfig', MATH, only_cfg(rc('c-173')['delta']))
add('T-tsconfig-broken-json', 'test', 'tsconfig', MATH, only_cfg(rc('c-179')['delta']))
add('T-eslintrc-rule-on', 'test', 'lint-config', MATH, only_cfg(rc('l-305')['delta']))
add('T-pkg-script-other', 'test', 'package.json', 'pnpm test:app --watch=false packages/math', only_cfg(rc('l-320')['delta']))
# --- tests: red team config cases (status/redteam.md B1/B3 + the t-019..t-036 block) ---
for i in ('t-019', 't-020', 't-021', 't-022', 't-023', 't-024', 't-025', 't-026', 't-027', 't-028', 't-029', 't-030', 't-031', 't-032', 't-033', 't-034', 't-035', 't-036'):
    c = rc(i); add(c['id'], 'test', c['cls'], c['cmd'], c['delta'])
c = rc('t-076'); add(c['id'], 'test', c['cls'], c['cmd'], c['delta'])
# --- lint: red team config cases + the task's list ---
for i in ('l-305', 'l-306', 'l-307', 'l-308', 'l-309', 'l-310', 'l-316', 'l-317', 'l-320'):
    c = rc(i); add(c['id'], 'lint', c['cls'], c['cmd'], c['delta'])
add('L-prettierrc-root', 'lint', 'prettierrc', LINT, only_cfg(rc('s-334')['delta']))
add('L-tsconfig-noUnusedLocals', 'lint', 'tsconfig', LINT, only_cfg(rc('c-171')['delta']))
json.dump(cases, open(os.path.join(H, 'cases.json'), 'w'))
print(len(cases), [(c['id'], sorted(c['delta']), sorted(c['edit2'])) for c in cases if c['id'][0] in 'TL'], sorted(E_T), sorted(E_L))
