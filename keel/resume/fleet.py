#!/usr/bin/env python3
"""The fleet case: one recording of the base commit, N agents, each with a different small edit, all answered at once.

  fleet.py ID [--n 8] [--min-frac 0.6] [--rule vitest-env] [--filter REGEX]

Picks N files whose reusable fraction is >= min-frac (spread over that range), gives each "agent" one edit (the same edit
verify.py makes: a failing test appended to a test file), and resumes all N concurrently from the shared checkpoints.
Prints per agent: checkpoint, wall s, flatten s (0 when another agent already built that checkpoint's flat file), tail s,
and whether the output shows exactly the injected failure (N-1 files pass, the edited file fails). Equality with a cold
run is what verify.py checks pair by pair; this script measures the concurrent cost and compares with N x cold_s."""
import os, sys, json, re, time, argparse
from concurrent.futures import ThreadPoolExecutor
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import keelres as K
import verify as V


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('id'); ap.add_argument('--n', type=int, default=8); ap.add_argument('--min-frac', type=float, default=0.6)
    ap.add_argument('--rule'); ap.add_argument('--filter', default=r'\.test\.tsx?$'); ap.add_argument('--min-fraction', type=float, default=0.2)
    a = ap.parse_args()
    man, rows = K.plan(a.id, False, a.filter, a.rule)
    rows = [r for r in rows if r[0] >= a.min_frac and os.path.isfile(K.RES + '/sq' + r[2])]
    n = min(a.n, len(rows))
    pick = [rows[round(i * (len(rows) - 1) / max(1, n - 1))][2] for i in range(n)]
    pick = list(dict.fromkeys(pick))

    def one(ip):
        i, path = ip
        spec = ['%s=%s' % (path, V.make_edit(path, 'harmless'))]
        t0 = time.time()
        r, so, se = K.do_rerun(a.id, spec, False, cid='%s-fleet%d-%d' % (a.id, i, os.getpid()), min_fraction=a.min_fraction, rule=a.rule)
        s = V.ANSI.sub('', so.decode('utf8', 'replace'))
        m = re.search(r'Test Files\s+(\d+) failed \| (\d+) passed', s)
        rel = path.split('/excalidraw/', 1)[-1]
        only = bool(m) and m.group(1) == '1' and bool(re.search(r'^ ❯ ' + re.escape(rel) + r' ', s, re.M))
        d = r['detail']
        return {'agent': i, 'file': rel, 'how': r['how'], 'checkpoint': d.get('checkpoint'), 'reusable_fraction': d.get('reusable_fraction'),
                'wall_s': round(time.time() - t0, 2), 'flatten_s': round(d.get('materialize_ms', 0) / 1000, 2), 'tail_s': round(d.get('tail_ms', 0) / 1000, 2),
                'exit': r['exit'], 'only_injected_failure': only, 'summary': m.group(0) if m else None}
    t0 = time.time()
    with ThreadPoolExecutor(len(pick)) as ex:
        out = list(ex.map(one, enumerate(pick)))
    wall = time.time() - t0
    ws = sorted(o['wall_s'] for o in out)
    cold = man.get('cold_s')
    print(json.dumps({'id': a.id, 'agents': len(out), 'wall_all_s': round(wall, 2), 'agent_wall_s_median': ws[len(ws) // 2], 'agent_wall_s_max': ws[-1],
                      'sum_agent_wall_s': round(sum(ws), 1), 'cold_s_each': cold, 'n_x_cold_s': round(cold * len(out), 1) if cold else None,
                      'record_once_s': man['wall_s'], 'ok': sum(1 for o in out if o['only_injected_failure']),
                      'break_even_agents': round(man['wall_s'] / (cold - ws[len(ws) // 2]), 2) if cold and cold > ws[len(ws) // 2] else None}))
    for o in out:
        print(json.dumps(o))


if __name__ == '__main__':
    main()
