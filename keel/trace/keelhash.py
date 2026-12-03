#!/usr/bin/env python3
"""keel-hash: values for a read set without re-reading files that did not change.

memo's build_entry spent 68 s turning eslint's 40,655 read paths into values (sha256 of every file, every time).
keel-hash gives the SAME value strings as memo/keeld.py observe(real, kind):
    'f'+sha256 | 'd' | 'L'+target | 'D'+sha256(sorted listing) | '-' | 'o<mode>' | '!perm' | '!<errno>'
but keeps  (st_ino, st_size, st_mtime_ns, st_ctime_ns) -> sha256  on disk, so a path costs one stat unless its inode changed.
Why this is sound: a regular file's content cannot change without mtime or ctime changing (ctime cannot be set from user
space); an overlay copy-up or a rewrite by an editor gives a new inode. st_dev is NOT in the key on purpose: every session's
overlay mount has its own st_dev but shows the lower file's inode number, so one warm cache serves all sessions of a machine.
Directory listings are cached on (ino, mtime_ns, ctime_ns) of the directory (any create/delete/rename bumps them).

  keel-hash prewarm DIR [CACHEFILE]          hash a tree once, in parallel
  keel-hash reads.jsonl [--cache FILE] [--no-cache] [--out values.jsonl] [--map /from=/to] [--verify] [--threads N]
  as a library:  from keelhash import HashCache;  hc = HashCache(path);  hc.value(real_path, kind);  hc.save()
"""
import sys, os, json, time, hashlib, pickle, stat as S, threading
from concurrent.futures import ThreadPoolExecutor

def _sha_file(p):
    h = hashlib.sha256()
    with open(p, 'rb') as f:
        while True:
            b = f.read(1 << 20)
            if not b: break
            h.update(b)
    return h.hexdigest()

def observe_nocache(real, kind):
    """memo/keeld.py observe(), verbatim semantics (the baseline)."""
    try:
        if kind == 'D':
            return 'D' + hashlib.sha256('\0'.join(sorted(os.listdir(real))).encode()).hexdigest()
        st = os.lstat(real) if kind == 'l' else os.stat(real)
        if S.S_ISLNK(st.st_mode): return 'L' + os.readlink(real)
        if S.S_ISDIR(st.st_mode): return 'd'
        if S.S_ISREG(st.st_mode): return 'f' + _sha_file(real)
        return 'o%o' % S.S_IFMT(st.st_mode)
    except (FileNotFoundError, NotADirectoryError): return '-'
    except PermissionError: return '!perm'
    except OSError as e: return '!' + str(e.errno)

class HashCache:
    def __init__(self, path=None):
        self.path, self.c, self.lock = path, {}, threading.Lock()
        self.hits = self.misses = self.bytes = 0
        if path and os.path.exists(path):
            try: self.c = pickle.load(open(path, 'rb'))
            except Exception: self.c = {}
    def save(self):
        if not self.path: return
        tmp = '%s.%d' % (self.path, os.getpid())
        with open(tmp, 'wb') as f: pickle.dump(self.c, f, protocol=4)
        os.replace(tmp, self.path)
    def file_sha(self, real, st=None):
        """sha256 of a regular file's content, re-read only if (ino, size, mtime_ns, ctime_ns) is new. Drop-in for memo's file_sha()."""
        if st is None: st = os.stat(real)
        k = (st.st_ino, st.st_size, st.st_mtime_ns, st.st_ctime_ns)
        v = self.c.get(k)
        if v is None:
            v = _sha_file(real); self.c[k] = v; self.misses += 1; self.bytes += st.st_size
            if self.path and self.misses % 5000 == 0: self.save()
        else: self.hits += 1
        return v
    def value(self, real, kind):
        try:
            if kind == 'D':
                st = os.stat(real)
                if not S.S_ISDIR(st.st_mode): raise NotADirectoryError(real)
                k = ('D', st.st_ino, st.st_mtime_ns, st.st_ctime_ns)
                v = self.c.get(k)
                if v is None:
                    v = 'D' + hashlib.sha256('\0'.join(sorted(os.listdir(real))).encode()).hexdigest(); self.c[k] = v; self.misses += 1
                else: self.hits += 1
                return v
            st = os.lstat(real) if kind == 'l' else os.stat(real)
            if S.S_ISLNK(st.st_mode): return 'L' + os.readlink(real)
            if S.S_ISDIR(st.st_mode): return 'd'
            if S.S_ISREG(st.st_mode):
                k = (st.st_ino, st.st_size, st.st_mtime_ns, st.st_ctime_ns)
                v = self.c.get(k)
                if v is None:
                    v = _sha_file(real); self.c[k] = v; self.misses += 1; self.bytes += st.st_size
                else: self.hits += 1
                return 'f' + v
            return 'o%o' % S.S_IFMT(st.st_mode)
        except (FileNotFoundError, NotADirectoryError): return '-'
        except PermissionError: return '!perm'
        except OSError as e: return '!' + str(e.errno)

