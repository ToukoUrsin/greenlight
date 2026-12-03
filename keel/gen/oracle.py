#!/usr/bin/env python3
"""gen/oracle.py BASEDIR OUT.json: soundness + equality oracle over all 40 mutants (run on the keeld sandbox).
Per mutant: cold FULL run (through keeld, mode cold) -> test files whose results differ from base; keel selection must contain them.
Then keel's answer (one run of the selected files, merged with base results) must equal the cold full-run verdict."""
import json, os, sys, glob, time
from concurrent.futures import ThreadPoolExecutor
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import sessions as S, keelcore, keelrun
base = keelcore.Base(sys.argv[1], keelrun.Py); out = sys.argv[2]
def per_file(st):
    d = {}
    for c, ids in st['stats'].items():
        for n in ids: d.setdefault(n.split('::')[0], set()).add((c, n))
    return d
B = per_file(base.stats)
def one(i):
    m = S.mut(i); S.http('PUT', '/blob/' + m['sha_mut'], S.blob(m['sha_mut']), 'application/octet-stream')
    state = {m['file']: m['sha_mut']}; ch = keelrun.changes_of(state)
    t = time.time(); names, why = base.select(ch); sel_ms = (time.time() - t) * 1000
    cold = keelrun.run_units('orc-%s' % m['id'], keelcore.ALL, state)
    C = per_file(cold); differ = sorted(f for f in set(B) | set(C) if B.get(f) != C.get(f))
    vc = keelcore.verdict(cold)
    if names == keelcore.ALL: vk, kr = vc, dict(ms=cold['ms'], note='ALL = the full run')
    elif not names: vk, kr = keelcore.verdict(base.stats), dict(ms=0)
    else:
        kr = keelrun.run_units('ork-%s' % m['id'], names, state); vk = base.merge(names, kr)
    r = dict(id=m['id'], file=m['file'], line=m['line'], selected=(84 if names == keelcore.ALL else len(names)), all=names == keelcore.ALL, why=why,
             differ=differ, sound=names == keelcore.ALL or set(differ) <= set(names), equal=vk == vc, cold_ms=cold['ms'], keel_ms=kr['ms'], select_ms=sel_ms,
             cold_counts=vc['counts'], keel_counts=vk['counts'])
    print(r['id'], r['selected'], 'differ', len(differ), 'sound', r['sound'], 'equal', r['equal'], why[:1], flush=True)
    return r
with ThreadPoolExecutor(int(os.environ.get('PAR', '6'))) as ex: rs = list(ex.map(one, range(40)))
json.dump(rs, open(out, 'w'), indent=1)
n = len(rs); sel = [r['selected'] for r in rs]
print('mutants %d: sound %d/%d, verdict equal %d/%d, selected mean %.1f median %d, ALL fallbacks %d, mutants with a differing file %d' % (
    n, sum(r['sound'] for r in rs), n, sum(r['equal'] for r in rs), n, sum(sel) / n, sorted(sel)[n // 2], sum(r['all'] for r in rs), sum(1 for r in rs if r['differ'])))
