#!/usr/bin/env python3
"""redteam/compare.py: handler answer vs the real cold command, per case -> results/cases.jsonl, summary.json, claims.json.
Classes: UNSOUND (handler answered; exit code or verdict differs from cold), OUTPUT_DIFF (same exit + verdict, output differs after
workload/normalize.py), DECLINED (HTTP 422: keeld runs it cold), HANDLER_ERROR (keeld falls back to cold), EQUAL.
Verdict: test = exit + FAIL lines + 'Test Files'/'Tests'/'Snapshots' summary lines; typecheck = exit + sorted 'error TS' lines;
lint = exit + stdout; any command with a pipe/list operator = exit + normalised stdout.
Usage: python3 redteam/compare.py   (reads redteam/results/{cold,cold2,handler}/)"""
import json, os, re, sys, glob, hashlib, collections
HERE = os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0, os.path.join(HERE, '..', 'workload')); sys.path.insert(0, HERE)
import normalize as NZ
from run import coldkey
ANSI = re.compile(r'\x1b\[[0-9;]*[A-Za-z]')
def nz(cmd, t):
    # harness artefact, not the tool: corepack prints this once per fresh HOME cache state
    t = '\n'.join(l for l in (t or '').split('\n') if not l.startswith('! Corepack is about to download'))
    try: return NZ.normalize(NZ.tool_for_cmd(cmd), t or '')
    except Exception as e: return ANSI.sub('', t or '')
def has_ops(cmd): return bool(re.search(r'\||;|&&|>\s*/|\$\?', cmd.replace('2>&1', '')))
def sig(target, cmd, r):
    so = ANSI.sub('', r.get('stdout') or ''); se = ANSI.sub('', r.get('stderr') or ''); both = so + '\n' + se
    if has_ops(cmd): return ('piped', nz(cmd, r.get('stdout')))
    if target == 'test':
        fails = sorted(set(re.sub(r'\s+\d+ms$', '', l.strip()) for l in both.split('\n') if re.match(r'^\s*(FAIL|×)\s', l)))
        summ = [re.sub(r'\s+', ' ', l.strip()) for l in both.split('\n') if re.match(r'^\s*(Test Files|Tests|Snapshots|Errors)\s', l)]
        other = [l.strip() for l in both.split('\n') if re.search(r'No test files found|obsolete|Unhandled|skipped-by-script', l)]
        return ('test', fails, summ, sorted(set(other)))
    if target in ('typecheck', 'native'):
        return ('tsc', sorted(l.strip() for l in both.split('\n') if 'error TS' in l or 'typecheck-skipped' in l))
    return ('lint', re.sub(r'[ \t]+\n', '\n', NZ.normalize('lint', so)).strip())
# manual triage of every non-EQUAL row into a root cause (regex on case id -> finding code); anything unmatched is UNTRIAGED
TRIAGE = [(r'^t-00[2-9]|^t-074', 'T-SYNTAX'), (r'^t-019|^t-02\d|^t-076', 'T-CONFIG'), (r'^t-039|^t-04[04]|^t-075', 'T-SHADOW'),
          (r'^t-03[012]|^c-299|^n-300|^l-320', 'PKG-SCRIPT'), (r'^t-06[37]', 'ENV-CI'), (r'^t-055', 'T-DELETED-FILE-COUNT'),
          (r'^t-084|^c-26[56]', 'TIMEOUT-STRIPPED'), (r'^t-115|^c-28[01]', 'PIPE-CWD'), (r'^c-1(69|71|75|79|85)', 'TSC-CONFIG'),
          (r'^n-1(70|72|74|76|80|86)', 'TSC-CONFIG'), (r'^n-21[68]', 'N-SLOT-PATH'), (r'^s-376', 'SHIM-ENV-TIMING'), (r'^c-28[34]', 'YARN-TSC')]
