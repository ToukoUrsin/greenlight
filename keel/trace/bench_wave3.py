#!/usr/bin/env python3
"""bench_wave3.py PART URL [label]: client-side measurements against one keeld (token ../.keel-token). Server-side ms unless said.
  tmp     prettier / eslint / vitest (the three 'uncacheable: tmp-io' commands): traced miss in session A, then a FRESH session B
          with an unrelated one-file edit must hit and be byte-equal to a cold run in a third fresh session with the same edit;
          session D edits a file the command read: must miss.
  entry   time from the first request until another session can hit the result (async: after the background traced re-run)
  check   per-hit read-set check: old loop vs indexed check, same entries, fresh sessions with a one-file edit ("check":"both" first)
Writes trace/results/w3-PART-LABEL.json"""
import sys, os, json, time, statistics
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, '..', 'memo'))
from keelclient import Keel
part, url = sys.argv[1], sys.argv[2]; label = sys.argv[3] if len(sys.argv) > 3 else 'x'
k = Keel(url); R = hex(int(time.time()))[2:]
def ex(s, c, mode='auto', delta=None, **kw):
    body = dict(session='%s-%s' % (R, s), cmd=c, cwd='.', delta=delta or {}, timeout_s=900, mode=mode); body.update(kw)
    return k.req('POST', '/exec', body)
def same(a, b): return a['exit'] == b['exit'] and a['stdout'] == b['stdout'] and a['stderr'] == b['stderr']
def blob(t): return k.put_blob(t.encode())
UNREAD = 'docs/keel-unread-%s.txt' % R
THREE = [('prettier', 'pnpm test:other', 'packages/excalidraw/locales/en.json'),
         ('vitest one file', 'pnpm vitest run packages/math/tests/point.test.ts', 'packages/math/src/point.ts'),
         ('eslint', 'pnpm test:code', 'packages/excalidraw/components/Card.tsx')]
out = dict(part=part, url=url, label=label, when=time.strftime('%Y-%m-%dT%H:%M:%SZ', time.gmtime()), rows=[])
s0 = k.stats()
if part == 'tmp':
    tracer = sys.argv[4] if len(sys.argv) > 4 else 'keel'
    for name, c, readfile in THREE:
        a = ex('A' + name[:3], c, tracer)
        dB = {UNREAD: blob('unrelated edit %s\n' % R)}
        b = ex('B' + name[:3], c, 'memo-only', dB, check='both')
        cc = ex('C' + name[:3], c, 'cold', dB)
        src = k.req('POST', '/exec', dict(session='%s-src' % R, cmd='cat ' + readfile, cwd='.', delta={}, mode='cold'))['stdout']
        dD = {readfile: blob(src + '\n')}
        d = ex('D' + name[:3], c, 'memo-only', dD, check='both')
        row = dict(cmd=c, tracer=tracer, A_ms=round(a['ms']), A_how=a['how'], stored=bool(a['detail'].get('memo_stored')), uncacheable=a['detail'].get('uncacheable'),
                   reads=a['detail'].get('reads'), writes=a['detail'].get('writes'), build_ms=a['detail'].get('build_ms'),
                   B_how=b['how'], B_ms=round(b['ms'], 1), B_check_ms=b['detail'].get('check_ms'), B_miss_on=(b['detail'].get('miss_on') or [None])[:2],
                   cold_ms=round(cc['ms']), B_equal_cold_bytes=same(b, cc) if b['how'] == 'memo' else None,
                   B_equal_after_normalize=b['detail'].get('equal_after_normalize'), A_equal_cold_bytes=same(a, cc), exit=cc['exit'],
                   D_edit=readfile, D_how=d['how'], D_miss_on=(d['detail'].get('miss_on') or [None])[:1])
        if b['how'] == 'memo' and not same(b, cc):
            import difflib
            row['diff'] = [l for l in difflib.unified_diff(cc['stdout'].split('\n'), b['stdout'].split('\n'), lineterm='', n=0)][:12]
        out['rows'].append(row); print(json.dumps(row), flush=True)
elif part == 'entry':
    CMDS = ['git status', 'grep -rn "useCallback" packages/excalidraw/components', 'ls -R packages/excalidraw', 'node -e 1', 'cat packages/excalidraw/package.json',
            'pnpm test:other', 'pnpm vitest run packages/math/tests/point.test.ts']
    for i, c in enumerate(CMDS):
        c2 = c + ' # %s' % R          # a fresh memo key: nothing stored for it yet
        t0 = time.time(); a = ex('E%d' % i, c2); t1 = time.time(); hit = None
        while time.time() - t0 < 240:
            p = ex('P%d' % i, c2, 'memo-only')
            if p['how'] == 'memo': hit = time.time(); break
            time.sleep(0.05)
        row = dict(cmd=c, first_how=a['how'], first_ms=round(a['ms']), client_first_ms=round((t1 - t0) * 1000), uncacheable=a['detail'].get('uncacheable'),
                   entry_after_ms=round((hit - t0) * 1000) if hit else None, entry_lag_ms=round((hit - t1) * 1000) if hit else None, trace=a['detail'].get('trace') or a['detail'].get('tracer'))
        out['rows'].append(row); print(json.dumps(row), flush=True)
elif part == 'check':
    CMDS = [('git status', 'git status'), ('prettier', 'pnpm test:other'), ('vitest one file', 'pnpm vitest run packages/math/tests/point.test.ts'),
            ('tsc', 'pnpm test:typecheck'), ('eslint', 'pnpm test:code')]
    for name, c in CMDS:
        a = ex('K' + name[:3], c, 'keel')
        if not a['detail'].get('memo_stored'):
            out['rows'].append(dict(cmd=c, uncacheable=a['detail'].get('uncacheable'))); print(json.dumps(out['rows'][-1]), flush=True); continue
        res = {}
        for ck in ('both', 'old', 'new'):
            xs = []
            for j in range(12):
                d = {UNREAD: blob('edit %s %d\n' % (R, j)), 'docs/keel-b-%d.txt' % j: blob('x%d\n' % j)}
                h = ex('H%s%s%d' % (name[:3], ck, j), c, 'memo-only', d, check=ck)
                assert h['how'] == 'memo', h
                xs.append(h['detail']['check_ms'])
            res[ck] = xs
        row = dict(cmd=c, reads=a['detail'].get('reads'), old_check_ms_median=statistics.median(res['old']), new_check_ms_median=statistics.median(res['new']),
                   old_all=res['old'], new_all=res['new'], both_agree=12)
        out['rows'].append(row); print(json.dumps(row), flush=True)
s1 = k.stats()
out['stats_delta'] = {x: (s1.get(x, 0) or 0) - (s0.get(x, 0) or 0) for x in ('shadow_traces', 'shadow_cpu_s', 'shadow_ms', 'cpu_s', 'memo_entries', 'calls', 'parse_ms')}
out['by_how'] = s1.get('by_how'); out['uncacheable'] = s1.get('uncacheable')
p = os.path.join(HERE, 'results', 'w3-%s-%s.json' % (part, label)); json.dump(out, open(p, 'w'), indent=1); print('wrote', p, json.dumps(out['stats_delta']))
