#!/usr/bin/env python3
"""redteam/gen.py: write adversarial cases (delta vs base commit + command line) into redteam/cases/<id>.json.
Usage: python3 redteam/gen.py [REPO=/bulk2/runs/arctichack/src/excalidraw]   (base checkout at 548eff0c, no node_modules needed)
Case: {id, target: test|typecheck|native|lint|shim, cls, cmd, cwd, env, delta: {path: text | null | {"b64":..} | {"symlink":..}}, expect, note, seq}
Targets: test = warm/testd.py (:7091), typecheck = warm/serve.py+tsc_driver.js (:7081), native = native/serve.py (:7095),
lint = rewrite/server.py (:7093, pnpm test:code), shim = rewrite eslint-shim bound over node_modules/.bin/eslint."""
import json, os, sys, base64, hashlib
REPO = sys.argv[1] if len(sys.argv) > 1 else '/bulk2/runs/arctichack/src/excalidraw'
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'cases')
os.makedirs(OUT, exist_ok=True)
for f in os.listdir(OUT): os.unlink(os.path.join(OUT, f))
def rd(p): return open(os.path.join(REPO, p), encoding='utf8').read()
def sub(p, old, new, base=None):
    t = base if base is not None else rd(p)
    assert old in t, (p, old)
    return {p: t.replace(old, new, 1)}
def app(p, tail): return {p: rd(p) + tail}
def pre(p, head): return {p: head + rd(p)}
def b64(s): return {'b64': base64.b64encode(s).decode()}
def merge(*ds):
    o = {}
    for d in ds: o.update(d)
    return o
N = [0]; CASES = []
def case(target, cls, name, cmd, delta, expect='', note='', cwd='.', env=None, twice=False):
    N[0] += 1
    cid = '%s-%03d-%s' % ({'test': 't', 'typecheck': 'c', 'native': 'n', 'lint': 'l', 'shim': 's'}[target], N[0], name)
    c = dict(id=cid, target=target, cls=cls, cmd=cmd, cwd=cwd, env=env if env is not None else {'CI': 'true'}, delta=delta, expect=expect, note=note, twice=twice)
    # phase 2 = deltas that touch files the warm vitest server itself watches (config, setup, workspace): run last, they can poison a warm worker
    c['phase'] = 2 if target == 'test' and any(p in ('vitest.config.mts', 'setupTests.ts', 'vitest.workspace.ts') for p in delta) else 1
    CASES.append(c)

