#!/usr/bin/env python3
"""keel-trace vs strace: speed and read-set diff. Runs on a keel-base Boat sandbox as user 'user'.
  python3 bench.py speed NAME[,NAME..] RUNS [MODES]     MODES: plain,keel,strace,ptrace   -> results/speed.jsonl (one line per run)
  python3 bench.py diff NAME[,NAME..]                   same execution traced by both (strace runs under keel-trace)
  python3 bench.py table                                results/speed.jsonl -> results/speed.md
strace = memo's shadow tracer command line (strace -f --seccomp-bpf, same syscall set); ptrace = the same without --seccomp-bpf.
The strace parser is memo's own (loaded from ref/keeld.py = memo/keeld.py), so the diff is against what memo really consumes.
"""
import sys, os, re, json, time, subprocess, statistics, collections, threading
HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.environ.get('KEEL_REPO', '/home/user/excalidraw')
RES = os.path.join(HERE, 'results'); os.makedirs(RES, exist_ok=True)
TMP = os.environ.get('KEEL_TMP', '/home/user/trace-tmp'); os.makedirs(TMP, exist_ok=True)
KT = os.path.join(HERE, 'keel-trace-bin')
CMDS = {
    'git-status': 'git status',
    'grep': 'grep -rn "TODO" packages excalidraw-app',
    'prettier': 'pnpm test:other',
    'eslint': 'pnpm test:code',
    'tsc': 'pnpm test:typecheck',
    'vitest-one': 'pnpm vitest run packages/math/tests/point.test.ts',
    'vitest-all': 'pnpm test:app --watch=false',
}
src = open(os.path.join(HERE, 'ref', 'keeld.py')).read()
ns = {'re': re, 'os': os}
exec(re.search(r"^STRACE_SET = \(.*?\)$", src, re.S | re.M).group(0), ns)
exec(src[src.index('# ---------------- strace parsing'):src.index('# outputs are compared')], ns)
STRACE_SET, parse_trace = ns['STRACE_SET'], ns['parse_trace']
sys.path.insert(0, HERE)
from keeltrace import parse_keel_trace, read_summary

def strace_argv(tr, cmd, seccomp=True):
    return ['strace', '-f', '-qq', '-y', '-s', '0', '-X', 'abbrev', '-e', 'signal=none', '-e', 'trace=' + STRACE_SET, '-o', tr] + \
           (['--seccomp-bpf'] if seccomp else []) + ['bash', '-c', cmd]
def keel_argv(outp, inner, extra=()):
    return ['sudo', '--preserve-env', 'env', 'PATH=' + os.environ['PATH'], KT, '-u', 'user', '--out', outp, *extra, '--'] + inner
def run(argv, timeout):
    t0 = time.time()
    with open(os.path.join(TMP, 'out.txt'), 'wb') as fo:
        p = subprocess.Popen(argv, cwd=REPO, stdout=fo, stderr=subprocess.STDOUT, stdin=subprocess.DEVNULL, start_new_session=True)
        # no wait(timeout=): Python polls for the child with sleeps of up to 50 ms, which quantised short commands
        hit = []
        tm = threading.Timer(timeout, lambda: (hit.append(1), subprocess.run(['sudo', 'pkill', '-KILL', '-s', str(p.pid)])))
        tm.start(); rc = p.wait(); dt = time.time() - t0; tm.cancel()
    return dict(wall_s=round(dt, 4), exit=rc, timeout=bool(hit))

def speed(names, runs, modes, timeout):
    for name in names:
        cmd = CMDS[name]
        for i in range(runs):
            for mode in modes:
                tr = os.path.join(TMP, 'sp-%s-%s' % (name, mode))
                if mode == 'plain': r = run(['bash', '-c', cmd], timeout)
                elif mode == 'keel':
                    r = run(keel_argv(tr, ['bash', '-c', cmd]), timeout)
                    s = read_summary(tr)
                    if s: r.update({k: s[k] for k in ('events', 'unique', 'failed_probes', 'lost', 'truncated', 'events_per_s', 'ring_bytes')}); r['npids'] = len(s['pids'])
                else:
                    r = run(strace_argv(tr, cmd, seccomp=(mode == 'strace')), timeout)
                    r['events'] = int(subprocess.run(['wc', '-l', tr], capture_output=True, text=True).stdout.split()[0]) if os.path.exists(tr) else None
                r.update(name=name, cmd=cmd, mode=mode, run=i, load1=os.getloadavg()[0], at=time.strftime('%H:%M:%S', time.gmtime()), host=os.uname().nodename, cpus=os.cpu_count())
                print(json.dumps(r), flush=True)
                with open(os.path.join(RES, 'speed.jsonl'), 'a') as f: f.write(json.dumps(r) + '\n')

