#!/usr/bin/env python3
"""bucket.py: warm's losing buckets through the burst head's vtworker API (/run): random selections of n files (seed 1), base delta."""
import json, random, sys, time, urllib.request, os
HERE = os.path.dirname(os.path.abspath(__file__)); T = open(os.path.join(HERE, 'token')).read().strip()
files = sorted(json.load(open(os.path.join(HERE, 'costs.json'))))
for n in [int(x) for x in sys.argv[1:]]:
    sel = random.Random(1).sample(files, n); t = time.time()
    rq = urllib.request.Request('http://[::1]:7790/run', data=json.dumps({'delta': {}, 'files': sel, 'wait': True}).encode(),
                                headers={'Authorization': 'Bearer ' + T, 'content-type': 'application/json'})
    r = json.loads(urllib.request.urlopen(rq, timeout=900).read())
    print(json.dumps({'n': n, 'wall_ms': round((time.time() - t) * 1000), 'machines': r.get('detail', {}).get('machines'),
                      'burst_ms': r.get('detail', {}).get('burst_ms'), 'render_ms': r.get('detail', {}).get('render_ms'),
                      'local_rerun': len(r.get('detail', {}).get('local_rerun') or []), 'keys': sorted(r)[:8]}), flush=True)
