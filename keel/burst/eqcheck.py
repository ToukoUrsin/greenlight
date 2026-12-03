#!/usr/bin/env python3
"""burst/eqcheck.py: re-check every dumped burst output (results/out/*.out) against its cold reference with bench.classes:
scale-* -> cold base run (COLDBASE), mut-<id> / conc<N>-<id> -> ~/coldref/<id>. Prints counts per class and the failures."""
import os, sys, glob, json, collections
sys.argv = [sys.argv[0], 'none']
HERE = os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0, HERE)
import importlib.util
spec = importlib.util.spec_from_file_location('bench', os.path.join(HERE, 'bench.py'))
src = open(os.path.join(HERE, 'bench.py')).read().split("cmd = sys.argv[1]")[0]
ns = {'__file__': os.path.join(HERE, 'bench.py')}; exec(compile(src, 'bench.py', 'exec'), ns)
cnt = collections.Counter(); bad = []
for p in sorted(glob.glob(os.path.join(HERE, 'results', 'out', os.environ.get('PREFIX', '') + '*.out'))):
    name = os.path.basename(p)[:-4]
    ref = os.path.expanduser(os.environ.get('COLDBASE', '~/coldbase-w1/base2')) if name.startswith('scale') else os.path.expanduser('~/coldref/' + name.split('-')[-1])
    if not os.path.exists(ref + '.done'): continue
    co, ce, cexit, cms = ns['cold'](ref)
    so = open(p, errors='surrogateescape').read(); se = open(p[:-4] + '.err', errors='surrogateescape').read()
    exit_ = 1 if ('FAIL' in so or 'failed' in so.split('Test Files')[-1][:80]) else 0
    c = ns['classes'](dict(stdout=so, stderr=se, exit=exit_), co, ce, cexit)
    cnt['checked'] += 1
    for k in ('strict', 'mod_env', 'mod_pass_lines', 'line_multiset', 'lines_mod_env', 'verdict'): cnt[k] += bool(c[k])
    if not c['lines_mod_env']: bad.append((name, {k: c[k] for k in ('mod_env', 'lines_mod_env', 'verdict')}))
print(json.dumps(dict(counts=cnt, not_mod_env=bad[:40])))
