#!/usr/bin/env python3
"""burst/bench.py: measurements against the burst head (bvt.py on this machine, :7790). Writes JSON lines to results/.
  scale  <ks e.g. 1,2,4,6> <reps> [mode]   full suite (161 files) at base on k machines: wall, per-machine batches,
                                           fleet CPU-s (agents' /proc cpu counters), equality vs the cold base run (~/base2.*)
  tiny   <reps>                            startup overhead: one 1-ms test file through the fleet vs its own duration
  mut    <ids file or N> [k]               full suite with each mutant delta (mutants60.json); equality vs ~/coldref/<id>.*
  conc   <sessions> [k]                    <sessions> concurrent full-suite calls, each a different mutant delta
"""
import json, os, sys, time, threading, urllib.request, re
HERE = os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0, HERE)
import frame
TOKEN = open(os.path.join(HERE, 'token')).read().strip()
FLEET = [u for u in os.environ.get('FLEET', '').split(',') if u]
HEAD = 'http://127.0.0.1:7790'
CANON = '/home/user/excalidraw'
os.makedirs(os.path.join(HERE, 'results'), exist_ok=True)
ORDER = [int(x) for x in os.environ.get('ORDER', '').split(',') if x]   # machine order for scale runs (fastest first)
OUT = open(os.path.join(HERE, 'results', 'bench-%s.jsonl' % time.strftime('%H%M%S')), 'a')

def call(url, body=None, timeout=3600):
    rq = urllib.request.Request(url, data=None if body is None else json.dumps(body).encode(), headers={'Authorization': 'Bearer ' + TOKEN, 'content-type': 'application/json'})
    return json.loads(urllib.request.urlopen(rq, timeout=timeout).read())

def cpu():
    v = {}
    def one(i, u):
        try: v[i] = call(u + '/', timeout=20)['cpu_busy_ms']
        except Exception: v[i] = None
    th = [threading.Thread(target=one, args=(i, u)) for i, u in enumerate(FLEET)]
    for t in th: t.start()
    for t in th: t.join()
    return v

def classes(r, co, ce, cexit):
    so, se = frame.pnpm_frame('vt', r['stdout'], r['exit'])
    se = se + r['stderr']
    fix = lambda s: s.replace('/home/user/vt2', CANON).replace('/home/user/vt1', CANON).replace('/home/user/cw', CANON)
    a, b = frame.normalize('vt', fix(so)), frame.normalize('vt', co)
    x, y = frame.normalize('vt', fix(se)), frame.normalize('vt', ce)
    noslow = lambda s: '\n'.join(l for l in s.split('\n') if not re.match(r'^\s{3,}✓ ', l))
    ms_ = lambda s: sorted(l for l in noslow(s).split('\n') if l.strip())
    ex = r['exit'] == cexit
    def body(s):   # drop pnpm's install preamble (cold harness worktree copy re-ran pnpm prepare)
        l = s.split('\n'); i = next((k for k, t in enumerate(l) if ' RUN ' in t or t.startswith('RUN ')), 0); return '\n'.join(l[i:])
    def noenv(s):  # Sass prints its deprecation warning per compile: once per warm worker, many times per cold run
        return '\n'.join(t for t in s.split('\n') if t.strip() and not t.startswith('DEPRECATION WARNING [legacy-js-api]') and not t.startswith('More info: https://sass-lang.com') and not t.startswith('! Corepack is about to download'))
    return dict(strict=a == b and x == y and ex, mod_env=body(a) == body(b) and noenv(x) == noenv(y) and ex, mod_pass_lines=noslow(a) == noslow(b) and noslow(x) == noslow(y) and ex,
                line_multiset=ms_(a) == ms_(b) and ms_(x) == ms_(y) and ex,
                # every line of the cold run, mod env noise, mod order of file lines (completion order) and slow-pass lines (timing)
                lines_mod_env=ms_(body(a)) == ms_(body(b)) and ms_(noenv(x)) == ms_(noenv(y)) and ex,
                verdict=frame.verdict('vt', a + '\n' + x) == frame.verdict('vt', b + '\n' + y) and ex, exit=r['exit'], cold_exit=cexit)

def cold(prefix):
    fx = lambda s: s.replace('/home/user/cw', CANON)
    co = fx(open(prefix + '.out', errors='surrogateescape').read()); ce = fx(open(prefix + '.err', errors='surrogateescape').read())
    m = re.search(r'exit (\d+) ms (\d+)', open(prefix + '.done').read())
    return co, ce, int(m.group(1)), int(m.group(2))

def one(body):
    t = time.time(); r = call(HEAD + '/burst', body); return r, (time.time() - t) * 1000

def summarize(r):
    b = r['detail']['burst']
    return dict(burst_ms=b['burst_ms'], render_ms=b['render_ms'], render_wait_ms=b['render_wait_ms'], machines=b['machines'],
                local_rerun=len(b['local_rerun']), batches=sorted([(x['m'], x['files'], x.get('wall_ms'), x.get('rerun_ms'), x.get('error')) for x in b['batches']], key=lambda x: (x[0], -(x[2] or 0)))[:60])

def dump(name, r):
    d = os.path.join(HERE, 'results', 'out'); os.makedirs(d, exist_ok=True)
    open(os.path.join(d, name + '.out'), 'w', errors='surrogateescape').write(r['stdout'])
    open(os.path.join(d, name + '.err'), 'w', errors='surrogateescape').write(r['stderr'])

