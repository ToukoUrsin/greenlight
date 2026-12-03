#!/usr/bin/env python3
"""gen/couple.py BASEDIR: for each coupled unit (differs alone vs in the full run), find ONE partner unit such that running
'pytest PARTNER UNIT' reproduces UNIT's full-run results (generic: no language knowledge, just runs). Writes groups.json
{unit: partner}; units with no single partner stay ALL-fallback. Cost: one short run per candidate, once per base."""
import json, os, subprocess, sys
from concurrent.futures import ThreadPoolExecutor
GEN = os.path.dirname(os.path.abspath(__file__)); d = sys.argv[1]; REPO = '/home/user/pydantic'
units = json.load(open(os.path.join(d, 'units.json'))); coupled = json.load(open(os.path.join(d, 'coupled.json')))
base = json.load(open(os.path.join(d, 'base_stats.json')))
ENV = dict(os.environ, TMPDIR='/tmp/keel-gen', PYTHONDONTWRITEBYTECODE='1', PYTHONPATH=GEN)
PYT = ['.venv/bin/python', '-m', 'pytest', '-q', '-p', 'no:cacheprovider', '-p', 'no:pretty', '-p', 'pytest_keel', '-rfE']
mine = lambda s, u: sorted((c, n) for c, ids in s['stats'].items() for n in ids if n.split('::')[0] == u)
groups = {}
for u in coupled:
    want = mine(base, u)
    def ok(f):
        st = '/tmp/keel-gen/cp-%d-%d.json' % (units.index(u), units.index(f))
        subprocess.run(PYT + [f, u], cwd=REPO, env=dict(ENV, KEEL_STATS=st), capture_output=True)
        try: return f if mine(json.load(open(st)), u) == want else None
        except Exception: return None
    with ThreadPoolExecutor(8) as ex: hits = [f for f in ex.map(ok, [f for f in units if f != u]) if f]
    print(u, 'partners that make it pass:', hits[:10], len(hits))
    if hits: groups[u] = hits[0]
json.dump(groups, open(os.path.join(d, 'groups.json'), 'w')); print('groups', groups)
