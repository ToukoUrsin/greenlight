#!/usr/bin/env python3
"""Per-call latency of the plain-process warm typecheck driver (127.0.0.1:7701), restore after each call (not timed).
usage: python3 bench_proc.py <mutants_dir> -> bench_proc.json with per-mutant ms and p50/p90/p99"""
import json, os, sys, time, urllib.request
mdir = sys.argv[1]
ids = sorted(d for d in os.listdir(mdir) if os.path.exists(os.path.join(mdir, d, 'delta.json')))
def post(path, body):
    return json.loads(urllib.request.urlopen(urllib.request.Request('http://127.0.0.1:7701' + path, data=json.dumps(body).encode()), timeout=900).read())
rows = []
for i in ids:
    d = json.load(open(os.path.join(mdir, i, 'delta.json')))
    t = time.time(); r = post('/check', {'delta': d}); e = (time.time() - t) * 1000
    post('/restore', {})
    det = r['detail']
    rows.append({'id': i, 'e2e_ms': round(e, 1), 'exit': r['exit'], 'apply_ms': det['apply_ms'], 'build_ms': det.get('build_ms'), 'recheck_ms': round(det['check_ms'] - det.get('build_ms', 0), 1), 'api_change': det.get('semantic_all_ms', 0) > 1000})
    print(json.dumps(rows[-1]), flush=True)
def pct(xs, p):
    xs = sorted(xs); return round(xs[min(len(xs) - 1, int(round(p / 100 * (len(xs) - 1))))], 1)
xs = [r['e2e_ms'] for r in rows]; body = [r['e2e_ms'] for r in rows if not r['api_change']]; api = [r['e2e_ms'] for r in rows if r['api_change']]
s = {'n': len(xs), 'p50': pct(xs, 50), 'p90': pct(xs, 90), 'p99': pct(xs, 99), 'body_only_n': len(body), 'body_p50': pct(body, 50) if body else None, 'body_p99': pct(body, 99) if body else None, 'api_n': len(api), 'api_p50': pct(api, 50) if api else None}
print('SUMMARY', json.dumps(s))
json.dump({'rows': rows, 'summary': s}, open(os.path.expanduser('~/warm/bench_proc.json'), 'w'), indent=1)