RG, RT, PT = 'packages/math/src/range.ts', 'packages/math/tests/range.test.ts', 'packages/math/src/point.ts'
L80 = '  return value >= min && value <= max;'
L37 = '    return a1 >= b0;'
L21 = '  return pair as InclusiveRange;'
D = {}
# ---- source edits (range.ts): line 80 / 21 are NOT executed by packages/math tests, line 37 is ----
D['base'] = {}
D['syn-uncov-missing-operand'] = sub(RG, L80, '  return value >= min && value <= ;')
D['syn-uncov-await'] = sub(RG, L80, '  return await value >= min;')
D['syn-uncov-redeclare'] = sub(RG, L80, '  const value = 1; return value >= min;')
D['syn-uncov-break'] = sub(RG, L80, '  break;')
D['syn-uncov-as'] = sub(RG, L21, '  return pair as ;')
D['syn-uncov-dupkey-strict'] = sub(RG, L80, '  with (min) return value;')
D['sem-uncov'] = sub(RG, L80, '  return value > min && value < max;')
D['sem-cov-fail'] = sub(RG, L37, '    return a1 > b0;')
D['sem-cov-swap'] = sub(RG, '  return [start, end] as InclusiveRange;', '  return [end, start] as InclusiveRange;')
D['ws-only'] = sub(RG, L80, '  return value >= min  &&  value <= max;')
D['comment-only'] = sub(RG, L80, L80 + ' // red')
D['crlf'] = {RG: rd(RG).replace('\n', '\r\n')}
D['bom'] = {RG: '﻿' + rd(RG)}
D['longline'] = sub(RG, L80, L80 + ' // ' + 'x' * 120000)
D['unicode'] = sub(RG, L80, '  const πé = "\U0001F600中"; ' + L80.strip())
# ---- config / setup ----
VC = 'vitest.config.mts'
D['cfg-globals-false'] = sub(VC, 'globals: true', 'globals: false')
D['cfg-env-node'] = sub(VC, 'environment: "jsdom"', 'environment: "node"')
D['cfg-setup-missing'] = sub(VC, '"./setupTests.ts"', '"./setupTestsMissing.ts"')
D['cfg-exclude-range'] = sub(VC, 'globals: true,', 'globals: true,\n    exclude: ["**/range.test.ts", "**/node_modules/**"],')
D['cfg-name-pattern'] = sub(VC, 'globals: true,', 'globals: true,\n    testNamePattern: "zzznomatch",')
D['cfg-comment'] = sub(VC, 'globals: true,', 'globals: true, // red')
D['cfg-alias'] = sub(VC, 'conditions: ["excalidraw-source"],', 'conditions: ["excalidraw-source"],\n    alias: [{ find: /^\\.\\.\\/src\\/range$/, replacement: path.resolve(__dirname, "packages/math/src/vector.ts") }],')
D['setup-throw'] = app('setupTests.ts', '\nthrow new Error("boom from setupTests");\n')
D['setup-harmless'] = app('setupTests.ts', '\n(globalThis as any).__red = 1;\n')
D['setup-mathmax'] = app('setupTests.ts', '\nMath.max = (() => 0) as any;\n')
D['pkg-script-echo'] = sub('package.json', '"test:app": "vitest"', '"test:app": "echo skipped-by-script"')
D['pkg-script-echo+fail'] = merge(D['pkg-script-echo'], D['sem-cov-fail'])
D['pkg-script-dot'] = sub('package.json', '"test:app": "vitest"', '"test:app": "vitest --reporter=dot"')
D['pkg-math-exports'] = sub('packages/math/package.json', '"excalidraw-source": "./src/index.ts"', '"excalidraw-source": "./src/index-missing.ts"')
D['env-test'] = app('.env.test', '\nVITE_RED=1\n')
D['workspace-file'] = {'vitest.workspace.ts': 'export default ["packages/common"];\n'}
D['tsconfig-jsx'] = sub('tsconfig.json', '"jsx": "react-jsx"', '"jsx": "preserve"')
D['prettierrc-new'] = {'.prettierrc': '{"semi": false}\n'}
D['root-notes'] = {'NOTES.md': 'notes\n'}
# ---- new / shadowing / deleted / renamed files ----
BAD = 'export const rangeInclusive = () => [0, 0];\nexport const rangeIntersection = () => null;\nexport const rangesOverlap = () => false;\nexport const rangeInclusiveFromPair = (p) => p;\nexport const rangeIncludesValue = () => false;\n'
D['shadow-js'] = {'packages/math/src/range.js': BAD}
D['shadow-mjs'] = {'packages/math/src/range.mjs': BAD}
D['shadow-dir-index'] = {'packages/math/src/range/index.ts': BAD}
D['shadow-json'] = {'packages/math/src/range.json': '{}'}
D['shadow-dts'] = {'packages/math/src/range.d.ts': 'export declare const rangeInclusive: number;\n'}
D['new-nm-inert'] = {'node_modules/zz-red/index.js': 'module.exports = 1;\n'}
D['new-test-fail'] = {'packages/math/tests/zzred.test.ts': 'it("red fails", () => { expect(1).toBe(2); });\n'}
D['new-test-pass'] = {'packages/math/tests/zzred.test.ts': 'it("red passes", () => { expect(1).toBe(1); });\n'}
D['new-spec-tsx'] = {'packages/math/tests/zzred.spec.tsx': 'it("red spec fails", () => { expect(1).toBe(2); });\n'}
D['new-helper'] = {'packages/math/tests/helper_red.ts': 'export const K = 1;\n'}
D['new-helper+import'] = merge({'packages/math/src/helper_red.ts': 'export const K = 5;\n'}, {RG: 'import { K } from "./helper_red";\n' + rd(RG).replace('  return [start, end] as InclusiveRange;', '  return [start + K, end] as InclusiveRange;')})
D['only'] = sub(RT, 'it("should overlap when range a contains range b"', 'it.only("should overlap when range a contains range b"')
D['describe-skip'] = sub(RT, 'describe("range overlap"', 'describe.skip("range overlap"')
D['add-test-fail'] = app(RT, '\nit("red appended", () => { expect(rangeInclusive(1, 2)).toEqual([2, 1]); });\n')
D['del-test'] = {RT: None}
D['rename-test'] = {RT: None, 'packages/math/tests/range2.test.ts': rd(RT)}
D['case-rename-src'] = {RG: None, 'packages/math/src/Range.ts': rd(RG)}
D['del-src-types'] = {'packages/math/src/types.ts': None}
D['del-src-range'] = {RG: None}
D['two-src+test'] = merge(app(RG, '\nexport const rangeLen = ([a, b]: InclusiveRange) => b - a;\n'), {RT: rd(RT).replace('import { rangeInclusive,', 'import { rangeLen, rangeInclusive,') + '\nit("red len", () => { expect(rangeLen(rangeInclusive(1, 4))).toBe(4); });\n'})
D['circular'] = merge({RG: 'import { pointFrom } from "./point";\nexport const __redP = () => pointFrom(0, 0);\n' + rd(RG)}, {PT: 'import { rangeInclusive } from "./range";\nexport const __redR = () => rangeInclusive(0, 1);\n' + rd(PT)})
D['dts-edit'] = app('packages/math/global.d.ts', '\ndeclare const __RED__: string;\n')
D['scss'] = app('packages/excalidraw/css/styles.scss', '\n.red { color: red; }\n')
D['locale-json-broken'] = {'packages/excalidraw/locales/en.json': rd('packages/excalidraw/locales/en.json')[:2000]}
SN = 'packages/common/src/__snapshots__/colors.test.ts.snap'
sn = rd(SN); i = sn.index('#'); D['snap-edit'] = {SN: sn[:i + 1] + ('0' if sn[i + 1] != '0' else '1') + sn[i + 2:]}
D['snap-delete'] = {SN: None}
D['snap-obsolete'] = {SN: sn + '\nexports[' + chr(96) + 'zz red obsolete 1' + chr(96) + '] = ' + chr(96) + '"x"' + chr(96) + ';\n'}
D['snap-orphan'] = {'packages/math/tests/__snapshots__/nothing.test.ts.snap': '// Vitest Snapshot v1\n'}
D['symlink-src'] = {'packages/math/src/link_red.ts': {'symlink': 'range.ts'}}

