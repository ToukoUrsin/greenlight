
import os, sys, json, time, subprocess, shutil, threading, concurrent.futures as cf
BIZ = '/bulk3/runs/arctichack/biz'
STATE = '/bulk3/runs/arctichack/pipeline/night/state.json'
# 4 Dec 09:40 UTC (disk owner, thread c43e0737, through the coordinator): /bulk2 is no target any more (it holds the customer-data collectors and must stay
# above 40 GB free; films that run again write through these links with no floor), and the /company floor is 80 GB (was 180).
TARGETS = [['/envs', '/envs/runs/arctichack/biz-archive', 45], ['/bulk', '/bulk/runs/arctichack/biz-archive', 40], ['/company', '/company/runs-overflow/arctichack/biz-archive', 80]]
QUIET = int(sys.argv[1]); GOAL = float(sys.argv[2]); WORKERS = int(sys.argv[3]); MAXS = int(sys.argv[4])
LOG = '/bulk2/runs/arctichack/biz-archive/relief.jsonl'
def free(p):
    s = os.statvfs(p); return s.f_bavail * s.f_frsize / 1e9
def tree_stat(d):
    n = b = 0; new = 0; bad = False
    for r, ds, fs in os.walk(d):
        for f in fs + ds:
            try:
                p = os.path.join(r, f); s = os.lstat(p)
            except OSError: continue
            if os.path.islink(p):
                t = os.readlink(p)
                if not os.path.isabs(t) and t.startswith('..'): bad = True
            if f in fs or os.path.islink(p):
                n += 1; b += s.st_size
            new = max(new, s.st_mtime)
    return n, b, new, bad
films = json.load(open(STATE))['films']
t0 = time.time(); now = time.time()
cands = []
for slug in os.listdir(BIZ):
    st = (films.get(slug) or {}).get('state')
    if st == 'running': continue
    q = QUIET if st in ('queued', 'failed', 'skipped', 'passed') else 2700
    sd = os.path.join(BIZ, slug)
    try: subs = os.listdir(sd)
    except OSError: continue
    for sub in subs:
        p = os.path.join(sd, sub)
        if os.path.islink(p) or not os.path.isdir(p) or '.moving' in sub: continue
        n, b, new, bad = tree_stat(p)
        if b < 5e6 or bad or now - new < q: continue
        cands.append((b, slug, sub, n, st))
# review renders of films that are not running (RUNS/review/studio/SLUG) go the same way, to ARCHIVE/_review-studio/SLUG
RV = '/bulk3/runs/arctichack/review/studio'
for slug in (os.listdir(RV) if os.path.isdir(RV) else []):
    st = (films.get(slug) or {}).get('state')
    if st == 'running': continue
    p = os.path.join(RV, slug)
    if os.path.islink(p) or not os.path.isdir(p) or '.moving' in slug: continue
    n, b, new, bad = tree_stat(p)
    if b < 5e6 or bad or now - new < (QUIET if st in ('queued', 'failed', 'skipped', 'passed') else 2700): continue
    cands.append((b, slug, '__review__', n, st))
cands.sort(reverse=True)
print('cands', len(cands), 'gb', round(sum(c[0] for c in cands) / 1e9, 1), 'scan_s', round(time.time() - t0), 'free', round(free('/bulk3'), 1), flush=True)
lock = threading.Lock(); resv = {t[0]: 0.0 for t in TARGETS}; moved = [0, 0.0]; stop = [False]
def one(c):
    b, slug, sub, n, st = c
    if stop[0] or time.time() - t0 > MAXS: return
    gb = b / 1e9
    with lock:
        tgt = next((t for t in TARGETS if free(t[0]) - resv[t[0]] > t[2] + gb), None)
        if not tgt: return
        resv[tgt[0]] += gb
    src = os.path.join(BIZ, slug, sub); dst = os.path.join(tgt[1], slug, sub)
    if sub == '__review__': src = os.path.join(RV, slug); dst = os.path.join(tgt[1], '_review-studio', slug)
    try:
        if (films.get(slug) or {}).get('state') != st: pass
        os.makedirs(dst, exist_ok=True)
        r = subprocess.run(['nice', '-n', '10', 'rsync', '-a', '-W', src + '/', dst + '/'], capture_output=True, text=True)
        if r.returncode: print('rsync fail', slug, sub, r.stderr[-200:], flush=True); return
        n2, b2, new2, _ = tree_stat(src); n3, b3, _, _ = tree_stat(dst)
        if (n2, b2) != (n3, b3) or time.time() - new2 < min(QUIET, 120):
            print('changed, left', slug, sub, flush=True); shutil.rmtree(dst, ignore_errors=True); return
        tmp = src + '.moving-out'
        os.rename(src, tmp); os.symlink(dst, src)
        r = subprocess.run(['rsync', '-a', '-W', tmp + '/', dst + '/'], capture_output=True, text=True)
        if r.returncode: print('final sync fail, kept', tmp, flush=True); return
        shutil.rmtree(tmp)
        with lock:
            moved[0] += 1; moved[1] += gb
            open(LOG, 'a').write(json.dumps({'at': time.strftime('%Y-%m-%dT%H:%M:%SZ', time.gmtime()), 'from': src, 'to': dst, 'gb': round(gb, 3), 'files': n, 'state': st}) + '\n')
            if moved[0] % 25 == 0: print('moved', moved[0], round(moved[1], 1), 'GB free', round(free('/bulk3'), 1), 's', round(time.time() - t0), flush=True)
            if free('/bulk3') >= GOAL: stop[0] = True
    except Exception as e:
        print('err', slug, sub, repr(e)[:200], flush=True)
    finally:
        with lock: resv[tgt[0]] -= gb
with cf.ThreadPoolExecutor(WORKERS) as ex: list(ex.map(one, cands))
print('DONE moved', moved[0], round(moved[1], 1), 'GB free', round(free('/bulk3'), 1), 's', round(time.time() - t0), flush=True)
