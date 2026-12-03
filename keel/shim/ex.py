#!/usr/bin/env python3
"""shim/ex.py <url> <state: base|mNNN> <cmd>... : run shell lines through the Exec API in one fresh session; prints time, exit, how,
which drop-ins were called and the tail of the output. env MODE=cold -> the real tools."""
import json, sys, time, urllib.request, os
KD = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
url = sys.argv[1].rstrip('/'); tok = open(KD + '/.keel-token').read().strip(); st = sys.argv[2]
def req(method, path, body=None, raw=None, t=900):
    data = raw if raw is not None else (json.dumps(body).encode() if body is not None else None)
    r = urllib.request.Request(url + path, data=data, method=method, headers={'Authorization': 'Bearer ' + tok, 'Content-Type': 'application/json'})
    return urllib.request.urlopen(r, timeout=t).read()
dl = {} if st == 'base' else json.load(open(KD + '/workload/mutants/%s/delta.json' % st))
for p, h in dl.items():
    if h: req('PUT', '/blob/' + h, raw=open(KD + '/workload/blobs/' + h, 'rb').read())
sess = 'shimx-%s-%d' % (st, time.time() * 1000)
N = int(os.environ.get('TAIL', '500'))
for cmd in sys.argv[3:]:
    t = time.time()
    o = json.loads(req('POST', '/exec', dict(session=sess, cmd=cmd, cwd='.', delta=dl, timeout_s=600, mode=os.environ.get('MODE', 'auto'))))
    d = o.get('detail') or {}
    print('### %.1fs exit=%s how=%s guard=%s | %s' % (time.time() - t, o.get('exit'), o.get('how'), d.get('guard'), cmd))
    for h in d.get('shim') or []: print('    shim %s %s -> %s %s ms %s %s' % (h.get('tool'), h.get('argv'), h.get('how'), h.get('ms'), h.get('why') or '', (json.dumps(h.get('delta')) + ' ' + json.dumps(h.get('info') or {})[:260]) if os.environ.get('INFO') else ''))
    print('    out: ' + o.get('stdout', '')[-N:].replace('\n', '\n         ')); print('    err: ' + o.get('stderr', '')[-N:].replace('\n', '\n         '))
    sys.stdout.flush()