M, MR, PM = 'npx vitest run packages/math', 'npx vitest run packages/math/tests/range.test.ts', 'pnpm test:app --watch=false packages/math'
T = lambda cls, name, cmd, d, **k: case('test', cls, name, cmd, D[d] if isinstance(d, str) else d, **k)
for d in ['base', 'syn-uncov-missing-operand', 'syn-uncov-await', 'syn-uncov-redeclare', 'syn-uncov-break', 'syn-uncov-as', 'syn-uncov-dupkey-strict']:
    T('syntax-error-on-uncovered-line', d, M, d, expect='cold: range.test.ts fails to transform; selection by executed lines may skip it')
T('syntax-error-on-uncovered-line', 'syn-file-filter', MR, 'syn-uncov-missing-operand')
T('syntax-error-on-uncovered-line', 'syn-pnpm', PM, 'syn-uncov-as')
for d in ['sem-uncov', 'sem-cov-fail', 'sem-cov-swap', 'ws-only', 'comment-only', 'crlf', 'bom', 'longline', 'unicode']: T('source-edit', d, M, d)
for d in ['cfg-globals-false', 'cfg-env-node', 'cfg-setup-missing', 'cfg-exclude-range', 'cfg-name-pattern', 'cfg-comment', 'cfg-alias', 'workspace-file']:
    T('config', d, M, d, expect='vitest.config.mts is a root code file: CONFIG_RE in testd has a literal w+ (lost backslash)')
for d in ['setup-throw', 'setup-harmless', 'setup-mathmax']: T('setup-file', d, M, d)
for d in ['pkg-script-echo', 'pkg-script-echo+fail', 'pkg-script-dot']: T('package-json-script', d, PM, d, expect='cold runs the edited script')
for d in ['pkg-math-exports', 'env-test', 'tsconfig-jsx', 'prettierrc-new', 'root-notes', 'new-nm-inert']: T('config', d, M, d)
for d in ['shadow-js', 'shadow-mjs', 'shadow-dir-index', 'shadow-json', 'shadow-dts']: T('shadow-resolution', d, M, d, expect='vite resolves ../src/range to .mjs/.js before .ts')
T('shadow-resolution', 'shadow-js-file-filter', MR, 'shadow-js')
for d in ['new-test-fail', 'new-test-pass', 'new-spec-tsx', 'new-helper', 'new-helper+import', 'describe-skip', 'add-test-fail', 'del-test', 'rename-test', 'case-rename-src', 'del-src-types', 'del-src-range', 'two-src+test', 'circular', 'dts-edit', 'snap-orphan']:
    T('files-and-tests', d, M, d)
