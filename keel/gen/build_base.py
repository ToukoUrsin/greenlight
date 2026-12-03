#!/usr/bin/env python3
"""gen/build_base.py OUTDIR: build the base artifacts keelcore.Base needs, on the sandbox, in the clean repo (~/pydantic).
1 full run with the plugin: base stats + coverage per test file (pytest_keel.py); check stats-verdict == the -q summary verdict.
2 every unit alone under strace -e openat: files it opens as data (generic tracer part) + its result alone -> coupled units."""
import json, os, re, subprocess, sys, time
from concurrent.futures import ThreadPoolExecutor
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import keelcore, sessions as S
REPO, GEN = S.REPO, os.path.dirname(os.path.abspath(__file__)); out = sys.argv[1]; os.makedirs(out, exist_ok=True)
ENV = dict(os.environ, TMPDIR='/tmp/keel-gen', PYTHONDONTWRITEBYTECODE='1', PYTHONPATH=GEN); os.makedirs('/tmp/keel-gen', exist_ok=True)
PYT = ['.venv/bin/python', '-m', 'pytest', '-q', '-p', 'no:cacheprovider', '-p', 'no:pretty', '-p', 'pytest_keel', '-rfE']
units = S.unit_list(); json.dump(units, open(os.path.join(out, 'units.json'), 'w'))
t = time.time()
cov = os.path.join(out, 'cov.data')
p = subprocess.run(PYT + ['tests'], cwd=REPO, env=dict(ENV, KEEL_COV=cov, KEEL_STATS=os.path.join(out, 'base_stats.json')), capture_output=True, text=True)
full_ms = (time.time() - t) * 1000
base = json.load(open(os.path.join(out, 'base_stats.json')))
v_stats, v_text = keelcore.verdict(base), S.verdict(p.stdout + p.stderr, p.returncode)
print('full run with coverage contexts: %.1f s; stats verdict == summary verdict: %s' % (full_ms / 1000, v_stats == v_text), v_stats['counts'], v_text['counts'])
import coverage
d = coverage.CoverageData(basename=cov); d.read()
idx = {u: i for i, u in enumerate(units)}; covmap, glob = {}, {}
for f in d.measured_files():
    rel = os.path.relpath(f, REPO)
    if rel.startswith('..') or '.venv' in rel: continue
    for ln, ctxs in (d.contexts_by_lineno(f) or {}).items():
        for c in ctxs:
            if c == '': glob.setdefault(rel, []).append(ln)
            elif c in idx: covmap.setdefault(rel, {}).setdefault(str(ln), []).append(idx[c])
json.dump(covmap, open(os.path.join(out, 'covmap.json'), 'w')); json.dump(glob, open(os.path.join(out, 'global.json'), 'w'))
print('covmap: %d files, %d (file,line) with a unit; global lines: %d in %d files' % (len(covmap), sum(len(v) for v in covmap.values()), sum(len(v) for v in glob.values()), len(glob)))
OPEN = re.compile(r'openat\(AT_FDCWD, "([^"]+)", ([A-Z_|]+)[^)]*\) = \d+')
def alone(u):
    tr, st = '/tmp/keel-gen/tr-%d' % idx[u], '/tmp/keel-gen/st-%d.json' % idx[u]
    subprocess.run(['strace', '-f', '-qq', '-e', 'trace=openat', '-o', tr] + PYT + [u], cwd=REPO, env=dict(ENV, KEEL_STATS=st), capture_output=True)
    files = set()
    for line in open(tr):
        m = OPEN.search(line)
        if not m or 'O_DIRECTORY' in m.group(2): continue
        pth = os.path.normpath(os.path.join(REPO, m.group(1)))
        rel = os.path.relpath(pth, REPO)
        if rel.startswith('..') or rel.startswith('.venv') or '__pycache__' in rel or rel.startswith('.git/'): continue
        files.add(rel)
    os.remove(tr)
    return u, sorted(files), json.load(open(st))
t = time.time()
with ThreadPoolExecutor(8) as ex: res = list(ex.map(alone, units))
reads, coupled = {}, []
for u, files, st in res:
    for f in files: reads.setdefault(f, []).append(idx[u])
    mine = lambda s: sorted((c, n) for c, ids in s['stats'].items() for n in ids if n.split('::')[0] == u)
    if mine(st) != mine(base): coupled.append(u)
json.dump(reads, open(os.path.join(out, 'data_reads.json'), 'w')); json.dump(coupled, open(os.path.join(out, 'coupled.json'), 'w'))
print('units alone under strace: %.1f s; coupled (differ alone vs in the full run): %s' % (time.time() - t, coupled))
print('data reads: %d files opened by >=1 unit; top: %s' % (len(reads), sorted(((len(v), f) for f, v in reads.items()), reverse=True)[:8]))
json.dump(dict(full_cov_ms=full_ms, stats_eq_summary=v_stats == v_text, coupled=coupled), open(os.path.join(out, 'build.json'), 'w'))