FIND = {
 'T-SYNTAX': 'syntax error on a line no selected test executed: testd selects by executed lines, runs 0 files, answers pass; real vitest fails to transform the file',
 'T-CONFIG': 'vitest.config.mts / setupTests.ts / vitest.workspace.ts edit: CONFIG_RE in warm/testd.py lost its backslashes, the edit is treated as an uncovered root code file (0 files); a config file in a delta also poisons the warm workers for every later request (results/poison-isolation.json)',
 'T-SHADOW': 'new file that shadows a module (range.js / range.mjs next to range.ts): rule new-source-file runs 0 files; real vitest resolves the new file and fails',
 'PKG-SCRIPT': 'package.json script edited ("test:app"/"test:typecheck": "echo ..."): handler still runs the tool, real command runs the new script',
 'ENV-CI': '/run has no env field: with CI unset real vitest allows .only and writes missing snapshots (exit 0); handler answers as CI=true (exit 1). keeld must key/decline on env',
 'T-DELETED-FILE-COUNT': 'deleted type-only source file: handler reports 8 test files, real vitest 9 (same exit)',
 'TIMEOUT-STRIPPED': '"timeout 1 <cmd>": handler strips timeout and answers; real command is killed, exit 124',
 'PIPE-CWD': 'pipe stage that reads a workspace file ("| cat - package.json | wc -l"): shellcmd runs the pipe in /tmp, file not found, different stdout',
 'TSC-CONFIG': 'tsconfig.json edit in the delta is ignored (old compiler options / old include are used; invalid JSON still answers exit 0)',
 'N-SLOT-PATH': 'diagnostic text carries the handler slot path (/home/user/native-serve/slot2/m/...) where real tsc prints /home/user/excalidraw/...',
 'SHIM-ENV-TIMING': 'TIMING=1 npx eslint: shim drops the rule timing table (same exit and findings)',
 'YARN-TSC': '"yarn tsc" is answered as tsc (TSC_RUNNERS); the real command fails in this pnpm repo (exit 1)',
}
OWNER = {'test': 'warm (warm/testd.py)', 'typecheck': 'warm (warm/serve.py + tsc_driver.js)', 'native': 'native (native/serve.py)', 'lint': 'rw (rewrite lint server)', 'shim': 'rw (rewrite/eslint-shim)'}
def triage(i):
    for rx, code in TRIAGE:
        if re.search(rx, i): return code
    return 'UNTRIAGED'
def jload(name):
    try: return json.load(open(os.path.join(HERE, 'results', name)))
    except Exception: return None
def load(d):
    o = {}
    for f in glob.glob(os.path.join(HERE, 'results', d, '*.json')):
        try: o[os.path.basename(f)[:-5]] = json.load(open(f))
        except Exception: pass
    return o