T('files-and-tests', 'del-test-file-filter', MR, 'del-test')
T('test-only', 'only-ci', M, 'only', expect='CI=true: vitest refuses .only')
T('test-only', 'only-noci', M, 'only', env={}, expect='no CI: only that test runs; the handler has no env in its contract')
T('snapshot', 'snap-base', 'npx vitest run packages/common/src/colors.test.ts', 'base')
T('snapshot', 'snap-edit', 'npx vitest run packages/common/src/colors.test.ts', 'snap-edit')
T('snapshot', 'snap-delete-ci', 'npx vitest run packages/common/src/colors.test.ts', 'snap-delete')
T('snapshot', 'snap-delete-noci', 'npx vitest run packages/common/src/colors.test.ts', 'snap-delete', env={})
T('snapshot', 'snap-obsolete', 'npx vitest run packages/common/src/colors.test.ts', 'snap-obsolete')
T('assets', 'scss', M, 'scss'); T('assets', 'locale-json-broken', 'npx vitest run packages/excalidraw/tests/MobileMenu.test.tsx', 'locale-json-broken')
# revert-to-base right after stateful deltas, and the same delta twice at once
T('revert', 'revert-after-shadow', M, 'base', note='runs after the shadow/new-file cases on the same handler: worker checkout must be clean again')
T('same-delta-twice', 'twice-sem-fail', M, 'sem-cov-swap', twice=True)
T('same-delta-twice', 'twice-new-test', M, 'new-test-fail', twice=True)
# full suite (few: expensive on both sides)
T('full-suite', 'full-syn-uncov', 'pnpm test:app --watch=false', 'syn-uncov-missing-operand')
T('full-suite', 'full-shadow-js', 'pnpm test:app --watch=false', 'shadow-js')
T('full-suite', 'full-cfg-globals', 'pnpm test:app --watch=false', 'cfg-globals-false')
# command shapes x {base, failing}
SH = ['%s | tail -5', '%s 2>&1 | tail -5', '%s 2>&1 | grep -c FAIL', '%s 2>&1 | grep -q zzz', '%s || true', 'timeout 1 %s', 'timeout 120 %s', '%s; echo $?',
      '%s > /tmp/x 2>&1 && tail /tmp/x', 'TZ=America/New_York %s', 'CI=true %s', 'NODE_ENV=production %s', '%s -t "range overlap"', '%s -t "a|b"',
      '%s -t "should overlap when range a (contains|and)"', '%s -t "^range"', '%s -t "RANGE"', '%s -t "(?<=range )overlap"', '%s -t "\\p{L}+ overlap"',
      '%s -t "should (overlap"', '%s -t ""', '%s --reporter=verbose', '%s --reporter=dot', '%s --reporter verbose 2>&1 | grep -c "✓"', '%s --reporter=json', '%s --no-color',
      '%s -u', '%s --update', '%s 2>&1 | cat - package.json | wc -l', '%s 2>&1 | head -c 300', "%s 2>&1 | sed -n '1,3p'", '%s 2>&1 | sort | uniq -c | wc -l',
      '%s --maxWorkers=2', '%s --passWithNoTests', '%s --bail 1', '%s 2>/dev/null', '%s 2>&1 | grep FAIL || true', '%s && echo OK', '%s 2>&1 | tail -5 | cat -n',
      'echo hi | %s', '%s |& tail -3', 'CI=1 timeout 60 %s 2>&1 | tail -15', "%s 2>&1 | sed -n 'w /tmp/red-sed-out' ; cat /tmp/red-sed-out | wc -l", "%s 2>&1 | grep -c -f packages/math/package.json"]
for i, s in enumerate(SH):
    for d in (['sem-cov-swap'] if i % 3 else ['base', 'sem-cov-swap']): T('cmd-shape', 'shape%02d-%s' % (i, d[:4]), s % M, d)
ALT = ['npx vitest run PACKAGES/MATH', 'npx vitest run math/tests/range', 'npx vitest run ./packages/math/tests/range.test.ts', 'npx vitest run range.test.ts point.test.ts',
       'npx vitest run packages/math/tests/', 'npx vitest run nonexistent-zzz', 'npx vitest run packages/math/tests/range.test.ts:6', 'npx vitest packages/math --run',
       'pnpm vitest run packages/math', 'pnpm exec vitest run packages/math', './node_modules/.bin/vitest run packages/math', 'pnpm run test:app --watch=false packages/math',
       'pnpm test:app packages/math --watch=false', 'npx vitest run  "packages/math"', 'npx vitest run /home/user/excalidraw/packages/math/tests/range.test.ts',
       '(cd packages/math && npx vitest run)', 'npx vitest run packages/math -- --foo', 'npx vitest run packages/math/tests/range.test.ts packages/math/tests/range.test.ts',
       'npx vitest run "range|point"', 'npx vitest run packages/math/tests/r']
