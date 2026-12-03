#!/usr/bin/env python3
# bench_parse.py: what memo pays AFTER the run to turn a trace into a read set: memo's own parse_trace on the strace log
# vs parse_keel_trace on keel-trace's output (already resolved and deduplicated in the tracer). Same executions (the logs
# bench.py diff leaves in ~/trace-tmp). Output: results/parse.txt
import os, sys, time, json
sys.argv = [sys.argv[0]]
import bench
T = os.environ.get('KEEL_TMP', os.path.expanduser('~/trace-tmp'))
out = []
for name in ('git-status', 'prettier', 'vitest-one', 'tsc', 'eslint', 'vitest-all'):
    st, kt = f'{T}/df-{name}.strace', f'{T}/df-{name}.jsonl'
    if not (os.path.exists(st) and os.path.exists(kt)): continue
    t0 = time.time(); sev, _, _ = bench.parse_trace(st, bench.REPO); t1 = time.time()
    kev, _, _ = bench.parse_keel_trace(kt); t2 = time.time()
    r = dict(name=name, strace_log_mb=round(os.path.getsize(st) / 1e6, 1), strace_lines=sum(1 for _ in open(st, 'rb')), memo_parse_s=round(t1 - t0, 2),
             keel_out_mb=round(os.path.getsize(kt) / 1e6, 2), keel_records=sum(1 for _ in open(kt, 'rb')), keel_parse_s=round(t2 - t1, 3),
             reads_strace=len({(p, k) for o, p, k in sev if o == 'r'}), reads_keel=len({(p, k) for o, p, k in kev if o == 'r'}))
    out.append(r); print(json.dumps(r), flush=True)
os.makedirs(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'results'), exist_ok=True)
open(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'results', 'parse.txt'), 'w').write('\n'.join(json.dumps(r) for r in out) + '\n')