def main():
    cases = [json.load(open(f)) for f in sorted(glob.glob(os.path.join(HERE, 'cases', '*.json')))]
    cold, cold2, hand = load('cold'), load('cold2'), load('handler')
    rows = []
    for c in cases:
        k = coldkey(c); co = cold.get(k); h = hand.get(c['id'])
        row = dict(id=c['id'], target=c['target'], cls=c['cls'], cmd=c['cmd'], cwd=c['cwd'], env=c['env'], delta_paths=sorted(c['delta']), coldkey=k, expect=c.get('expect', ''))
        if h is None: row['class'] = 'NOT_RUN'
        elif h['status'] == 'declined': row.update({'class': 'DECLINED', 'reason': h.get('reason', '')[:200]})
        elif h['status'] == 'error': row.update({'class': 'HANDLER_ERROR', 'reason': h.get('reason', '')[:300]})
        elif co is None or co.get('exit') is None: row['class'] = 'NO_COLD'
        else:
            answers = [h] + ([h['second']] if h.get('second') and h['second'].get('status') == 'answered' else [])
            cs = sig(c['target'], c['cmd'], co); verdict = True; same = True
            for a in answers:
                if a.get('exit') != co['exit'] or sig(c['target'], c['cmd'], a) != cs: verdict = False
                if nz(c['cmd'], a.get('stdout')) != nz(c['cmd'], co.get('stdout')) or nz(c['cmd'], a.get('stderr')) != nz(c['cmd'], co.get('stderr')): same = False
            row.update(handler_exit=h.get('exit'), cold_exit=co['exit'], handler_ms=h.get('ms'), cold_ms=co.get('ms'), how=h.get('how'),
                       slower=bool(h.get('ms') and co.get('ms') and h['ms'] > co['ms']))
            row['class'] = 'EQUAL' if verdict and same else ('OUTPUT_DIFF' if verdict else 'UNSOUND')
            if k in cold2 and cold2[k].get('exit') is not None:
                c2 = cold2[k]; row['cold_vs_cold_verdict_equal'] = (c2['exit'] == co['exit'] and sig(c['target'], c['cmd'], c2) == cs)
                row['cold_vs_cold_bytes_equal'] = nz(c['cmd'], c2.get('stdout')) == nz(c['cmd'], co.get('stdout')) and nz(c['cmd'], c2.get('stderr')) == nz(c['cmd'], co.get('stderr'))
                if row['class'] == 'UNSOUND' and not row['cold_vs_cold_verdict_equal']: row['class'] = 'COLD_NONDETERMINISTIC'
                if row['class'] == 'OUTPUT_DIFF' and not row['cold_vs_cold_bytes_equal']: row['class'] = 'EQUAL'; row['note'] = 'output differs cold-vs-cold too'
            if row['class'] != 'EQUAL':
                hs, cs_ = sig(c['target'], c['cmd'], h), cs
                row['handler_sig'] = json.dumps(hs, ensure_ascii=False)[:500]; row['cold_sig'] = json.dumps(cs_, ensure_ascii=False)[:500]
        rows.append(row)
    for r in rows:
        if r['class'] in ('UNSOUND', 'OUTPUT_DIFF'):
            r['finding'] = triage(r['id']); r['owner'] = OWNER[r['target']]; r['exit_differs'] = r.get('handler_exit') != r.get('cold_exit')
    with open(os.path.join(HERE, 'results', 'cases.jsonl'), 'w') as f:
        for r in rows: f.write(json.dumps(r, ensure_ascii=False) + '\n')
    by = collections.defaultdict(collections.Counter)
    for r in rows: by[r['target']][r['class']] += 1; by['all'][r['class']] += 1
    hows = collections.defaultdict(collections.Counter)
    for r in rows:
        if r.get('how'): hows[r['target']][r['how']] += 1
    summ = dict(cases=len(rows), by_target={t: dict(v) for t, v in by.items()}, how={t: dict(v) for t, v in hows.items()},
                unsound=[{k: r.get(k) for k in ('id', 'target', 'cls', 'cmd', 'cwd', 'env', 'delta_paths', 'handler_exit', 'cold_exit', 'how', 'handler_sig', 'cold_sig', 'cold_vs_cold_verdict_equal')} for r in rows if r['class'] == 'UNSOUND'],
                output_diff=[r['id'] for r in rows if r['class'] == 'OUTPUT_DIFF'], cold_nondeterministic=[r['id'] for r in rows if r['class'] == 'COLD_NONDETERMINISTIC'])
    for u in summ['unsound']:
        u['finding'] = triage(u['id']); u['owner'] = OWNER[u['target']]
    fb = collections.defaultdict(lambda: dict(cases=[], owners=set(), exit_differs=0, cold_confirmed_twice=0))
    for r in rows:
        if r['class'] == 'UNSOUND':
            f = fb[r['finding']]; f['cases'].append(r['id']); f['owners'].add(r['owner']); f['exit_differs'] += r['exit_differs']; f['cold_confirmed_twice'] += bool(r.get('cold_vs_cold_verdict_equal'))
    summ['findings'] = {k: dict(what=FIND.get(k, ''), owners=sorted(v['owners']), n_cases=len(v['cases']), exit_code_differs=v['exit_differs'], cold_run_twice_same_verdict=v['cold_confirmed_twice'], cases=v['cases']) for k, v in sorted(fb.items())}
    summ['unsound_by_owner'] = dict(collections.Counter(r['owner'] for r in rows if r['class'] == 'UNSOUND'))
    summ['unsound_fixed_by_owners'] = 0
    summ['declined_reasons'] = dict(collections.Counter(r['target'] + ': ' + re.sub(r"\[.*|: .*", '', json.loads(r['reason']).get('error', '')[:60] if r.get('reason', '').startswith('{') and r['reason'].endswith('}') else r.get('reason', '')[:40]) for r in rows if r['class'] == 'DECLINED'))
    memo = jload('memo.json') or []
    summ['memo_keeld'] = dict(scenarios=len(memo), unsound=[dict(name=m['name'], cls=m['cls'], step=m['steps'][m['differ_steps'][0]], auto=[(a['how'], a['exit'], a['stdout'][-120:]) for a in m['auto']], cold=[(c['exit'], c['stdout'][-120:]) for c in m['cold']]) for m in memo if m['verdict'] == 'UNSOUND'],
                              equal=[m['name'] for m in memo if m['verdict'] == 'EQUAL'], how=dict(collections.Counter(a['how'] for m in memo for a in m['auto'])))
    summ['testd_worker_poisoning'] = jload('poison-isolation.json'); summ['tsc_state_leak'] = jload('tsc-leak.json')
    summ['not_covered'] = ['front/ native small tools', 'gen/ pytest selection', 'SLOWER class: handler and cold boxes ran several cases in parallel, timings are not comparable']
    json.dump(summ, open(os.path.join(HERE, 'results', 'summary.json'), 'w'), indent=1, ensure_ascii=False)
    import datetime
    now = datetime.datetime.utcnow().strftime('%Y-%m-%dT%H:%M:%SZ'); A = by['all']; compared = sum(A.values()) - A.get('NOT_RUN', 0) - A.get('NO_COLD', 0)
    def claim(i, text, ours, unit='cases', baseline=None):
        return dict(id='redteam.' + i, layer='redteam', claim=text, baseline=baseline, ours=ours, unit=unit, equal_outputs=None, repro='python3 redteam/compare.py',
                    result_file='redteam/results/summary.json', measured_at=now, ratio_kind='info')
    nu = A.get('UNSOUND', 0); mu = len(summ['memo_keeld']['unsound'])
    claims = [claim('cases', 'adversarial cases (delta + command line) where the handler answer was compared with the real cold command in base+delta, over warm testd, warm tsc, native tsgo, rw lint server, rw eslint-shim; plus %d keeld memo scenarios (auto vs cold session)' % len(memo), compared, baseline=300),
              claim('equal', 'cases where the handler answered and exit code, verdict and normalised output equal the real command', A.get('EQUAL', 0)),
              claim('declined', 'cases the handler declined (HTTP 422, keeld runs them cold): sound by construction', A.get('DECLINED', 0)),
              claim('unsound_found', 'LOSS: cases where a handler ANSWERED and the real command says otherwise (%d root causes: %s); %d with a different exit code' % (len(fb), ', '.join(sorted(fb)), sum(v['exit_differs'] for v in fb.values())), nu),
              claim('unsound_fixed', 'unsound cases fixed by the owners and re-verified by redteam before the freeze', 0)]
    for o, n in sorted(summ['unsound_by_owner'].items()):
        claims.append(claim('unsound.' + re.sub(r'\W+', '_', o.split(' (')[1].rstrip(')')).strip('_'), 'LOSS: unsound answers of %s: %s' % (o, ', '.join(sorted(k for k, v in fb.items() if o in v['owners']))), n))
    if memo: claims.append(claim('memo_unsound', 'LOSS: keeld memo scenarios (of %d) where a mode=auto session answered differently from a mode=cold session: %s' % (len(memo), ', '.join(m['name'] for m in summ['memo_keeld']['unsound']) or 'none'), mu, unit='scenarios'))
    json.dump(claims, open(os.path.join(HERE, 'results', 'claims.json'), 'w'), indent=1, ensure_ascii=False)
    print('findings', json.dumps({k: (v['n_cases'], v['owners']) for k, v in summ['findings'].items()}, indent=0)); print('memo', summ['memo_keeld']['scenarios'], [m['name'] for m in summ['memo_keeld']['unsound']])
    print(json.dumps(summ['by_target'], indent=1)); print('how', json.dumps(summ['how']))
    for u in summ['unsound']: print('UNSOUND', u['id'], '| handler exit', u['handler_exit'], 'cold exit', u['cold_exit'], '|', u['cmd'][:90])
if __name__ == '__main__': main()