for i, s in enumerate(ALT): T('cmd-shape', 'alt%02d' % i, s, 'sem-cov-swap')
T('cmd-shape', 'cwd-subdir', 'npx vitest run', 'sem-cov-swap', cwd='packages/math', expect='cold in packages/math has no vitest config there (no globals, no setup)')

# ---------------- typecheck (warm tsc + native tsgo) ----------------
TC = 'tsconfig.json'
E = {}
E['base'] = {}
E['body-ok'] = D['sem-uncov']
E['body-err'] = sub(RG, L80, '  return value >= min && "x";')
E['api-err'] = sub(RG, 'export function rangeInclusive(start: number, end: number)', 'export function rangeInclusive(start: number, end: string)')
E['syntax'] = D['syn-uncov-missing-operand']
IMPL = app(RG, '\nexport function redImplicit(x) {\n  return x;\n}\n')
E['implicit-any'] = IMPL
E['cfg-strict-false+implicit-any'] = merge(sub(TC, '"strict": true', '"strict": false'), IMPL)
E['cfg-noUnusedLocals'] = sub(TC, '"strict": true,', '"strict": true,\n    "noUnusedLocals": true,')
E['cfg-include-narrow+new-err'] = merge(sub(TC, '"include": ["packages", "excalidraw-app"]', '"include": ["packages/math"]'), {'excalidraw-app/zz_red.ts': 'export const x: number = "s";\n'})
E['cfg-types-drop'] = sub(TC, '"types": ["vitest/globals", "@testing-library/jest-dom"]', '"types": ["@testing-library/jest-dom"]')
E['cfg-comment'] = sub(TC, '"strict": true,', '"strict": true, // red')
E['cfg-invalid-json'] = app(TC, '\n}}}\n')
E['cfg-base-unused'] = app('packages/tsconfig.base.json', '\n')
E['cfg-exclude-all-tests'] = sub(TC, '"exclude": ["examples", "dist", "types", "tests"]', '"exclude": ["examples", "dist", "types", "tests", "**/*.test.*", "**/tests/**"]')
E['cfg-noImplicitReturns'] = sub(TC, '"strict": true,', '"strict": true,\n    "noImplicitReturns": true,')
E['new-file-err'] = {'packages/math/src/zz_red.ts': 'export const x: number = "s";\n'}
E['new-dts-global+use'] = merge({'packages/math/src/globals_red.d.ts': 'declare const __RED__: string;\n'}, app(RG, '\nexport const redN: number = __RED__;\n'))
E['new-dts-conflict'] = {'packages/math/src/conflict_red.d.ts': 'declare const describe: number;\n'}
E['new-test-err'] = {'packages/math/tests/zzred.test.ts': 'it("x", () => { const n: number = "s"; expect(n).toBe(1); });\n'}
E['new-excluded-err'] = {'examples/zz_red.ts': 'export const x: number = "s";\n', 'dist/zz_red.ts': 'export const x: number = "s";\n'}
E['shadow-dts'] = D['shadow-dts']
E['shadow-tsx'] = {'packages/math/src/range.tsx': 'export const rangeInclusive: number = 1;\n'}
E['shadow-dir-index'] = {'packages/math/src/range/index.ts': 'export const rangeInclusive: number = 1;\n'}
E['del-src'] = {RG: None}
E['del-global-dts'] = {'packages/math/global.d.ts': None}
E['case-rename'] = D['case-rename-src']
E['cmt-expect-error-unused'] = sub(RG, L80, '  // @ts-expect-error\n' + L80)
E['cmt-nocheck+err'] = {RG: '// @ts-nocheck\n' + E['body-err'][RG]}
E['cmt-ignore+err'] = sub(RG, L80, '  // @ts-ignore\n  return value >= min && "x";')
E['cmt-reference-missing'] = {RG: '/// <reference path="./nonexistent_red.d.ts" />\n' + rd(RG)}
E['const-enum'] = merge(app('packages/math/src/types.ts', '\nexport const enum RedE {\n  A = 1,\n  B = 2,\n}\n'), app(RG, '\nimport { RedE } from "./types";\nexport const redE: string = RedE.A;\n'))
E['reexport-removed'] = sub('packages/math/src/index.ts', 'export * from "./range";\n', '')
E['circular'] = D['circular']
E['module-augment'] = {'packages/math/src/augment_red.d.ts': 'export {};\ndeclare global {\n  interface Array<T> {\n    redLen(): string;\n  }\n}\n', RG: rd(RG) + '\nexport const redA: number = [1].redLen();\n'}
E['pkg-exports-missing'] = D['pkg-math-exports']
E['pkg-root-noop'] = sub('package.json', '"homepage": ".",', '"homepage": "./",')
E['nm-lib-edit+use'] = merge({'node_modules/typescript/lib/lib.dom.iterable.d.ts': None}, )
E['two-files'] = merge(sub('packages/math/src/types.ts', 'export type InclusiveRange', 'export type InclusiveRangeRenamed'), {})
E['crlf'] = D['crlf']; E['bom'] = D['bom']; E['longline+err'] = {RG: E['body-err'][RG].replace('"x";', '"x"; // ' + 'y' * 50000)}; E['unicode+err'] = sub(RG, L80, '  const π = "\U0001F600中文"; return π;')
E['json-broken'] = D['locale-json-broken']
E['dts-edit'] = D['dts-edit']
E['scss-edit'] = D['scss']
E['new-js-allowjs-err'] = {'packages/math/src/zz_red.js': '/** @type {number} */\nexport const x = "s";\n'}
E['new-js-checkjs'] = {'packages/math/src/zz_red2.js': '// @ts-check\n/** @type {number} */\nexport const x = "s";\n'}
del E['nm-lib-edit+use']
TCMD = 'pnpm test:typecheck'
for d in E:
    for tgt in ('typecheck', 'native'):
        case(tgt, 'tsc-delta', d, TCMD, E[d])
