#!/usr/bin/env python3
"""shim/flow.py <url> [mode]: the stage ticket as tool calls. One session starts with m013 + m014 + m041 applied (3 bugs), then each bug
is fixed in turn (its file goes back to base content, as an agent's edit would) and after every edit the agent's 3 checks run, typed the way
the live agent saw Haiku type them. Prints seconds per call and the tool-wait total. mode: auto (default) | cold."""
import json, sys, time, urllib.request, os
KD = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
url = sys.argv[1].rstrip('/'); mode = sys.argv[2] if len(sys.argv) > 2 else 'auto'; tok = open(KD + '/.keel-token').read().strip()
def req(method, path, body=None, raw=None, t=900):
    data = raw if raw is not None else (json.dumps(body).encode() if body is not None else None)
    r = urllib.request.Request(url + path, data=data, method=method, headers={'Authorization': 'Bearer ' + tok, 'Content-Type': 'application/json'})
    return urllib.request.urlopen(r, timeout=t).read()
MUT = (os.environ.get('FLOW_MUT') or 'm013,m014,m041').split(','); dl = {}      # FLOW_MUT=m002,m005,m030: states the handlers have not seen
for m in MUT: dl.update(json.load(open(KD + '/workload/mutants/%s/delta.json' % m)))
for p, h in dl.items(): req('PUT', '/blob/' + h, raw=open(KD + '/workload/blobs/' + h, 'rb').read())
CHECKS = ['pnpm test:typecheck 2>&1 | tail -20; echo "TC_EXIT=${PIPESTATUS[0]}"',
          'pnpm test:code 2>&1 | tail -20; echo "LINT_EXIT=${PIPESTATUS[0]}"',
          'pnpm test:app --watch=false 2>&1 | tail -60; echo "TESTS_EXIT=${PIPESTATUS[0]}"']
FINAL = '(pnpm test:typecheck > /tmp/a.log 2>&1; echo "tc $?"); (pnpm test:code > /tmp/b.log 2>&1; echo "lint $?"); (pnpm test:app --watch=false > /tmp/c.log 2>&1; echo "test $?"); grep -E "Test Files|Tests " /tmp/c.log'
sess = 'shimflow-%s-%d' % (mode, time.time()); total = 0.0; rows = []
def ex(step, cmd):
    global total
    t = time.time(); o = json.loads(req('POST', '/exec', dict(session=sess, cmd=cmd, cwd='.', delta=dl, timeout_s=800, mode=mode))); s = time.time() - t; total += s
    d = o.get('detail') or {}
    last = [l for l in (o.get('stdout') or '').strip().split('\n') if l.strip()][-3:]
    print('%-14s %6.1fs how=%-9s %s | %s' % (step, s, o.get('how'), ','.join('%s:%s' % (h.get('tool'), h.get('how')) for h in d.get('shim') or []), ' / '.join(x.strip()[:60] for x in last)), flush=True)
    rows.append(dict(step=step, cmd=cmd, s=round(s, 2), how=o.get('how'), exit=o.get('exit'), shim=d.get('shim'), tail=last))
for c in CHECKS: ex('3 bugs', c)
for m in MUT:
    for p in json.load(open(KD + '/workload/mutants/%s/delta.json' % m)): dl.pop(p)      # the fix: file back at base content
    ex('fix ' + m, 'git status --short; git diff --stat | tail -1')
    for c in CHECKS: ex('fix ' + m, c)
ex('final', FINAL)
print('tool-wait total %.1f s over %d calls (mode %s)' % (total, len(rows), mode))
json.dump(dict(mode=mode, url=url, total_s=round(total, 1), rows=rows), open(KD + '/shim/results/flow-%s%s.json' % (mode, '-' + '-'.join(MUT) if os.environ.get('FLOW_MUT') else ''), 'w'), indent=1)
