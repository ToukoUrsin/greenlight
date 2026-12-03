#!/usr/bin/env python3
"""whydiff.py <dump prefix> <coldref id>: show the first lines where a burst dump differs from its cold reference (normalized, mod_env)."""
import sys, os, re, difflib
sys.argv, args = [sys.argv[0], 'none'], sys.argv[1:]
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
src = open(os.path.join(HERE, 'bench.py')).read().split("cmd = sys.argv[1]")[0]
g = {'__file__': os.path.join(HERE, 'bench.py'), '__name__': 'bench'}; exec(compile(src, 'bench.py', 'exec'), g)
pre, mid = args
r = {'stdout': open(pre + '.out', errors='surrogateescape').read(), 'stderr': open(pre + '.err', errors='surrogateescape').read()}
co, ce, cexit, _ = g['cold'](os.path.expanduser('~/coldref/' + mid))
so, se = g['frame'].pnpm_frame('vt', r['stdout'], cexit)
fix = lambda s: s.replace('/home/user/vt2', g['CANON']).replace('/home/user/vt1', g['CANON'])
N = lambda s: g['frame'].normalize('vt', s)
if os.environ.get('MS'):   # order-free, env-free, slow-pass-free residue (the lines_mod_env class)
    import collections
    ns = lambda s: [l for l in s.split('\n') if l.strip() and not re.match(r'^\s{3,}✓ ', l)]
    l = N(co).split('\n'); i = next((k for k, t in enumerate(l) if ' RUN ' in t or t.startswith('RUN ')), 0); A = '\n'.join(l[i:])
    l = N(fix(so)).split('\n'); i = next((k for k, t in enumerate(l) if ' RUN ' in t or t.startswith('RUN ')), 0); Bo = '\n'.join(l[i:])
    env = lambda s: '\n'.join(t for t in s.split('\n') if not t.startswith(('DEPRECATION WARNING [legacy-js-api]', 'More info: https://sass-lang.com', '! Corepack')))
    for name, a, b in (('stdout', A, Bo), ('stderr', env(N(ce)), env(N(fix(se + r['stderr']))))):
        ca, cb = collections.Counter(ns(a)), collections.Counter(ns(b))
        print('==', name, 'cold-only', sum((ca - cb).values()), 'burst-only', sum((cb - ca).values()))
        for x in list((ca - cb).elements())[:8]: print('-', x[:220])
        for x in list((cb - ca).elements())[:8]: print('+', x[:220])
    sys.exit(0)
for name, a, b in (('stdout', N(co), N(fix(so))), ('stderr', N(ce), N(fix(se + r['stderr'])))):
    d = [l for l in difflib.unified_diff(a.splitlines(), b.splitlines(), lineterm='', n=0) if not l.startswith(('@@', '---', '+++'))]
    print('==', name, len(d), 'diff lines'); print('\n'.join(x[:200] for x in d[:int(os.environ.get('NL', '24'))]))