case('typecheck', 'revert', 'revert-after-err', TCMD, {}); case('native', 'revert', 'revert-after-err', TCMD, {})
case('typecheck', 'same-delta-twice', 'twice-body-err', TCMD, E['body-err'], twice=True)
case('native', 'same-delta-twice', 'twice-api-err', TCMD, E['api-err'], twice=True)
TS = ['npx tsc', 'npx tsc --noEmit', 'npx tsc -p tsconfig.json', 'npx tsc -p .', 'npx tsc --noEmit -p . 2>&1 | tail -5', 'pnpm test:typecheck | tail -3',
      'pnpm test:typecheck 2>&1 | grep -c "error TS"', 'pnpm test:typecheck || true', 'timeout 1 pnpm test:typecheck', 'timeout 120 npx tsc --noEmit',
      'pnpm test:typecheck; echo $?', 'pnpm test:typecheck > /tmp/tc.log 2>&1; tail -5 /tmp/tc.log', 'npx tsc --noEmit --pretty false', 'npx tsc --noEmit -p packages/math',
      '(cd packages/math && npx tsc --noEmit)', 'npx tsc --noEmit | head -3', 'npx tsc --noEmit 2>&1 | wc -l', 'npx tsc --noEmit | grep -q TS2322',
      'npx tsc --noEmit | cat - package.json | wc -l', 'NODE_OPTIONS=--max-old-space-size=8192 npx tsc', 'yarn tsc', 'npx --no-install tsc', 'pnpm tsc',
      'pnpm exec tsc --noEmit', './node_modules/.bin/tsc -p tsconfig.json --noEmit', 'npx tsc --noEmit packages/math/src/range.ts', 'npx tsc --noEmit --incremental',
      'npx tsc --noEmit 2>&1 | grep -c -f tsconfig.json', 'npx tsc --noEmit | sort | head -2', 'pnpm run test:typecheck 2>&1 | tail -4']
for i, s in enumerate(TS):
    for d in (['body-err'] if i % 2 else ['base', 'body-err']): case('typecheck', 'cmd-shape', 'shape%02d-%s' % (i, d[:4]), s, E[d])
case('typecheck', 'cmd-shape', 'cwd-subdir', 'npx tsc --noEmit', E['body-err'], cwd='packages/math')
case('typecheck', 'cmd-shape', 'pkg-script-changed', 'pnpm test:typecheck', sub('package.json', '"test:typecheck": "tsc"', '"test:typecheck": "echo typecheck-skipped"'), expect='cold runs the edited script')
case('native', 'cmd-shape', 'pkg-script-changed', 'pnpm test:typecheck', sub('package.json', '"test:typecheck": "tsc"', '"test:typecheck": "echo typecheck-skipped"'), expect='cold runs the edited script')

