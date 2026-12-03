#!/usr/bin/env python3
"""Proof of equivalence + the number that decides usefulness.

For a recorded run ID: pick N edited files spread over the first-touch timeline, and for each file
  (a) resume: clone the latest checkpoint taken before the tool first touched the file, write the edit, finish
  (b) cold:   clone the idle template, write the same edit, run the same command untraced from the start
then compare exit code, stdout and stderr. Both timings include VM restore; resume also includes flattening
the diff checkpoints. Nothing is assumed equal: every pair is executed and diffed.

  verify.py ID [--n 6] [--weak] [--filter REGEX] [--files a,b] [--par 4] [--src-kind harmless|typeerror]
"""
import os, sys, json, re, time, argparse, hashlib, difflib, threading
from concurrent.futures import ThreadPoolExecutor
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import keelres as K
try:
    import normalize as WN          # workload/normalize.py (the contract's normaliser), copied next to this file
except Exception:
    WN = None

ANSI = re.compile(r'\x1b\[[0-9;?]*[A-Za-z]')
DUR = re.compile(r'(?<![\w.])\d+(?:\.\d+)?\s?(?:ms|s|m)\b')
CLOCK = re.compile(r'\b\d{1,2}:\d{2}:\d{2}\b')


TEST_PASS = re.compile(r'^ {3,}✓ ')
FILE_OK = re.compile(r'^ [✓↓] ')
TAIL_D = re.compile(r'\s*<D>\s*$')


def norm_min(b):
    """Minimal normaliser: colours, durations and wall-clock times. Order of lines is kept. Plus one vitest rule, because
    how vitest prints a PASSING test depends on how long it took, not on its verdict:
      - in a passing file a test gets its own line only if it was slower than slowTestThreshold (300 ms): line dropped;
      - in a failed file (" ❯ file (N tests | M failed)") every test is listed and only slow ones carry a duration:
        line kept, duration removed.
    File lines, counts, failing tests and all error text are compared as they are. Measured: 3 of 3 cold-vs-cold pairs
    of the same command and edit differed only in such lines (resume/out/w/ver-pipe-weak-first.txt)."""
    s = CLOCK.sub('<T>', DUR.sub('<D>', ANSI.sub('', b.decode('utf8', 'replace'))))
    out, infail = [], False
    for line in s.split('\n'):
        if TEST_PASS.match(line):
            if not infail:
                continue
            line = TAIL_D.sub('', line)
        elif line.startswith(' ❯ '):
            infail = True
        elif FILE_OK.match(line):
            infail = False
        out.append(line)
    return '\n'.join(out)


def make_edit(guest_path, src_kind):
    base = open(K.RES + '/sq' + guest_path, 'rb').read()
    if re.search(r'\.(test|spec)\.[tj]sx?$', guest_path):
        add = b'\nit("keel injected failure", () => {\n  expect("resumed").toBe("cold");\n});\n'
    elif re.search(r'\.snap$', guest_path):
        # change the first number in a stored snapshot: the test that owns it must now fail
        new, n = re.subn(rb'(\n\s+"[A-Za-z]+": )(\d+)(,\n)', lambda m: m.group(1) + str(int(m.group(2)) + 1).encode() + m.group(3), base, count=1)
        base, add = (new, b'') if n else (base, b'\n\n\n')
    elif re.search(r'\.tsx?$', guest_path):
        add = {'typeerror': b'\nexport const keelEdit: number = "edited";\n', 'syntaxerror': b'\nconst keelEdit = ;\n'}.get(src_kind, b'\nexport const keelEdit = 1;\n')
    elif re.search(r'\.[ch]$', guest_path):
        add = b'\n#warning keel-edit\n'
    else:
        add = b'\n\n\n'
    os.makedirs('/tmp/keel-edits', exist_ok=True)
    f = '/tmp/keel-edits/' + hashlib.sha1((guest_path + src_kind).encode()).hexdigest()[:12]
    open(f, 'wb').write(base + add)
    return f