def diff(names, timeout):
    for name in names:
        cmd = CMDS[name]
        st, kt = os.path.join(TMP, 'df-%s.strace' % name), os.path.join(TMP, 'df-%s.jsonl' % name)
        for p in (st, kt):
            if os.path.exists(p): os.unlink(p)
        r = run(keel_argv(kt, strace_argv(st, cmd), ['--skip-root']), timeout)
        summ = read_summary(kt) or {}
        sev, sflags, spids = parse_trace(st, REPO)
        kev, kflags, kpids = parse_keel_trace(kt)
        sc = {}
        for line in open(kt, errors='replace'):
            try: j = json.loads(line)
            except Exception: continue
            if j.get('op') in ('r', 'w'): sc.setdefault((j['op'], j.get('kind'), j['path']), j['sc'])
        S = {(k, p) for op, p, k in sev if op == 'r' and p}
        K = {(k, p) for op, p, k in kev if op == 'r'}
        SW = {p for op, p, k in sev if op == 'w' and p}; KW = {p for op, p, k in kev if op == 'w'}
        KP = {p for k, p in K}
        s_only, k_only = sorted(S - K), sorted(K - S)
        why = collections.defaultdict(list)
        for k, p in s_only:
            if p.endswith(' (deleted)') and p[:-10] in KP | KW: why['strace -y prints "<path> (deleted)" for an fd whose file was unlinked; keel-trace has the plain path'].append((k, p))
            elif re.match(r'^(pipe|socket|anon_inode):', os.path.basename(p)) or re.search(r'/(pipe|socket|anon_inode):\[', p): why['not a file: strace -y label of a pipe/socket fd, joined to the cwd by memo\'s parser'].append((k, p))
            elif p in KP: why['same path, other kind (keel-trace has it as %s)' % ','.join(sorted(k2 for k2, p2 in K if p2 == p))].append((k, p))
            elif p in KW: why['keel-trace has it as a write only'].append((k, p))
            else: why['UNEXPLAINED'].append((k, p))
        by_sc = collections.Counter(sc.get(('r', k, p), '?') + ':' + k for k, p in k_only)
        res = dict(name=name, cmd=cmd, run=r, keel_summary={k: v for k, v in summ.items() if k != 'pids'},
                   strace_reads=len(S), keel_reads=len(K), common=len(S & K), strace_only=len(s_only), keel_only=len(k_only),
                   superset=(len(why.get('UNEXPLAINED', [])) == 0),
                   strace_only_why={w: dict(n=len(v), sample=v[:8]) for w, v in why.items()},
                   keel_only_by_hook=dict(by_sc), keel_only_sample={h: [p for k, p in k_only if sc.get(('r', k, p), '?') + ':' + k == h][:6] for h in by_sc},
                   strace_writes=len(SW), keel_writes=len(KW), writes_strace_only=sorted(SW - KW)[:20], writes_keel_only=sorted(KW - SW)[:20],
                   n_writes_strace_only=len(SW - KW), n_writes_keel_only=len(KW - SW),
                   strace_flags=sorted(sflags), keel_flags=sorted(kflags), pids_strace=len(spids), pids_keel=len(kpids), pids_missing_in_keel=len(spids - kpids))
        json.dump(res, open(os.path.join(RES, 'diff-%s.json' % name), 'w'), indent=1)
        print(json.dumps({k: res[k] for k in ('name', 'strace_reads', 'keel_reads', 'common', 'strace_only', 'keel_only', 'superset', 'n_writes_strace_only', 'n_writes_keel_only', 'pids_missing_in_keel')}), flush=True)
        for w, v in why.items(): print('   strace-only %5d  %s  e.g. %s' % (len(v), w, v[:3]), flush=True)
        print('   keel-only by hook:', dict(by_sc), flush=True)

def table():
    rows = collections.defaultdict(lambda: collections.defaultdict(list)); ev = {}
    for line in open(os.path.join(RES, 'speed.jsonl')):
        r = json.loads(line); rows[r['name']][r['mode']].append(r)
    out = ['| command | untraced s (median, runs) | strace --seccomp-bpf | strace ptrace | keel-trace | keel events (unique), events/s, lost |', '|---|---|---|---|---|---|']
    def cell(rs, base):
        if not rs: return '-'
        ws = [r['wall_s'] for r in rs if not r['timeout']]
        if not ws: return 'timeout >%ds (n=%d)' % (max(r['wall_s'] for r in rs), len(rs))
        f = (lambda w: '%.3f' % w) if max(ws) < 1 else (lambda w: '%.2f' % w) if max(ws) < 20 else (lambda w: '%.1f' % w)
        m = statistics.median(ws); s = f(m)
        if base: s += ' (%.2fx)' % (m / base)
        s += ' [%s]' % ' '.join(f(w) for w in ws)
        if any(r['timeout'] for r in rs): s += ' +%d timeout' % sum(r['timeout'] for r in rs)
        if any(r['exit'] not in (0,) for r in rs): s += ' exit=%s' % sorted({r['exit'] for r in rs})
        return s
    for name in CMDS:
        if name not in rows: continue
        m = rows[name]; pw = [r['wall_s'] for r in m.get('plain', []) if not r['timeout']]; base = statistics.median(pw) if pw else None
        k = m.get('keel', [])
        kinfo = '%d (%d), %d/s, lost %d' % (statistics.median(r.get('events', 0) for r in k), statistics.median(r.get('unique', 0) for r in k), statistics.median(r.get('events_per_s', 0) for r in k), max(r.get('lost', 0) for r in k)) if k and 'events' in k[0] else '-'
        out.append('| %s | %s | %s | %s | %s | %s |' % (name + ' (' + CMDS[name] + ')', cell(m.get('plain'), None), cell(m.get('strace'), base), cell(m.get('ptrace'), base), cell(k, base), kinfo))
    open(os.path.join(RES, 'speed.md'), 'w').write('\n'.join(out) + '\n'); print('\n'.join(out))

if __name__ == '__main__':
    a = sys.argv[1:]
    to = int(os.environ.get('KEEL_TIMEOUT', '1500'))
    if a[0] == 'speed': speed(a[1].split(','), int(a[2]), (a[3] if len(a) > 3 else 'plain,keel,strace').split(','), to)
    elif a[0] == 'diff': diff(a[1].split(','), to)
    elif a[0] == 'table': table()
