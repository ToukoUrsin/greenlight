#!/usr/bin/env python3
"""gen/sessions3.py BASEDIR OUT.json [S0-S1]: the same 10 sessions as sessions.py, keel arm v3: TEST = keelcore selection (coverage
per test file + data reads) -> ONE pytest run of the selected files (or the full suite on a fallback) through keeld, merged with base
results; result memo + in-flight dedupe across sessions. TYPECHECK/LINT as before (keeld read-set memo). Baseline = cold-*.json of run1."""
import json, os, sys, time, threading
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import sessions as S, keelcore, keelrun
base = keelcore.Base(sys.argv[1], keelrun.Py); out = sys.argv[2]; MEMO = keelcore.Memo()
rng = sys.argv[3] if len(sys.argv) > 3 else '0-9'; sids = list(range(int(rng.split('-')[0]), int(rng.split('-')[-1]) + 1))
def cpu():
    f = [int(x) for x in open('/proc/stat').readline().split()[1:]]; return (sum(f) - f[3] - f[4]) / os.sysconf('SC_CLK_TCK')
def session(i, tag):
    state, calls = {}, []
    for name, delta in S.steps(i):
        for f, h in delta.items(): S.http('PUT', '/blob/' + h, S.blob(h), 'application/octet-stream')
        state.update(delta)
        t = time.time(); ch = keelrun.changes_of(state); names, why = base.select(ch)
        if names == keelcore.ALL or names:
            k = MEMO.key(names, ch)
            run, how = MEMO.get_or_run(k, lambda: keelrun.run_units('%s-s%d' % (tag, i), names, state))
            v = keelcore.verdict(run) if names == keelcore.ALL else base.merge(names, run)
        else: v, how = keelcore.verdict(base.stats), 'base'
        n = 84 if names == keelcore.ALL else len(names)
        calls.append(dict(step=name, tool='test', ms=round((time.time() - t) * 1000), verdict=v, hows={how: 1}, rerun=['x'] * (n if how == 'run' or how == 'dedupe' else 0),
                          selected=n, why=why))
        print(tag, i, name, 'test', calls[-1]['ms'], how, n, why[:1], v['counts'], flush=True)
        for tool in ('typecheck', 'lint'):
            r = S.kexec('%s-s%d' % (tag, i), S.CMDS[tool], dict(state))
            calls.append(dict(step=name, tool=tool, ms=round(r['client_ms']), how=r['how'],
                              verdict=dict(exit=r['exit'], out_sha=__import__('hashlib').sha256((r['stdout'] + r['stderr']).encode()).hexdigest()[:16])))
    return calls
tag = 'v3%d' % int(time.time()); c0 = cpu(); t0 = time.time(); res = {}
def go(i):
    ts = time.time(); res[i] = dict(session=i, calls=session(i, tag)); res[i]['wall_s'] = time.time() - ts
th = [threading.Thread(target=go, args=(i,)) for i in sids]
[x.start() for x in th]; [x.join() for x in th]
json.dump(dict(tag=tag, wall_s=time.time() - t0, machine_cpu_s=cpu() - c0, sessions=[res[i] for i in sids]), open(out, 'w'), indent=1)
