#!/usr/bin/env python3
"""Per-call latency of warm-clone typecheck under concurrency, on a sandbox running celld with template warm-tsc.
usage: python3 bench_clones.py <mutants_dir> [conc list=1,4,8,16] [calls per level=16] [pool=0|1]
Each call = restore a private memory clone, write the mutant file, recheck, answer, destroy. Reports p50/p99 of
e2e and of restore / job (apply+recheck in guest) and host RAM used (free -m) during the level.
"""
import json, os, statistics, subprocess, sys, threading, time, urllib.request
mdir = sys.argv[1]
levels = [int(x) for x in (sys.argv[2] if len(sys.argv) > 2 else '1,4,8,16').split(',')]
per = int(sys.argv[3]) if len(sys.argv) > 3 else 16
pool = len(sys.argv) > 4 and sys.argv[4] == '1'
TPL = os.environ.get('TPL', 'warm-tsc')
T = open(os.path.expanduser('~/.keel-token')).read().strip()
ids = sorted(d for d in os.listdir(mdir) if os.path.exists(os.path.join(mdir, d, 'delta.json')))
deltas = [json.load(open(os.path.join(mdir, i, 'delta.json'))) for i in ids]
def post(path, body):
    req = urllib.request.Request('http://127.0.0.1:7070' + path, data=json.dumps(body).encode(), headers={'Authorization': 'Bearer ' + T})
    return json.loads(urllib.request.urlopen(req, timeout=900).read())
def used_mb():
    return int(subprocess.run(['free', '-m'], capture_output=True, text=True).stdout.split('\n')[1].split()[2])
def pct(xs, p):
    xs = sorted(xs); return round(xs[min(len(xs) - 1, int(round(p / 100 * (len(xs) - 1))))], 1)
res = {}
for c in levels:
    if pool: post('/pool', {'template': TPL, 'size': c, 'prefault': True, 'wait': True})
    lat, rest, job, inner, peak = [], [], [], [], [used_mb()]
    base_mem = peak[0]
    q = list(range(per)); lock = threading.Lock(); stop = [False]
    def mem():
        while not stop[0]: peak.append(used_mb()); time.sleep(0.2)
    def worker():
        while True:
            with lock:
                if not q: return
                k = q.pop()
            d = deltas[k % len(deltas)]
            body = {'template': TPL, 'files': d, 'message': json.dumps({'paths': list(d)}), 'timeout': 600}
            if pool: body['pool'] = True
            t = time.time(); r = post('/run', body); e = (time.time() - t) * 1000
            line = [l for l in r['stdout'].split('\n') if l.startswith('{')]
            w = json.loads(line[0]) if line else {'detail': {}}
            with lock:
                lat.append(e); rest.append(r['timings']['restore_ms']); job.append(r['timings']['job_ms']); inner.append(w['detail'].get('check_ms', 0))
    m = threading.Thread(target=mem); m.start()
    t0 = time.time(); ths = [threading.Thread(target=worker) for _ in range(c)]
    [t.start() for t in ths]; [t.join() for t in ths]; wall = time.time() - t0
    stop[0] = True; m.join()
    res[c] = {'calls': per, 'wall_s': round(wall, 2), 'calls_per_s': round(per / wall, 2), 'e2e_p50': pct(lat, 50), 'e2e_p99': pct(lat, 99),
              'restore_p50': pct(rest, 50), 'job_p50': pct(job, 50), 'inguest_check_p50': pct(inner, 50), 'host_ram_peak_extra_mb': max(peak) - base_mem}
    print(c, json.dumps(res[c]), flush=True)
json.dump(res, open(os.path.expanduser('~/warm/bench_clones%s.json' % ('_pool' if pool else '')), 'w'), indent=1)