def read_set(path):
    seen, out = set(), []
    for line in open(path, 'r', errors='replace'):
        try: r = json.loads(line)
        except ValueError: continue
        if r.get('op') == 'r':
            k = (r['kind'], r['path'])
            if k not in seen: seen.add(k); out.append(k)
    return out

def prewarm(root, cache, threads=8):
    """Hash every regular file under root once (thread pool). The cache file lives on disk, so a Boat fork or snapshot of
    the machine inherits it (same filesystem image => same inode numbers and timestamps)."""
    t0 = time.time(); hc = HashCache(cache); files = []
    for d, dn, fn in os.walk(root):
        for n in fn:
            p = os.path.join(d, n)
            try:
                if S.S_ISREG(os.lstat(p).st_mode): files.append(p)
            except OSError: pass
    def one(p):
        try: hc.file_sha(p)
        except OSError: pass
    with ThreadPoolExecutor(threads) as ex: list(ex.map(one, files, chunksize=256))
    hc.save()
    print(json.dumps(dict(mode='prewarm', root=root, files=len(files), hashed=hc.misses, hashed_bytes=hc.bytes, cache_entries=len(hc.c), total_ms=round((time.time() - t0) * 1000, 1))))

def main():
    a = sys.argv[1:]
    if not a or a[0] in ('-h', '--help'): print(__doc__); return 2
    if a[0] == 'prewarm': prewarm(a[1], a[2] if len(a) > 2 else os.path.expanduser('~/.cache/keel-hash.pickle')); return 0
    src, cache, outp, maps, verify, threads, nocache = a[0], os.path.expanduser('~/.cache/keel-hash.pickle'), None, [], False, 8, False
    i = 1
    while i < len(a):
        if a[i] == '--cache': cache = a[i + 1]; i += 2
        elif a[i] == '--out': outp = a[i + 1]; i += 2
        elif a[i] == '--map': maps.append(a[i + 1].split('=', 1)); i += 2
        elif a[i] == '--threads': threads = int(a[i + 1]); i += 2
        elif a[i] == '--verify': verify = True; i += 1
        elif a[i] == '--no-cache': nocache = True; i += 1
        else: print('unknown arg', a[i]); return 2
    def real(p):
        for f, t in maps:
            if p == f or p.startswith(f + '/'): return t + p[len(f):]
        return p
    rs = read_set(src)
    t0 = time.time()
    if nocache:
        vals = [observe_nocache(real(p), k) for k, p in rs]      # what memo does today: sequential, every file re-read
        stats = dict(mode='no-cache (memo observe, sequential)')
    else:
        os.makedirs(os.path.dirname(cache), exist_ok=True)
        hc = HashCache(cache); t_load = time.time() - t0
        with ThreadPoolExecutor(threads) as ex: vals = list(ex.map(lambda kp: hc.value(real(kp[1]), kp[0]), rs, chunksize=256))
        t_val = time.time() - t0 - t_load
        hc.save()
        stats = dict(mode='cache', cache_load_ms=round(t_load * 1000, 1), values_ms=round(t_val * 1000, 1), cache_hits=hc.hits, hashed=hc.misses, hashed_bytes=hc.bytes, cache_entries=len(hc.c))
    stats.update(paths=len(rs), total_ms=round((time.time() - t0) * 1000, 1))
    if outp:
        with open(outp, 'w') as f:
            for (k, p), v in zip(rs, vals): f.write(json.dumps([k, p, v]) + '\n')
    if verify:
        bad = [(k, p, v, w) for (k, p), v in zip(rs, vals) for w in [observe_nocache(real(p), k)] if v != w]
        stats.update(verified=len(rs), mismatches=len(bad), mismatch_sample=bad[:5])
    print(json.dumps(stats))
    return 0

if __name__ == '__main__':
    sys.exit(main())
