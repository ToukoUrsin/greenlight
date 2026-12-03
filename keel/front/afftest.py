#!/usr/bin/env python3
"""front/afftest.py [front-url]: session affinity + blob fan-out + delta visibility through a keel-front with N backends
(backend 0 = keeld on this machine, the others = keeld or leaf keel-front on other machines; N is read from /health).
Run on the entry sandbox: python3 afftest.py http://127.0.0.1:8790"""
import json, hashlib, urllib.request, os, sys
URL = sys.argv[1] if len(sys.argv) > 1 else 'http://127.0.0.1:8792'
T = open(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'token')).read().strip()
def call(path, body=None, method=None, raw=None):
    data = raw if raw is not None else (json.dumps(body).encode() if body is not None else None)
    rq = urllib.request.Request(URL + path, data=data, method=method or ('POST' if data is not None else 'GET'), headers={'Authorization': 'Bearer ' + T, 'Content-Type': 'application/json'})
    return json.loads(urllib.request.urlopen(rq).read())
NB = len(call('/health')['backends']); NS = 20 * NB
run = str(os.getpid()); ok = 0; hows = {i: {} for i in range(NB)}
for i in range(NS):
    sid = 'aff%s-%d' % (run, i); want = int(hashlib.sha256(sid.encode()).hexdigest(), 16) % NB
    r = call('/exec', dict(session=sid, cmd='head -3 package.json'))
    ok += r['detail'].get('machine') == want; hows[want][r['how']] = hows[want].get(r['how'], 0) + 1
print('machines: %d  affinity == memo/front.py formula: %d/%d' % (NB, ok, NS), 'how by machine:', hows)
blob = b'front blob test %s\n' % run.encode(); h = hashlib.sha256(blob).hexdigest()
print('PUT', call('/blob/' + h, raw=blob, method='PUT'))
print('blob in both stores:', os.path.exists('/var/keel/blobs/%s/%s' % (h[:2], h)), os.path.exists('/var/keel2/blobs/%s/%s' % (h[:2], h)))
for i in range(4):
    sid = 'aff%s-%d' % (run, i)
    r = call('/exec', dict(session=sid, cmd='cat zz.txt; head -1 package.json', delta={'zz.txt': h})); print(sid, 'machine', r['detail'].get('machine'), r['how'], repr(r['stdout'][:40]))
    r = call('/exec', dict(session=sid, cmd='cat zz.txt', delta={})); print(sid, 'after delta removed:', r['how'], r['exit'], repr(r['stderr'][:50]))
s = call('/stats'); print(json.dumps(s['front'])[:700]); print(s['by_how'], list(s['machines'].keys()))