def one(rid, man, path, weak, src_kind, i, minf=0.35, rule=None, seq=None):
    f = make_edit(path, src_kind)
    spec = ['%s=%s' % (path, f)]
    res = {}

    def a():
        t0 = time.time()
        if seq:      # pipeline "a && b && c": every stage answers from its own recording (keelres.do_rerun_seq)
            r, so, se = K.do_rerun_seq(seq, spec, weak, rule)
        else:
            r, so, se = K.do_rerun(rid, spec, weak, cid='%s-v%d-%d' % (rid, i, os.getpid()), min_fraction=minf, rule=rule)
        res['resume'] = (r, so, se, time.time() - t0)

    def b():
        t0 = time.time()
        out, so, se = K.do_run('cold-%s-%d-%d' % (rid, i, os.getpid()), man['cmd'], man['cwd'], 0, edits=K.load_edits(spec),
                               trace=False, checkpoints=False, keep=False)
        res['cold'] = (out, so, se, time.time() - t0)
    ta, tb = threading.Thread(target=a), threading.Thread(target=b)
    ta.start(); tb.start(); ta.join(); tb.join()
    if 'resume' not in res or 'cold' not in res:
        return {'file': path, 'error': 'run failed', 'have': list(res)}
    r, rso, rse, rs = res['resume']
    c, cso, cse, cs = res['cold']
    eq_exit = r['exit'] == c['exit']
    eq_min = eq_exit and norm_min(rso) == norm_min(cso) and norm_min(rse) == norm_min(cse)
    # order-insensitive: the same lines, in any order (what --rule vitest-env-unordered promises)
    eq_un = eq_exit and sorted((norm_min(rso) + norm_min(rse)).split('\n')) == sorted((norm_min(cso) + norm_min(cse)).split('\n'))
    eq_wn = None
    if WN:
        tool = WN.tool_for_cmd(man['cmd'])
        eq_wn = eq_exit and WN.normalize(tool, (rso + rse).decode('utf8', 'replace')) == WN.normalize(tool, (cso + cse).decode('utf8', 'replace'))
    if seq:
        r['detail']['checkpoint'] = ' '.join('%s:%s' % (s['how'], s.get('checkpoint')) for s in r['detail']['stages'])
        r['detail']['reusable_fraction'] = r['detail']['stages'][-1].get('reusable_fraction')
    row = {'file': path, 'mode': r['detail'].get('mode', 'weak-stat' if weak else 'strict'), 'how': r['how'], 'checkpoint': r['detail'].get('checkpoint'),
           'reusable_fraction': r['detail'].get('reusable_fraction', 1.0), 'resumed_s': round(rs, 2), 'cold_s': round(cs, 2),
           'speedup': round(cs / rs, 2) if rs > 0.001 else None, 'exit_resumed': r['exit'], 'exit_cold': c['exit'],
           'equal_min': eq_min, 'equal_unordered': eq_un, 'equal_normalize_py': eq_wn, 'detail': r['detail'],
           'edit_visible': norm_min(cso) + norm_min(cse) != norm_min(open(K.W + '/r/' + rid + '/stdout', 'rb').read()) + norm_min(open(K.W + '/r/' + rid + '/stderr', 'rb').read())}
    if not eq_min:
        d = list(difflib.unified_diff((norm_min(cso) + norm_min(cse)).splitlines(), (norm_min(rso) + norm_min(rse)).splitlines(), 'cold', 'resumed', lineterm='', n=0))
        row['diff'] = d[:24]
        row['diff_lines'] = len(d)
    return row


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('id'); ap.add_argument('--n', type=int, default=6); ap.add_argument('--weak', action='store_true')
    ap.add_argument('--filter', default=r'\.(tsx?|[ch])$'); ap.add_argument('--files'); ap.add_argument('--par', type=int, default=3)
    ap.add_argument('--src-kind', default='harmless'); ap.add_argument('--tag', default=''); ap.add_argument('--min-fraction', type=float, default=0.35); ap.add_argument('--rule')
    ap.add_argument('--seq', help='comma list of recorded stage ids: verify the pipeline "cmd1 && cmd2 && ..." (ID = the stage the edits are planned on)')
    a = ap.parse_args()
    man, rows = K.plan(a.id, a.weak, a.filter, a.rule)
    seq = a.seq.split(',') if a.seq else None
    if seq:
        man = dict(man, cmd=' && '.join(json.load(open('%s/r/%s/manifest.json' % (K.W, s)))['cmd'] for s in seq))
    rows = [r for r in rows if os.path.isfile(K.RES + '/sq' + r[2])]
    if a.files:
        pick = a.files.split(',')
    else:
        n = min(a.n, len(rows))
        pick = [rows[round(i * (len(rows) - 1) / max(1, n - 1))][2] for i in range(n)]
        pick = list(dict.fromkeys(pick))
    with ThreadPoolExecutor(a.par) as ex:
        out = list(ex.map(lambda ip: one(a.id, man, ip[1], a.weak, a.src_kind, ip[0], a.min_fraction, a.rule, seq), enumerate(pick)))
    mode = ('weak' if a.weak else 'strict') + ('+' + a.rule if a.rule else '')
    fn = '%s/r/%s/verify-%s%s.jsonl' % (K.W, a.id, mode, a.tag)
    with open(fn, 'w') as f:
        for r in out:
            f.write(json.dumps(r) + '\n')
    ok = [r for r in out if 'error' not in r]
    rs = sorted(r['resumed_s'] for r in ok); cs = sorted(r['cold_s'] for r in ok)
    fr = sorted(x[0] for x in rows)
    print(json.dumps({'id': a.id, 'cmd': man['cmd'], 'mode': mode, 'pairs': len(out), 'equal_min': sum(1 for r in ok if r['equal_min']), 'equal_unordered': sum(1 for r in ok if r.get('equal_unordered')),
                      'equal_normalize_py': sum(1 for r in ok if r['equal_normalize_py']), 'edit_visible': sum(1 for r in ok if r['edit_visible']),
                      'cold_s_median': cs[len(cs) // 2] if cs else None, 'resumed_s_median': rs[len(rs) // 2] if rs else None,
                      'resumed_s_best': rs[0] if rs else None, 'resumed_s_worst': rs[-1] if rs else None,
                      'recorded_wall_s': man['wall_s'], 'recorded_progress_s': man['progress_s'], 'checkpoints': len(man['checkpoints']),
                      'plan_files': len(rows), 'plan_fraction_median': K.q(fr, .5), 'plan_fraction_p10': K.q(fr, .1), 'plan_fraction_p90': K.q(fr, .9),
                      'results': fn}))
    for r in out:
        print(json.dumps({k: r.get(k) for k in ('file', 'how', 'checkpoint', 'reusable_fraction', 'resumed_s', 'cold_s', 'equal_min', 'equal_unordered', 'equal_normalize_py', 'edit_visible', 'diff_lines', 'error')}))


if __name__ == '__main__':
    main()
