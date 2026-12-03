#!/usr/bin/env python3
"""Per-case PER-TEST verdict check (warm vs cold full run) from vverify records + dumped warm outputs.
tests_eq = same exit, same per-file status lines (pass/fail counts), same SET of failed-test headers (FAIL file > test),
same failed/skipped test lines (×/↓) and same totals (Test Files / Tests / Snapshots). Ignores how Vitest groups identical
error stacks into one block (timing-dependent, seen cold-vs-warm on m023). Usage: python3 summarize.py <jsonl...> -> JSON lines"""
import json, sys, os, re
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__))); import frame
COLD = os.environ.get('COLD', '/home/user/warm-coldall'); DUMPS = os.environ.get('DUMPS', '/home/user/warm/vdump').split(',')
rd = lambda p: open(p, errors='surrogateescape').read().replace('/home/user/vcold', '/home/user/excalidraw')
def tv(out, err, exit):
    s = frame.normalize('vt', out) + '\n' + frame.normalize('vt', err)
    files, fails, marks, tot = set(), set(), set(), set()
    for l in s.split('\n'):
        l = re.sub(r' <D>$', '', l)   # 'slow test' duration annotations (timing; cold differs from itself)
        st = l.strip()
        if frame.VT_FILE.match(l): files.add(st)
        elif st.startswith('FAIL '): fails.add(st)
        elif re.match(r'^\s+(×|↓) ', l): marks.add(st)
        elif st.startswith(('Test Files', 'Tests ', 'Snapshots')): tot.add(st)
    return dict(exit=exit, files=files, fails=fails, marks=marks, tot=tot)
for jl in sys.argv[1:]:
    for line in open(jl):
        r = json.loads(line); cid = r['id']
        dump = next((d for d in DUMPS if os.path.exists(os.path.join(d, cid + '.out'))), None)
        res = dict(id=cid, kind=r.get('kind'), match=r.get('match'), mod=r.get('match_mod_pass_lines'), lines=r.get('match_line_multiset'),
                   verdict_eq=r.get('verdict_eq'), warm_ms=r.get('warm_ms'), cold_ms=r.get('cold_ms'), exit_warm=r.get('exit_warm'), exit_cold=r.get('exit_cold'),
                   ran=(r.get('detail') or {}).get('ran'), full=(r.get('detail') or {}).get('full'), cov_only=(r.get('detail') or {}).get('coverage_only'),
                   rules=sorted({x[1] for x in (r.get('detail') or {}).get('rules', [])}), error=r.get('error'),
                   select_ms=(r.get('detail') or {}).get('select_ms'), worker_ms=(r.get('detail') or {}).get('worker_ms'),
                   rerun_ms=((r.get('detail') or {}).get('wdetail') or {}).get('rerun_ms'))
        if dump:
            cm = json.load(open(os.path.join(COLD, cid + '.json')))
            a = tv(rd(os.path.join(dump, cid + '.out')), rd(os.path.join(dump, cid + '.err')), r.get('exit_warm'))
            b = tv(rd(os.path.join(COLD, cid + '.out')), rd(os.path.join(COLD, cid + '.err')), cm['exit'])
            res['tests_eq'] = a == b
            # recompute the output-level metrics with the current normaliser (vverify.py may have run with an older frame.py)
            wo, we, co, ce = (frame.normalize('vt', rd(p)) for p in (os.path.join(dump, cid + '.out'), os.path.join(dump, cid + '.err'), os.path.join(COLD, cid + '.out'), os.path.join(COLD, cid + '.err')))
            noslow = lambda s: '\n'.join(l for l in s.split('\n') if not re.match(r'^\s{3,}✓ ', l))
            ms_ = lambda s: sorted(l for l in noslow(s).split('\n') if l.strip())
            ex = r.get('exit_warm') == cm['exit']
            res['match'] = wo == co and we == ce and ex
            res['mod'] = noslow(wo) == noslow(co) and noslow(we) == noslow(ce) and ex
            res['lines'] = ms_(wo) == ms_(co) and ms_(we) == ms_(ce) and ex
            if a != b: res['tests_diff'] = {k: [sorted(a[k] - b[k])[:5], sorted(b[k] - a[k])[:5]] for k in a if a[k] != b[k] and k != 'exit'} | ({'exit': [a['exit'], b['exit']]} if a['exit'] != b['exit'] else {})
        print(json.dumps(res, default=list))