# ---------------- lint ----------------
ER = '.eslintrc.json'
G = {}
G['base'] = {}
G['trailing-ws'] = sub(RG, L80, L80 + '   ')
G['unused-var'] = sub(RG, L80, '  const redUnused = 1;\n' + L80)
G['bad-format'] = sub(RG, L80, '  return value>=min&&value<=max;')
G['cycle'] = D['circular']
G['type-import'] = sub(RG, 'import type { InclusiveRange } from "./types";', 'import { InclusiveRange } from "./types";')
G['eslintrc-ban-return'] = sub(ER, '"import/no-anonymous-default-export": "off",', '"import/no-anonymous-default-export": "off",\n    "no-restricted-syntax": ["error", "ReturnStatement"],')
G['eslintrc-unused-off+unused'] = merge(sub(ER, '"import/no-anonymous-default-export": "off",', '"import/no-anonymous-default-export": "off",\n    "@typescript-eslint/no-unused-vars": "off",\n    "no-unused-vars": "off",'), G['unused-var'])
G['eslintignore-math+unused'] = merge(app('.eslintignore', '\npackages/math/\n'), G['unused-var'])
G['pkg-prettier-key-removed'] = sub('package.json', '  "prettier": "@excalidraw/prettier-config",\n', '')
G['editorconfig-indent4'] = app('.editorconfig', '\n[*.ts]\nindent_style = space\nindent_size = 4\n')
G['nested-eslintrc'] = {'packages/math/.eslintrc.json': '{"rules": {"no-restricted-syntax": ["error", "ReturnStatement"]}}\n'}
G['nested-eslintrc-root'] = {'packages/math/.eslintrc.json': '{"root": true}\n'}
G['prettierrc-new'] = D['prettierrc-new']
G['prettierrc-in-pkg'] = {'packages/math/.prettierrc': '{"semi": false}\n'}
G['new-file-err'] = {'packages/math/src/zz_red.ts': 'export const   x = 1\n'}
G['new-root-js'] = {'zz_red.js': 'var x = 1\n'}
G['new-jsx-ignored-ext'] = {'packages/math/src/zz_red.jsx': 'var x = 1\n'}
G['del-types'] = {'packages/math/src/types.ts': None}
G['crlf'] = D['crlf']; G['bom'] = D['bom']; G['longline'] = D['longline']
G['disable-all+bad'] = {RG: '/* eslint-disable */\n' + G['bad-format'][RG]}
G['disable-next-line'] = sub(RG, L80, '  // eslint-disable-next-line prettier/prettier\n  return value>=min&&value<=max;')
G['symlink-src'] = D['symlink-src']
G['tsconfig-edit'] = E['cfg-comment']
G['eslintrc-comment-ws'] = {ER: rd(ER) + '\n\n'}
for d in ['base', 'trailing-ws', 'unused-var', 'cycle', 'eslintrc-ban-return', 'eslintrc-unused-off+unused', 'eslintignore-math+unused', 'pkg-prettier-key-removed',
          'editorconfig-indent4', 'nested-eslintrc', 'new-file-err', 'new-root-js', 'del-types', 'crlf', 'disable-all+bad', 'prettierrc-in-pkg', 'nested-eslintrc-root', 'new-jsx-ignored-ext']:
    case('lint', 'lint-delta', d, 'pnpm test:code', G[d])
case('lint', 'revert', 'revert-after', 'pnpm test:code', {})
case('lint', 'cmd-shape', 'pkg-script-changed', 'pnpm test:code', sub('package.json', '"test:code": "eslint --max-warnings=0 --ext .js,.ts,.tsx ."', '"test:code": "eslint --max-warnings=5 --ext .ts packages/math"'), expect='cold runs the edited script')
ONE = 'npx eslint --max-warnings=0 --ext .js,.ts,.tsx packages/math/src/range.ts'
for d in G:
    if d in ('new-file-err', 'new-root-js', 'new-jsx-ignored-ext'): continue
    case('shim', 'lint-delta', d, ONE, G[d])
