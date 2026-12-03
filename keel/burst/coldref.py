#!/usr/bin/env python3
"""burst/coldref.py <id> [<id>...]: cold reference runs for mutants: own worktree ~/cw (copy of the base checkout), apply the
mutant delta (mutants60.json), CI=true pnpm test:app --watch=false (the real CLI), save ~/coldref/<id>.{out,err,done}, restore."""
import json, os, sys, subprocess, time
HERE = os.path.dirname(os.path.abspath(__file__))
M = json.load(open(os.path.join(HERE, 'mutants60.json')))
CW = os.path.expanduser('~/cw'); OD = os.path.expanduser('~/coldref'); os.makedirs(OD, exist_ok=True)
if not os.path.isdir(CW): subprocess.run(['cp', '-a', os.path.expanduser('~/excalidraw'), CW], check=True)
for mid in sys.argv[1:]:
    saved = {}
    for p, c in M[mid].items():
        a = os.path.join(CW, p); saved[p] = open(a, 'rb').read() if os.path.exists(a) else None
        if c is None: os.path.exists(a) and os.unlink(a)
        else: os.makedirs(os.path.dirname(a), exist_ok=True); open(a, 'w', errors='surrogateescape').write(c)
    t = time.time()
    with open(os.path.join(OD, mid + '.out'), 'wb') as o, open(os.path.join(OD, mid + '.err'), 'wb') as e:
        x = subprocess.run(['pnpm', 'test:app', '--watch=false'], cwd=CW, stdout=o, stderr=e, env=dict(os.environ, CI='true'))
    ms = round((time.time() - t) * 1000)
    for p, b in saved.items():
        a = os.path.join(CW, p)
        if b is None: os.path.exists(a) and os.unlink(a)
        else: open(a, 'wb').write(b)
    open(os.path.join(OD, mid + '.done'), 'w').write('exit %d ms %d\n' % (x.returncode, ms))
    print(mid, x.returncode, ms, flush=True)
