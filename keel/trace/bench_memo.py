#!/usr/bin/env python3
"""bench_memo.py: memo's keeld with keel-trace as its tracer (memo_patch.py), end to end, on this sandbox.
Per command: cold (untraced) | traced by strace --seccomp-bpf (memo's tracer) | traced by keel-trace, server-side ms; then a memo
hit in ANOTHER session from the entry that the keel-trace run stored, compared byte for byte with the cold output.
  bash memo_deploy.sh && python3 bench_memo.py [quick]        -> results/memo-swap.json, results/memo-swap.md
  python3 bench_memo.py hash                                  -> entry build time (hashing) for eslint: memo vs keel-hash cache
"""
import sys, os, json, time, subprocess, statistics
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, 'ref'))
os.environ.setdefault('KEEL_URL', 'http://127.0.0.1:8780')
os.environ.setdefault('KEEL_TOKEN', open('/var/keel/token.local').read().strip())
from keelclient import Keel
RUN = hex(int(time.time()))[2:]
CMDS = [('git status', 'git status', 5), ('grep -rn', 'grep -rn "useCallback" packages/excalidraw/components', 5), ('ls -R', 'ls -R packages/excalidraw', 5),
        ('node -e 1', 'node -e 1', 5), ('prettier', 'pnpm test:other', 3), ('vitest one file', 'pnpm vitest run packages/math/tests/point.test.ts', 3),
        ('eslint', 'pnpm test:code', 1)]
def same(a, b): return a['exit'] == b['exit'] and a['stdout'] == b['stdout'] and a['stderr'] == b['stderr']
def med(rs): return sorted(rs, key=lambda r: r['ms'])[len(rs) // 2]

def swap(quick):
    k = Keel(); rows = []
    for label, c, reps in (CMDS[:4] if quick else CMDS):
        cold = [k.exec('%s-cold' % RUN, c, mode='cold') for _ in range(reps)]
        keel = [k.exec('%s-keel%d' % (RUN, i), c, mode='keel') for i in range(reps)]
        hit = [k.exec('%s-hit%d' % (RUN, i), c, mode='memo-only') for i in range(reps)]      # only keel-built entries exist so far
        sec = [k.exec('%s-sec%d' % (RUN, i), c, mode='seccomp') for i in range(reps)]
        C, K, H, S = med(cold), med(keel), med(hit), med(sec)
        row = dict(cmd=c, label=label, reps=reps, cold_ms=round(C['ms'], 1), seccomp_ms=round(S['ms'], 1), keel_ms=round(K['ms'], 1),
                   seccomp_x=round(S['ms'] / C['ms'], 2), keel_x=round(K['ms'] / C['ms'], 2),
                   hit_ms=round(H['ms'], 1), hit_how=H.get('how'), hit_identical_to_cold=same(C, H), keel_out_identical=same(C, K), seccomp_out_identical=same(C, S),
                   reads_keel=K['detail'].get('reads'), reads_seccomp=S['detail'].get('reads'), writes_keel=K['detail'].get('writes'), writes_seccomp=S['detail'].get('writes'),
                   uncacheable_keel=K['detail'].get('uncacheable'), uncacheable_seccomp=S['detail'].get('uncacheable'),
                   build_ms_keel=K['detail'].get('build_ms'), build_ms_seccomp=S['detail'].get('build_ms'),
                   run_ms_keel=K['detail'].get('run_ms'), run_ms_seccomp=S['detail'].get('run_ms'), run_ms_cold=C['detail'].get('run_ms'))
        rows.append(row); print(json.dumps(row), flush=True)
    json.dump(rows, open(os.path.join(HERE, 'results', 'memo-swap.json'), 'w'), indent=1)
    md = ['| command (through keeld /exec) | cold ms | strace --seccomp-bpf ms | keel-trace ms | reads strace / keel | memo hit from keel-built entry, other session | hit == cold |', '|---|---|---|---|---|---|---|']
    for r in rows:
        md.append('| %s | %s | %s (%.2fx) | %s (%.2fx) | %s / %s | %s ms (%s) | %s |' % (r['cmd'], r['cold_ms'], r['seccomp_ms'], r['seccomp_x'], r['keel_ms'], r['keel_x'],
                  r['reads_seccomp'] if r['reads_seccomp'] is not None else 'uncacheable:%s' % (r['uncacheable_seccomp'] or [''])[0][:30], r['reads_keel'] if r['reads_keel'] is not None else 'uncacheable:%s' % (r['uncacheable_keel'] or [''])[0][:30], r['hit_ms'], r['hit_how'], r['hit_identical_to_cold']))
    open(os.path.join(HERE, 'results', 'memo-swap.md'), 'w').write('\n'.join(md) + '\n'); print('\n'.join(md))

def hashbench():
    out = []
    def one(label, hc):
        subprocess.run(['bash', os.path.join(HERE, 'memo_deploy.sh'), hc], check=True, stdout=subprocess.DEVNULL)
        k = Keel(); r = k.exec('%s-h%d' % (RUN, len(out)), 'pnpm test:code', mode='keel')
        row = dict(case=label, run_ms=r['detail'].get('run_ms'), build_ms=r['detail'].get('build_ms'), reads=r['detail'].get('reads'), uncacheable=r['detail'].get('uncacheable'))
        out.append(row); print(json.dumps(row), flush=True)
    pc = '/var/keel/hashcache.pickle'
    if os.path.exists(pc): os.unlink(pc)
    one('memo as is: fresh keeld, every read file re-hashed (sequential)', 'none')
    one('memo as is, again after a keeld restart (page cache warm)', 'none')
    t0 = time.time(); p = subprocess.run(['python3', os.path.join(HERE, 'keelhash.py'), 'prewarm', '/var/keel/base', pc], capture_output=True, text=True)
    out.append(dict(case='keel-hash prewarm of /var/keel/base (8 threads, once per image)', detail=json.loads(p.stdout.strip().split('\n')[-1]))); print(json.dumps(out[-1]), flush=True)
    one('fresh keeld + prewarmed keel-hash cache (stat only)', pc)
    one('fresh keeld + keel-hash cache, again', pc)
    json.dump(out, open(os.path.join(HERE, 'results', 'memo-hash.json'), 'w'), indent=1)

if __name__ == '__main__':
    a = sys.argv[1:]
    if a and a[0] == 'hash': hashbench()
    else: swap(bool(a and a[0] == 'quick'))