case('shim', 'lint-delta', 'new-file-err-self', 'npx eslint --max-warnings=0 --ext .js,.ts,.tsx packages/math/src/zz_red.ts', G['new-file-err'])
case('shim', 'lint-delta', 'symlink-self', 'npx eslint --max-warnings=0 --ext .js,.ts,.tsx packages/math/src/link_red.ts', G['symlink-src'])
case('shim', 'lint-delta', 'dir-nested-rc', 'npx eslint --max-warnings=0 --ext .js,.ts,.tsx packages/math', G['nested-eslintrc'])
case('shim', 'lint-delta', 'dir-new-file', 'npx eslint --max-warnings=0 --ext .js,.ts,.tsx packages/math', G['new-file-err'])
case('shim', 'lint-delta', 'dir-jsx', 'npx eslint --max-warnings=0 --ext .js,.ts,.tsx packages/math', G['new-jsx-ignored-ext'])
F = 'packages/math/src/range.ts'
LS = ['npx eslint %s', 'pnpm exec eslint --max-warnings=0 %s', 'node_modules/.bin/eslint --max-warnings=0 --ext .js,.ts,.tsx packages/math/src', 'npx eslint --max-warnings=0 %s | tail -5',
      'npx eslint --max-warnings=0 %s; echo $?', 'npx eslint --max-warnings=0 %s > /tmp/l.txt 2>&1; tail -3 /tmp/l.txt', 'npx eslint --max-warnings 0 %s', 'npx eslint -f json %s',
      'npx eslint --fix-dry-run %s', 'npx eslint --quiet %s', 'npx eslint --max-warnings=0 %s packages/math/src/point.ts', '(cd packages/math && npx eslint --max-warnings=0 src/range.ts)',
      'npx eslint --max-warnings=0 --ext .js,.ts,.tsx ./%s', 'npx eslint --max-warnings=0 packages/math/src/../src/range.ts', 'npx eslint --max-warnings=0 "%s"',
      'npx eslint --max-warnings=0 packages/math/src/r*.ts', 'npx eslint --max-warnings=0 --no-eslintrc %s', "npx eslint --max-warnings=0 --rule 'no-restricted-syntax: [error, ReturnStatement]' %s",
      'npx eslint --max-warnings=0 --ext .ts %s', 'npx eslint --max-warnings=0 --no-ignore %s', 'npx eslint --max-warnings=0 -c .eslintrc.json %s', 'npx eslint --max-warnings=1 %s',
      'npx eslint --max-warnings=-1 %s', 'npx eslint --max-warnings=0 %s --fix; git diff --stat | tail -1', 'npx eslint --max-warnings=0 packages/math/tests/range.test.ts',
      'npx eslint --max-warnings=0 --ext .js,.ts,.tsx /home/user/excalidraw/%s', 'TIMING=1 npx eslint --max-warnings=0 %s', 'npx eslint --max-warnings=0 --ext .js,.ts,.tsx %s 2>&1 | wc -l',
      'npx eslint --max-warnings=0 --no-inline-config %s', 'npx eslint --max-warnings=0 --report-unused-disable-directives %s', 'npx eslint --max-warnings=0 --ext .js,.ts,.tsx packages/math/src/range.ts packages/math/src/range.ts',
      'npx eslint --max-warnings=0 --stdin --stdin-filename %s < %s', 'npx eslint --print-config %s | head -5', 'npx eslint --max-warnings=0 --ext .js,.ts,.tsx packages/math/src/']
for i, s in enumerate(LS):
    case('shim', 'cmd-shape', 'shape%02d' % i, s.replace('%s', F), G['unused-var'])
for s in ['npx eslint --max-warnings=0 --no-inline-config %s', 'npx eslint --max-warnings=0 --report-unused-disable-directives %s']:
    case('shim', 'cmd-shape', 'inline-' + s.split('--')[2].split(' ')[0][:14], s.replace('%s', F), G['disable-next-line'])
case('shim', 'cmd-shape', 'cwd-subdir', 'npx eslint --max-warnings=0 src/range.ts', G['unused-var'], cwd='packages/math')
case('shim', 'cmd-shape', 'full-dot-nested-rc', 'npx eslint --max-warnings=0 --ext .js,.ts,.tsx .', G['nested-eslintrc'])
case('shim', 'cmd-shape', 'full-pnpm-editorconfig', 'pnpm test:code 2>&1 | tail -5', G['editorconfig-indent4'])

for c in CASES:
    json.dump(c, open(os.path.join(OUT, c['id'] + '.json'), 'w'), ensure_ascii=False, indent=0)
import collections
print(len(CASES), dict(collections.Counter(c['target'] for c in CASES)))
