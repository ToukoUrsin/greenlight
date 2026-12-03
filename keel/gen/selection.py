#!/usr/bin/env python3
"""gen/selection.py MEMO_JSONL MUTANTS_DIR [nogit]: for each mutant, how many of the 84 base unit entries (pytest on one file, built by
'sessions.py keelwarm') have the mutated file in their traced read set = units keel must rerun. Also the read-set size distribution."""
import json, os, sys, glob, collections
ents = [json.loads(l) for l in open(sys.argv[1])]
units = {}
for e in ents:
    want_git = len(sys.argv) > 3 and sys.argv[3] == 'nogit'
    if ('GIT_DIR=' in e['cmd']) != want_git: continue
    if ' -m pytest ' in e['cmd'] and 'tests/' in e['cmd'] and not e['cmd'].rstrip().endswith(' tests'):
        u = e['cmd'].split()[-1]
        if u not in units: units[u] = set(p for k, p, v in e['reads'])
print('units with entries:', len(units))
sizes = sorted(len(r) for r in units.values()); print('reads per unit: min %d median %d max %d' % (sizes[0], sizes[len(sizes) // 2], sizes[-1]))
ws = '/home/user/pydantic/'
src_reads = collections.Counter()
for r in units.values():
    for p in r:
        if p.startswith(ws + 'pydantic/') and p.endswith('.py'): src_reads[p[len(ws):]] += 1
out = []
for f in sorted(glob.glob(os.path.join(sys.argv[2], 'm*.json'))):
    m = json.load(open(f)); n = src_reads.get(m['file'], 0); out.append(n)
    print(m['id'], m['file'], n)
print('mutants: %d, units to rerun per mutant: mean %.1f, median %d, 0 units: %d, all 84: %d' % (len(out), sum(out) / len(out), sorted(out)[len(out) // 2], out.count(0), sum(1 for x in out if x >= len(units))))
nsrc = len(glob.glob('/var/keel/base/pydantic/**/*.py', recursive=True))
print('pydantic source files read by every unit: %d; by no unit: %d of %d' % (sum(1 for c in src_reads.values() if c == len(units)), nsrc - len(src_reads), nsrc))
