#!/usr/bin/env python3
"""Verify testd against cold full runs: for each case (mkcases.py json) with a cold reference (coldrun.py output),
POST it to testd as 'pnpm test:app --watch=false' with the delta inline, compare exit + normalize(stdout) + normalize(stderr)
and the per-test verdict lines with the cold run. Appends one JSON line per case to <out.jsonl>.
Usage: python3 vverify.py <cases_dir> <cold_dir> <out.jsonl> [--memo] [ids...]   env TESTD=http://127.0.0.1:7090 COLD_ROOT=/home/user/vcold"""
import json, os, sys, time, urllib.request, difflib, glob, re
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import frame
cases, cold, outp = sys.argv[1:4]
memo = '--memo' in sys.argv; ids = [a for a in sys.argv[4:] if not a.startswith('--')]
TESTD = os.environ.get('TESTD', 'http://127.0.0.1:7090'); TOKEN = open(os.path.join(os.path.dirname(os.path.abspath(__file__)), '.keel-token')).read().strip()
CR, CANON = os.environ.get('COLD_ROOT', '/home/user/vcold'), '/home/user/excalidraw'
done = set()
if os.path.exists(outp):
    for l in open(outp):
        try: done.add(json.loads(l)['id'])
        except Exception: pass
ids = ids or sorted(os.path.basename(p)[:-5] for p in glob.glob(os.path.join(cold, '*.json')))
for cid in ids:
    if cid in done or not os.path.exists(os.path.join(cold, cid + '.json')): continue
    c = json.load(open(os.path.join(cases, cid + '.json'))); cm = json.load(open(os.path.join(cold, cid + '.json')))
    co = open(os.path.join(cold, cid + '.out'), errors='surrogateescape').read().replace(CR, CANON)
    ce = open(os.path.join(cold, cid + '.err'), errors='surrogateescape').read().replace(CR, CANON)
    body = json.dumps(dict(tool='test', cmd=c['meta'].get('cmd', 'pnpm test:app --watch=false'), cwd='.', delta_text=c['delta'], no_memo=not memo, color=True)).encode()
    t = time.time()
    try:
        r = json.loads(urllib.request.urlopen(urllib.request.Request(TESTD + '/run', data=body, headers={'Authorization': 'Bearer ' + TOKEN, 'content-type': 'application/json'}), timeout=1800).read())
    except urllib.error.HTTPError as e:
        r = dict(exit=None, stdout='', stderr='', error=e.read().decode()[:500])
    wall = (time.time() - t) * 1000
    if os.environ.get('VV_DUMP'):
        os.makedirs(os.environ['VV_DUMP'], exist_ok=True)
        open(os.path.join(os.environ['VV_DUMP'], cid + '.out'), 'w', errors='surrogateescape').write(r.get('stdout') or '')
        open(os.path.join(os.environ['VV_DUMP'], cid + '.err'), 'w', errors='surrogateescape').write(r.get('stderr') or '')
    a, b = frame.normalize('vt', r['stdout']), frame.normalize('vt', co)
    x, y = frame.normalize('vt', r['stderr']), frame.normalize('vt', ce)
    noslow = lambda s: '\n'.join(l for l in s.split('\n') if not re.match(r'^\s{3,}✓ ', l))
    rec_mod = noslow(a) == noslow(b) and noslow(x) == noslow(y) and r['exit'] == cm['exit']
    ms_ = lambda s: sorted(l for l in noslow(s).split('\n') if l.strip())
    rec_lines = ms_(a) == ms_(b) and ms_(x) == ms_(y) and r['exit'] == cm['exit']
    rec = dict(id=cid, match_mod_pass_lines=rec_mod, match_line_multiset=rec_lines, kind=c['meta']['kind'], match=(a == b and x == y and r['exit'] == cm['exit']), stdout_eq=a == b, stderr_eq=x == y,
               exit_warm=r['exit'], exit_cold=cm['exit'], verdict_eq=frame.verdict('vt', a + '\n' + x) == frame.verdict('vt', b + '\n' + y),
               warm_ms=round(wall), cold_ms=cm['ms'], detail=r.get('detail'), error=r.get('error'))
    if not rec['match']:
        rec['diff'] = '\n'.join(list(difflib.unified_diff((b + '\n--stderr--\n' + y).splitlines(), (a + '\n--stderr--\n' + x).splitlines(), 'cold', 'warm', lineterm='', n=1))[:60])
    open(outp, 'a').write(json.dumps(rec) + '\n')
    d = r.get('detail') or {}
    print(cid, 'MATCH' if rec['match'] else ('match-mod-pass-lines' if rec_mod else ('match-line-multiset' if rec_lines else ('verdict-eq' if rec['verdict_eq'] else 'MISMATCH'))), r['exit'], cm['exit'], rec['warm_ms'], cm['ms'], 'ran', d.get('ran'), 'memo', d.get('memo'), 'full', d.get('full'), [x[1] for x in d.get('rules', [])][:4], flush=True)
