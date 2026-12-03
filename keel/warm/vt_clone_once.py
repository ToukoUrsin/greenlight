#!/usr/bin/env python3
"""One warm-clone test call: python3 vt_clone_once.py <mutant_dir> <out.json>  (celld on :7070, template warm-test)"""
import json, os, sys, time, urllib.request
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from frame import pnpm_frame, normalize
T = open(os.path.expanduser('~/.keel-token')).read().strip()
d = json.load(open(os.path.join(sys.argv[1], 'delta.json')))
body = {'template': os.environ.get('TPL', 'warm-test'), 'files': d, 'message': json.dumps({'paths': list(d)}), 'timeout': 900}
t = time.time()
r = json.loads(urllib.request.urlopen(urllib.request.Request('http://127.0.0.1:7070/run', data=json.dumps(body).encode(), headers={'Authorization': 'Bearer ' + T}), timeout=1000).read())
e = (time.time() - t) * 1000
line = [l for l in r['stdout'].split('\n') if l.startswith('{')]
w = json.loads(line[0]) if line else {'exit': None, 'stdout': r['stdout'][-3000:], 'detail': {}}
so, se = pnpm_frame('vt', w['stdout'] or '', w['exit'] or 0)
json.dump({'e2e_ms': round(e), 'timings': r.get('timings'), 'pages_dirtied': r.get('pages_dirtied'), 'exit': w['exit'], 'detail': w.get('detail'), 'norm': normalize('vt', so + se), 'stderr_tail': r.get('stderr', '')[-1500:]}, open(sys.argv[2], 'w'))
print(round(e), r.get('timings'), r.get('pages_dirtied'), w['exit'], w.get('detail'))