def emit(rec):
    OUT.write(json.dumps(rec) + '\n'); OUT.flush()
    print(json.dumps({k: v for k, v in rec.items() if k != 'batches'}), flush=True)

cmd = sys.argv[1]
if cmd == 'scale':
    ks = [int(x) for x in sys.argv[2].split(',')]; reps = int(sys.argv[3]); mode = sys.argv[4] if len(sys.argv) > 4 else 'lpt'
    co, ce, cexit, cms = cold(os.path.expanduser(os.environ.get('COLDBASE', '~/coldbase-w1/base2')))   # cold run on a fam-26 large (w1)
    for rep in range(reps):
        for k in ks:
            c0 = cpu(); r, wall = one(dict(files='all', machines=k, mode=mode, delta_text={}, machine_ids=ORDER[:k] if ORDER else None)); c1 = cpu()
            cpus = sum((c1[i] - c0[i]) for i in c0 if c0[i] is not None and c1.get(i) is not None) / 1000
            dump('scale-k%d-r%d' % (k, rep), r)
            emit(dict(kind='scale', k=k, rep=rep, mode=mode, wall_ms=round(wall), fleet_cpu_s=round(cpus, 1), cold_ms=cms, **summarize(r), **classes(r, co, ce, cexit)))
elif cmd == 'tiny':
    reps = int(sys.argv[2])
    for rep in range(reps):
        for f in ['packages/common/tests/url.test.tsx', 'excalidraw-app/tests/appRoutes.test.ts', 'packages/excalidraw/wysiwyg/textWysiwyg.test.tsx']:
            r, wall = one(dict(files=[f], machines=1, delta_text={}, keep_results=False))
            emit(dict(kind='tiny', file=f, wall_ms=round(wall), **summarize(r)))
elif cmd == 'mut':
    M = json.load(open(os.path.join(HERE, 'mutants60.json')))
    ids = sorted(M)[:int(sys.argv[2])] if sys.argv[2].isdigit() else open(sys.argv[2]).read().split()
    k = int(sys.argv[3]) if len(sys.argv) > 3 else None; mode = sys.argv[4] if len(sys.argv) > 4 else 'lpt'
    for mid in ids:
        p = os.path.expanduser('~/coldref/' + mid)
        if not os.path.exists(p + '.done'): print('no cold ref', mid); continue
        co, ce, cexit, cms = cold(p)
        r, wall = one(dict(files='all', machines=k, mode=mode, delta_text=M[mid]))
        dump('mut-' + mid, r)
        emit(dict(kind='mut', id=mid, k=k, mode=mode, wall_ms=round(wall), cold_ms=cms, **summarize(r), **classes(r, co, ce, cexit)))
elif cmd == 'conc':
    n = int(sys.argv[2]); k = int(sys.argv[3]) if len(sys.argv) > 3 else None; mode = sys.argv[4] if len(sys.argv) > 4 else 'lpt'
    M = json.load(open(os.path.join(HERE, 'mutants60.json'))); ids = sorted(M)
    capm = os.environ.get('CAP_MODE')
    for u in FLEET:
        if capm is not None: call(u + '/cap', {'cap': 0 if capm == '0' else 'cores'})
        call(u + '/reset_max', {})
    res = [None] * n; t0 = time.time(); c0 = cpu()
    def go(i):
        mid = ids[i % len(ids)]
        r, wall = one(dict(files='all', machines=k, mode=mode, delta_text=M[mid]))
        eq = {}
        p = os.path.expanduser('~/coldref/' + mid)
        if os.path.exists(p + '.done'):
            co, ce, cexit, cms = cold(p); eq = classes(r, co, ce, cexit); eq['cold_ms'] = cms
            dump('conc%d-%s' % (n, mid), r)
        res[i] = dict(i=i, id=mid, wall_ms=round(wall), done_s=round(time.time() - t0, 1), exit=r['exit'], eq=eq, **summarize(r))
    th = [threading.Thread(target=go, args=(i,)) for i in range(n)]
    for t in th: t.start()
    for t in th: t.join()
    c1 = cpu(); cpus = sum((c1[i] - c0[i]) for i in c0 if c0[i] is not None and c1.get(i) is not None) / 1000
    fm = []
    for u in FLEET:
        try: a = call(u + '/', timeout=30); fm.append((a['forks_max'], a['ncpu'], a['cap']))
        except Exception as e: fm.append(repr(e)[:60])
    w = sorted(x['wall_ms'] for x in res)
    emit(dict(kind='conc', n=n, cap_mode=capm, forks_max_per_machine=fm, k=k, mode=mode, makespan_s=round(time.time() - t0, 1), p50_ms=w[len(w) // 2], p90_ms=w[int(len(w) * .9)], max_ms=w[-1],
              fleet_cpu_s=round(cpus, 1), eq_checked=sum(1 for x in res if x['eq']), eq_strict=sum(1 for x in res if x['eq'].get('strict')), eq_mod_env=sum(1 for x in res if x['eq'].get('mod_env')),
              eq_mod_pass=sum(1 for x in res if x['eq'].get('mod_pass_lines')), eq_multiset=sum(1 for x in res if x['eq'].get('line_multiset')),
              eq_verdict=sum(1 for x in res if x['eq'].get('verdict')), sessions=[(x['id'], x['wall_ms'], x['exit'], x['local_rerun'], x['eq']) for x in res]))
