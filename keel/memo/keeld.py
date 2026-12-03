#!/usr/bin/env python3
"""keeld: Exec API daemon for keel. Workspaces as overlayfs, fleet memo via a read-set tracer, router to tool handlers.
Run as root on a Boat sandbox:  sudo python3 keeld.py   (env: KEEL_ROOT, KEEL_BASE, KEEL_WS, KEEL_PORT)"""
import collections, select, socket
import os, sys, json, hashlib, threading, time, subprocess, re, shutil, stat as S, uuid, http.server, socketserver, urllib.request, urllib.error, signal

ROOT = os.environ.get('KEEL_ROOT', '/var/keel')
BASE = os.environ.get('KEEL_BASE', '/var/keel/base')      # immutable lower dir = repo at base commit
WS = os.environ.get('KEEL_WS', '/home/user/excalidraw')    # path every command sees (bind-mounted per call)
PORT = int(os.environ.get('KEEL_PORT', '8780'))
TOKEN = open(os.environ.get('KEEL_TOKEN_FILE', ROOT + '/token')).read().strip()
HERE = os.path.dirname(os.path.abspath(__file__))
RUN_UID, RUN_GID = 1000, 1000
STRACE_SET = ('execve,execveat,open,openat,openat2,creat,stat,lstat,newfstatat,statx,access,faccessat,faccessat2,'
              'readlink,readlinkat,getdents64,chdir,fchdir,rename,renameat,renameat2,unlink,unlinkat,mkdir,mkdirat,'
              'rmdir,symlink,symlinkat,link,linkat,truncate,socket,connect,utimensat,chmod,fchmodat')
# paths that are scratch or caches: neither dependencies nor replayed outputs
IGNORE_PREFIX = ('/tmp/', '/dev/', '/run/', '/var/tmp/', '/home/user/.cache/', '/home/user/.local/state/', '/home/user/.npm/_logs/')
IGNORE_EXACT = {'/dev/null', '/dev/tty', '/tmp', '/dev', '/'}
# reads of volatile kernel files that do not influence the output of these tools (documented in README of memo/)
PROC_BENIGN = re.compile(r'^/proc/(self|thread-self|\d+)/(exe|maps|mountinfo|cgroup|status|stat|fd|fd/\d+|task.*|limits|auxv|environ|cmdline|comm|mounts|smaps.*)$|^/proc/(meminfo|cpuinfo|stat|filesystems|sys/.*|version|version_signature|mounts)$|^/sys/')
TIME_RE = re.compile(rb'(\b\d+(\.\d+)?\s?(ms|s|sec|secs|seconds)\b)|(\b\d{1,2}:\d{2}:\d{2}\b)|(\b\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2})|(\b(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)\s+\d{1,2}\s+\d{1,2}:\d{2}\b)')

def sha(b): return hashlib.sha256(b).hexdigest()
def now_ms(): return time.time() * 1000

# ---------------- content store ----------------
def blob_path(h): return os.path.join(ROOT, 'blobs', h[:2], h)
def put_blob(data, h=None):
    h = h or sha(data)
    p = blob_path(h)
    if not os.path.exists(p):
        os.makedirs(os.path.dirname(p), exist_ok=True)
        tmp = p + '.' + uuid.uuid4().hex
        with open(tmp, 'wb') as f: f.write(data)
        os.rename(tmp, p)
    return h
def get_blob(h):
    with open(blob_path(h), 'rb') as f: return f.read()
def file_sha(p, store=False):
    with open(p, 'rb') as f: data = f.read()
    return put_blob(data) if store else sha(data)

# ---------------- observation of a path ----------------
# kinds: 'e' stat following symlinks (+content for files), 'l' lstat (no follow), 'D' directory listing
def observe(real, kind):
    try:
        if kind == 'D':
            return 'D' + sha('\0'.join(sorted(os.listdir(real))).encode())
        st = os.lstat(real) if kind == 'l' else os.stat(real)
        if S.S_ISLNK(st.st_mode): return 'L' + os.readlink(real)
        if S.S_ISDIR(st.st_mode): return 'd'
        if S.S_ISREG(st.st_mode): return 'f' + file_sha(real)
        return 'o%o' % S.S_IFMT(st.st_mode)
    except (FileNotFoundError, NotADirectoryError):
        return '-'
    except PermissionError:
        return '!perm'
    except OSError as e:
        return '!' + str(e.errno)

_base_cache, _ext_cache, _cache_lock = {}, {}, threading.Lock()
def base_value(rel, kind):
    k = (rel, kind)
    v = _base_cache.get(k)
    if v is None:
        v = observe(os.path.join(BASE, rel) if rel else BASE, kind)
        _base_cache[k] = v
    return v
def ext_value(path, kind):
    try:
        st = os.lstat(path); sig = (st.st_mtime_ns, st.st_size, st.st_ino, st.st_mode, st.st_ctime_ns)
        if S.S_ISLNK(st.st_mode) and kind != 'l':
            st2 = os.stat(path); sig += (st2.st_mtime_ns, st2.st_size, st2.st_ino, st2.st_ctime_ns)
    except OSError:
        sig = None
    k = (path, kind)
    c = _ext_cache.get(k)
    if c and sig is not None and c[0] == sig: return c[1]
    v = observe(path, kind)
    if sig is not None: _ext_cache[k] = (sig, v)
    return v

def ws_rel(path):
    if path == WS: return ''
    if path.startswith(WS + '/'): return path[len(WS) + 1:]
    return None

# ---------------- sessions / overlay workspaces ----------------
class Session:
    def __init__(self, sid):
        self.sid = sid
        self.dir = os.path.join(ROOT, 'sessions', sid)
        self.upper, self.work, self.merged = (os.path.join(self.dir, x) for x in ('upper', 'work', 'merged'))
        self.lock = threading.Lock()
        self.applied = {}            # path -> sha|None applied from delta
        self.manifest = {}           # rel -> value for every entry in upper ('-' = whiteout)
        self.dirty = set()           # rels that hide lower: non-dir entries, whiteouts, opaque dirs
        self._sig = {}
        self.tmp = os.path.join(self.dir, 'tmp')
        for d in (self.upper, self.work, self.merged, self.tmp): os.makedirs(d, exist_ok=True)
        os.chown(self.upper, RUN_UID, RUN_GID); os.chmod(self.tmp, 0o1777)
        bst = os.stat(BASE); os.chmod(self.upper, S.S_IMODE(bst.st_mode)); os.utime(self.upper, ns=(bst.st_atime_ns, bst.st_mtime_ns))
        if not os.path.ismount(self.merged):
            subprocess.run(['mount', '-t', 'overlay', 'overlay', '-o',
                            'lowerdir=%s,upperdir=%s,workdir=%s' % (BASE, self.upper, self.work), self.merged], check=True)
        self.scan()

    def scan(self):
        man, dirty, sig = {}, set(), {}
        for dp, dns, fns in os.walk(self.upper):
            rd = os.path.relpath(dp, self.upper)
            rd = '' if rd == '.' else rd
            for n in dns + fns:
                full = os.path.join(dp, n); rel = os.path.join(rd, n) if rd else n
                st = os.lstat(full)
                if S.S_ISCHR(st.st_mode) and st.st_rdev == 0:
                    man[rel] = '-'; dirty.add(rel)
                elif S.S_ISDIR(st.st_mode):
                    man[rel] = 'd'
                    try:
                        if os.getxattr(full, 'trusted.overlay.opaque') == b'y': dirty.add(rel)
                    except OSError: pass
                    try:
                        # a dir in upper that is not in lower is new: its own existence differs from base
                        if not os.path.lexists(os.path.join(BASE, rel)): dirty.add(rel)
                    except OSError: pass
                elif S.S_ISLNK(st.st_mode):
                    man[rel] = 'L' + os.readlink(full); dirty.add(rel)
                elif S.S_ISREG(st.st_mode):
                    s = (st.st_mtime_ns, st.st_size, st.st_ino, st.st_ctime_ns)
                    old = self._sig.get(rel)
                    man[rel] = old[1] if old and old[0] == s else 'f' + file_sha(full, store=True)
                    sig[rel] = (s, man[rel]); dirty.add(rel)
                else:
                    man[rel] = 'o'; dirty.add(rel)
        self.manifest, self.dirty, self._sig = man, dirty, sig

    def hidden(self, rel):
        # True if rel or an ancestor is changed in this session (so the base value does not apply)
        if rel in self.manifest: return True
        p = rel
        while '/' in p:
            p = p.rsplit('/', 1)[0]
            if p in self.dirty: return True
        return False

    def value(self, path, kind):
        rel = ws_rel(path)
        if rel is None: return ext_value(path, kind)
        if self.hidden(rel): return observe(os.path.join(self.merged, rel) if rel else self.merged, kind)
        return base_value(rel, kind)

    def write_path(self, rel, val):
        p = os.path.join(self.merged, rel)
        if val in (None, '-'):
            if os.path.isdir(p) and not os.path.islink(p): shutil.rmtree(p, ignore_errors=True)
            elif os.path.lexists(p): os.remove(p)
            return
        parent = os.path.dirname(p)
        if not os.path.isdir(parent):
            todo = []
            q = parent
            while not os.path.isdir(q): todo.append(q); q = os.path.dirname(q)
            for d in reversed(todo): os.mkdir(d); os.chown(d, RUN_UID, RUN_GID)
        if val == 'd':
            os.makedirs(p, exist_ok=True); os.lchown(p, RUN_UID, RUN_GID); return
        if val.startswith('f') and os.path.isfile(p) and not os.path.islink(p):
            data = get_blob(val[1:])
            with open(p, 'r+b') as f: f.write(data); f.truncate()
            return
        if os.path.lexists(p) and (os.path.islink(p) or not os.path.isdir(p)): os.remove(p)
        elif os.path.isdir(p): shutil.rmtree(p)
        if val.startswith('L'):
            os.symlink(val[1:], p); os.lchown(p, RUN_UID, RUN_GID); return
        data = get_blob(val[1:] if val.startswith('f') else val)
        with open(p, 'wb') as f: f.write(data)
        os.chown(p, RUN_UID, RUN_GID)

    def apply_delta(self, delta):
        changed = 0
        for path in set(self.applied) | set(delta):
            want = delta.get(path, '__base__')
            if self.applied.get(path, '__base__') == want: continue
            rel = re.sub(r'^(?:\./)+', '', path) if not path.startswith('/') else ws_rel(path)   # lstrip('./') ate the dot of .eslintrc
            if want == '__base__':
                b = os.path.join(BASE, rel)
                if os.path.isfile(b):
                    with open(b, 'rb') as f: self.write_path(rel, 'f' + put_blob(f.read()))
                else: self.write_path(rel, '-')
                self.applied.pop(path, None)
            else:
                self.write_path(rel, 'f' + want if want else '-')
                self.applied[path] = want
            changed += 1
        if changed: self.scan()
        return changed

SESSIONS, SESS_LOCK = {}, threading.Lock()
def drop_session(sid):
    with SESS_LOCK: s = SESSIONS.pop(sid, None)
    if s:
        subprocess.run(['umount', '-l', s.merged]); shutil.rmtree(s.dir, ignore_errors=True)
CREATING = {}
def session(sid):
    """get or create; creation (mount + scan) happens outside the global lock so one slow creation never blocks other sessions"""
    if not re.match(r'^[A-Za-z0-9_.-]{1,64}$', sid): raise ValueError('bad session id')
    while True:
        with SESS_LOCK:
            s = SESSIONS.get(sid)
            if s is not None: return s
            ev = CREATING.get(sid); mine = ev is None
            if mine: ev = CREATING[sid] = threading.Event()
        if not mine: ev.wait(); continue
        try:
            s = Session(sid)
            with SESS_LOCK: SESSIONS[sid] = s
            return s
        finally:
            with SESS_LOCK: CREATING.pop(sid, None)
            ev.set()

# ---------------- strace parsing ----------------
LINE_RE = re.compile(r'^(\d+)\s+(.*)$')
CALL_RE = re.compile(r'^([a-z0-9_]+)\((.*)\)\s+=\s+(.*)$', re.S)
def split_args(s):
    out, cur, depth, i, q = [], [], 0, 0, False
    while i < len(s):
        c = s[i]
        if q:
            cur.append(c)
            if c == '\\' and i + 1 < len(s): cur.append(s[i + 1]); i += 2; continue
            if c == '"': q = False
        elif c == '"': q = True; cur.append(c)
        elif c in '{[(<': depth += 1; cur.append(c)
        elif c in '}])>': depth -= 1; cur.append(c)
        elif c == ',' and depth == 0: out.append(''.join(cur).strip()); cur = []
        else: cur.append(c)
        i += 1
    if cur: out.append(''.join(cur).strip())
    return out
def unq(a):
    m = re.match(r'^"(.*)"(\.\.\.)?$', a, re.S)
    if not m: return None
    s = m.group(1)
    if '\\' in s:
        s = s.encode('latin1', 'backslashreplace').decode('unicode_escape').encode('latin1').decode('utf8', 'replace')
    return s
def fdpath(a):
    m = re.search(r'<(.*)>$', a)
    return m.group(1) if m else None
def resolve(dirarg, p, cwd):
    if p is None: return None
    if p.startswith('/'): return os.path.normpath(p)
    base = fdpath(dirarg) if dirarg is not None else cwd
    if base is None: base = cwd
    if p == '': return base
    return os.path.normpath(os.path.join(base, p))

def parse_trace(path, cwd0):
    """returns ordered events: (op, path, kind) op in r/w ; plus flags set"""
    pending, cwd, ev, flags, pids = {}, {}, [], set(), set()
    with open(path, 'r', errors='replace') as f:
        for raw in f:
            m = LINE_RE.match(raw.rstrip('\n'))
            if not m: continue
            pid, rest = m.group(1), m.group(2)
            pids.add(int(pid))
            if rest.endswith('<unfinished ...>'):
                pending[pid] = rest[:-len('<unfinished ...>')].rstrip(); continue
            if rest.startswith('<... '):
                mm = re.match(r'^<\.\.\. [a-z0-9_]+ resumed>(.*)$', rest, re.S)
                if not mm: continue
                rest = pending.pop(pid, '') + mm.group(1)
            if rest.startswith('+++') or rest.startswith('---'): continue
            cm = CALL_RE.match(rest)
            if not cm: continue
            name, args, ret = cm.group(1), split_args(cm.group(2)), cm.group(3)
            ok = not ret.startswith('-1')
            c = cwd.get(pid, cwd0)
            for a in args[:1]:
                if a.startswith('AT_FDCWD<'): c = fdpath(a); cwd[pid] = c
            def R(p, kind='e'): ev.append(('r', p, kind))
            def W(p): ev.append(('w', p, None))
            try:
                if name in ('openat', 'open', 'creat', 'openat2'):
                    if name == 'openat' or name == 'openat2': p = resolve(args[0], unq(args[1]), c); fl = args[2] if len(args) > 2 else ''
                    else: p = resolve(None, unq(args[0]), c); fl = args[1] if len(args) > 1 and name == 'open' else 'O_CREAT|O_WRONLY|O_TRUNC'
                    rp = fdpath(ret) if ok else None
                    writing = any(x in fl for x in ('O_WRONLY', 'O_RDWR', 'O_CREAT', 'O_TRUNC'))
                    if 'O_RDWR' in fl or not writing: R(p, 'D' if False else 'e')
                    if writing and ok: W(rp or p)
                    if ok and rp and rp != p and not writing: R(rp, 'e')
                elif name in ('stat', 'lstat', 'access', 'readlink'):
                    R(resolve(None, unq(args[0]), c), 'l' if name in ('lstat', 'readlink') else 'e')
                elif name in ('newfstatat', 'statx', 'faccessat', 'faccessat2', 'readlinkat'):
                    p0 = unq(args[1])
                    fl = ' '.join(args[2:])
                    if p0 == '' and 'AT_EMPTY_PATH' in fl:
                        fp = fdpath(args[0])
                        if fp and fp.startswith('/'): R(fp, 'e')
                    else:
                        R(resolve(args[0], p0, c), 'l' if ('AT_SYMLINK_NOFOLLOW' in fl or name == 'readlinkat') else 'e')
                elif name == 'getdents64':
                    fp = fdpath(args[0])
                    if fp and fp.startswith('/'): R(fp, 'D')
                elif name in ('execve', 'execveat'):
                    R(resolve(None, unq(args[0]), c) if name == 'execve' else resolve(args[0], unq(args[1]), c), 'e')
                elif name == 'chdir':
                    if ok: cwd[pid] = resolve(None, unq(args[0]), c)
                elif name == 'fchdir':
                    if ok and fdpath(args[0]): cwd[pid] = fdpath(args[0])
                elif not ok:
                    pass
                elif name in ('rename', 'link', 'symlink'):
                    if name != 'symlink': W(resolve(None, unq(args[0]), c)) if name == 'rename' else R(resolve(None, unq(args[0]), c))
                    W(resolve(None, unq(args[1]), c))
                elif name in ('renameat', 'renameat2', 'linkat'):
                    (W if name != 'linkat' else R)(resolve(args[0], unq(args[1]), c)); W(resolve(args[2], unq(args[3]), c))
                elif name == 'symlinkat':
                    W(resolve(args[1], unq(args[2]), c))
                elif name in ('unlink', 'rmdir', 'mkdir', 'truncate', 'chmod'):
                    W(resolve(None, unq(args[0]), c))
                elif name in ('unlinkat', 'mkdirat', 'fchmodat'):
                    W(resolve(args[0], unq(args[1]), c))
                elif name == 'utimensat':
                    p0 = unq(args[1]) if len(args) > 1 else None
                    if p0 is None or p0 == '': fp = fdpath(args[0]); fp and W(fp)
                    else: W(resolve(args[0], p0, c))
                elif name == 'connect':
                    # getaddrinfo's RFC 6724 sorting probes connect UDP sockets to loopback port 0 and send nothing
                    if 'AF_INET' in args[1]:
                        a = args[1]
                        local = ('htons(0)' in a) and ('"127.0.0.1"' in a or '"::1"' in a)
                        if not local: flags.add('network:' + a[:80])
            except Exception as e:
                flags.add('parse-error:%s' % name)
    return ev, flags, pids

# outputs are compared after workload/normalize.py (README contract); durations that normalise away do not block caching
try:
    sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
    import normalize as NORM
except Exception:
    NORM = None
def norm_text(cmd, out, err):
    return NORM.normalize(NORM.tool_for_cmd(cmd), (out + err).decode('utf8', 'replace'))

def ignored(p):
    return p in IGNORE_EXACT or p.startswith(IGNORE_PREFIX)

# ---------------- memo store ----------------
class Memo:
    def __init__(self):
        self.by_key, self.lock = {}, threading.Lock()
        self.path = os.path.join(ROOT, 'memo.jsonl')
        if os.path.exists(self.path):
            for line in open(self.path):
                try: e = json.loads(line); self.by_key.setdefault(e['key'], []).append(e)
                except Exception: pass
    def add(self, e):
        with self.lock:
            self.by_key.setdefault(e['key'], []).append(e)
            with open(self.path, 'a') as f: f.write(json.dumps(e) + '\n')
        if not e.get('remote'): replicate('rs', e)
    def candidates(self, key):
        return list(reversed(self.by_key.get(key, [])))[:16]
MEMO = None

# ---------------- state memo: whole-state results for commands that are never traced (full test suites) ----------------
# key = cmd + cwd + env + the session's whole upper manifest (= exact workspace state over the shared base). Same key ->
# same inputs, so the stored result (output + every upper change it made) is replayed. Concurrent identical calls are
# deduplicated: one run, N waiters.
class StateMemo:
    def __init__(self):
        self.d, self.lock = {}, threading.Lock()
        self.path = os.path.join(ROOT, 'statememo.jsonl')
        if os.path.exists(self.path):
            for line in open(self.path):
                try: e = json.loads(line); self.d[e['skey']] = e
                except Exception: pass
    def get(self, k): return self.d.get(k)
    def add(self, e):
        with self.lock:
            self.d[e['skey']] = e
            with open(self.path, 'a') as f: f.write(json.dumps(e) + '\n')
        if not e.get('remote'): replicate('st', e)
STATEMEMO = None
INFLIGHT, INF_LOCK = {}, threading.Lock()
def state_key(sess, cmd, cwd):
    return sha(json.dumps([cmd, cwd, sorted(run_env().items()), sorted(kv for kv in sess.manifest.items() if not GUARD_EXEMPT_RE.search(kv[0]))]).encode())

# ---------------- replication: every machine keeps every entry; blobs are pulled from the origin on import ----------------
import queue
PEERS_FILE = os.path.join(ROOT, 'peers.json')
REPL_Q = queue.Queue()
def peers():
    try: return json.load(open(PEERS_FILE))
    except Exception: return {}
def replicate(kind, e):
    p = peers()
    if p.get('peers'): REPL_Q.put((kind, e))
def repl_worker():
    while True:
        kind, e = REPL_Q.get()
        p = peers(); me = p.get('self')
        body = json.dumps(dict(kind=kind, entry=e, origin=me)).encode()
        for url in p.get('peers', []):
            if url == me: continue
            try:
                rq = urllib.request.Request(url.rstrip('/') + '/memo/import', data=body, method='POST',
                                            headers={'Content-Type': 'application/json', 'Authorization': 'Bearer ' + TOKEN})
                urllib.request.urlopen(rq, timeout=60).read()
                count('replication', 'sent')
            except Exception as ex:
                count('replication', 'send-error')
def entry_blobs(kind, e):
    hs = [e['out'], e['err']]
    ws = e['writes'] if kind == 'rs' else list(e['changes'].items())
    hs += [v[1:] for _, v in ws if isinstance(v, str) and v.startswith('f')]
    return hs
def import_entry(kind, e, origin):
    t0 = now_ms()
    for h in entry_blobs(kind, e):
        if os.path.exists(blob_path(h)): continue
        rq = urllib.request.Request(origin.rstrip('/') + '/blob/' + h, headers={'Authorization': 'Bearer ' + TOKEN})
        data = urllib.request.urlopen(rq, timeout=60).read()
        if sha(data) != h: raise ValueError('blob mismatch ' + h)
        put_blob(data, h)
    e['remote'] = origin
    (MEMO if kind == 'rs' else STATEMEMO).add(e)
    count('replication', 'imported-' + kind)
    with ST_LOCK: STATS['import_ms'] = STATS.get('import_ms', 0) + now_ms() - t0

RUN_ENV = None
def run_env():
    global RUN_ENV
    if RUN_ENV is None:
        out = subprocess.run(['runuser', '-u', 'user', '--', 'bash', '-lc', 'env -0'], capture_output=True).stdout
        env = dict(x.split('=', 1) for x in out.decode().split('\0') if '=' in x)
        keep = ('PATH', 'HOME', 'USER', 'LOGNAME', 'LANG', 'LC_ALL', 'NVM_DIR', 'NVM_BIN', 'NVM_INC', 'NODE_PATH', 'PNPM_HOME', 'COREPACK_HOME', 'SHELL', 'TERM', 'CI', 'TZ')
        RUN_ENV = {k: env[k] for k in keep if k in env}
    return RUN_ENV
def memo_key(cmd, cwd):
    return sha(json.dumps([cmd, cwd, sorted(run_env().items())]).encode())

# ---------------- running ----------------
import shlex
def shq(s): return shlex.quote(s)
def run_cmd(sess, cmd, cwd, mode, timeout_s, binds=(), extra_env=None, background=False, holder=None):
    """mode: plain | strace (ptrace every syscall) | seccomp (strace --seccomp-bpf, only file syscalls stop)"""
    rid = uuid.uuid4().hex[:12]
    rdir = os.path.join(ROOT, 'runs', rid); os.makedirs(rdir)
    tr = os.path.join(rdir, 'trace')
    env = dict(run_env()); env.update(extra_env or {})
    envargs = ['%s=%s' % kv for kv in env.items()]
    if mode == 'plain':
        inner = ['setpriv', '--reuid=%d' % RUN_UID, '--regid=%d' % RUN_GID, '--init-groups', 'env', '-i'] + envargs + ['bash', '-c', cmd]
    else:
        inner = ['strace', '-f', '-qq', '-y', '-s', '0', '-X', 'abbrev', '-e', 'signal=none', '-e', 'trace=' + STRACE_SET, '-o', tr,
                 '-u', 'user'] + (['--seccomp-bpf'] if mode == 'seccomp' else []) + ['env', '-i'] + envargs + ['bash', '-c', cmd]
    wd = os.path.normpath(os.path.join(WS, cwd))
    binds = list(binds)
    if os.path.exists(RWSHIM) and not getattr(QW, 'guard', None) and not any(b_ == WS + '/node_modules/.bin/eslint' for _, b_ in binds):
        binds.append((RWSHIM, WS + '/node_modules/.bin/eslint'))   # rw's eslint drop-in: certified argv answered natively, else real ESLint
    elif getattr(QW, 'guard', None) and os.path.exists(CFGSHIM) and os.path.exists(RWSHIM) and not any(b_ == WS + '/node_modules/.bin/eslint' for _, b_ in binds):
        binds.append((CFGSHIM, WS + '/node_modules/.bin/eslint'))  # cfgtest: lint certificates per config hash for guarded calls
    shimrec = shim_open(sess, rdir, binds, background)
    hide = hide_script([cmd] + list((extra_env or {}).values()), rdir, keep_root=any(a_ == SHIM for a_, _ in binds))
    # every session has its own /tmp (a real checkout per agent has one too; 10 agents writing /tmp/tc.log must not collide)
    script = 'echo 0 > /proc/self/oom_score_adj; mount --bind "$1" "$2" && mount --bind %s /tmp && ' % shq(sess.tmp) + ''.join('mount --bind %s %s && ' % (shq(a), shq(b)) for a, b in binds) + hide + 'cd "$3" && shift 3 && exec "$@"'
    argv = ['unshare', '-m', '--propagation', 'private', '--', 'sh', '-c', script, 'sh', sess.merged, WS, wd] + inner
    if background:   # shadow tracing: low CPU priority, own concurrency limit (SHADOW_SEM), does not take foreground slots
        return _run(['nice', '-n', '15'] + argv, rdir, tr, mode, timeout_s, now_ms(), holder)
    heavy = is_heavy(cmd) and shimrec is None
    light = not heavy and is_light(cmd)
    medium = not heavy and bool(TESTRUN_RE.search(unquoted(cmd)))
    tq = now_ms()
    tw = test_weight(cmd) if shimrec is None else 0
    got = []
    try:
        if heavy:
            while not HEAVY_SEM.acquire(timeout=1.0): check_cancel()
            got.append('h')
        if tw: tw = TEST_W.acquire(tw); got.append('t')
        if not light:
            while not RUN_SEM.acquire(timeout=1.0): check_cancel()
            got.append('r')
        check_cancel()
    except BaseException:
        shim_close(shimrec)
        if 'r' in got: RUN_SEM.release()
        if 't' in got: TEST_W.release(tw)
        if 'h' in got: HEAVY_SEM.release()
        raise
    t0 = now_ms()
    try: QW.ms = getattr(QW, 'ms', 0) + (t0 - tq)
    except Exception: pass
    try:
        r_ = _run(argv, rdir, tr, mode, timeout_s, t0, holder)
        if shimrec is not None: r_['shim'] = list(shimrec['hits'])
        return r_
    finally:
        shim_close(shimrec)
        if not light: RUN_SEM.release()
        if tw: TEST_W.release(tw)
        if heavy: HEAVY_SEM.release()
# admission control: at most KEEL_MAX_RUNS commands execute at once (100 concurrent prettier runs OOM-killed a 32 GB sandbox),
# and whole-suite test runners (vitest forks ~cpus workers, 10-15 GB per run) get KEEL_MAX_HEAVY slots (default 1 per 16 GB RAM).
RUN_SEM = threading.BoundedSemaphore(int(os.environ.get('KEEL_MAX_RUNS', os.cpu_count() or 4)))
def _mem_gb():
    try: return int(open('/proc/meminfo').readline().split()[1]) // (1024 * 1024)
    except Exception: return 8
# runner words only as commands: 'grep FAIL /tmp/vitest_run2.log' or 'cat vitest.config.mts' is not a test run (final race: such greps
# waited up to 203 s for the heavy slot behind a full suite)
RUNNER_W = r'(?:(?<![\w./-])|(?<=\.bin/))'
HEAVY_RE = re.compile(RUNNER_W + r'vitest(?![\w.-])|test:app|test:all|test:update|\bpnpm (run )?test(?=\s|$|;|\||&|\))|\bnpm test\b')
TARGETED_RE = re.compile(r'\.(test|spec)\.[cm]?[tj]sx?\b|(^|\s)(\S*/)?tests?/\S*')
# heavy = a WHOLE-suite test run (vitest forks ~cpus workers, GBs of RAM): limited slots. A run of named test files is not.
HEAVY_SEM = threading.BoundedSemaphore(int(os.environ.get('KEEL_MAX_HEAVY', max(1, _mem_gb() // 16))))
HEAVYISH_RE = re.compile(r'\b(pnpm|npx|node|yarn|npm|vitest|tsc|eslint|prettier|python3?|make|cargo|go|java|bash\s+\S+\.sh|sh\s+\S+\.sh)\b')
# targeted test runs (named files): ~1-2 GB each with the warm tsc drivers resident -> at most 1 per 4 GB RAM at once
TESTRUN_RE = re.compile(RUNNER_W + r'(?:vitest|jest)(?![\w.-])|test:app')
MED_SEM = threading.BoundedSemaphore(int(os.environ.get('KEEL_MAX_TESTRUNS', max(1, _mem_gb() // 4))))
# quoted text is data, not a command: grep -n '"test:app' package.json or grep -E "vitest|tsc" must not take a heavy slot
QUOTED_RE = re.compile(r"'[^']*'|\"(?:[^\"\\]|\\.)*\"")
def unquoted(cmd): return QUOTED_RE.sub("''", cmd)
# load rule: test verdicts change when test workers outnumber cores (timeouts in slow tests). Every test run reserves the
# workers it can start (whole suite / directory filter = all cores, k named files = k) from one FIFO pool of cpu_count.
class WSem:
    def __init__(s, cap): s.cap, s.base, s.used, s.cv, s.q = cap, cap, 0, threading.Condition(), collections.deque()
    def acquire(s, w):
        w = max(1, min(w, s.cap))
        with s.cv:
            t = object(); s.q.append(t)
            while s.q[0] is not t or s.used + w > s.cap:
                s.cv.wait(1.0)
                c = cur_call()
                if c is not None and c.cancelled:
                    s.q.remove(t); s.cv.notify_all(); raise Cancelled('client hung up')
            s.q.popleft(); s.used += w; s.cv.notify_all()
        return w
    def release(s, w):
        with s.cv: s.used -= w; s.cv.notify_all()
TEST_W = WSem(int(os.environ.get('KEEL_TEST_WORKERS', os.cpu_count() or 4)))
def test_weight(cmd):
    hide_dirs()
    u = unquoted(cmd)
    if not TESTRUN_RE.search(u): return 0
    n = TEST_W.cap
    if is_heavy(cmd): return n
    files = len(re.findall(r'\.(test|spec)\.[cm]?[tj]sx?\b', u))
    return min(n, files) if files else n
def is_light(cmd):
    """shell utilities and git (ls, cat, sed, grep, git ...): ms of CPU, never queued behind tool runs"""
    return not HEAVYISH_RE.search(unquoted(cmd))
def is_heavy(cmd):
    u = unquoted(cmd)
    return bool(HEAVY_RE.search(u)) and not TARGETED_RE.search(u)
# ---- isolation: nothing keel-internal is visible to the agent's command (find / must see what a real checkout sees) ----
# Inside the call's mount namespace, after the workspace + /tmp binds: a tmpfs over ROOT (sessions, base, blobs, memo, token),
# with only this call's own files moved back (its run dir; replay stubs / plans named in the command or env), and empty tmpfs
# over every other repo copy or keel tool dir in /home/user (warm/native/testd copies of the repo).
STAGE = '/run/keelstage'
RWSHIM = '/home/user/rwlint/eslint-shim'
CFGSHIM = '/home/user/cfgtest/eslint-cfg-shim'
QW = threading.local()
HOME_KEEP = set((os.environ.get('KEEL_HOME_KEEP') or '').split(',')) | {'rwlint'}
_HIDE = dict(t=0, v=[])
def hide_dirs():
    if time.time() - _HIDE['t'] > 30:
        v = []
        home = os.path.dirname(WS)
        try:
            for n in sorted(os.listdir(home)):
                p = os.path.join(home, n)
                if p == WS or n.startswith('.') or n in HOME_KEEP or n in HOME_BASE or not os.path.isdir(p) or os.path.islink(p): continue
                v.append(p)
        except OSError: pass
        # the same dirs through the sandbox's lazy-fs views (/home is /var/lib/ascii-lazy/real; retired/home is a fuse view of it)
        for p in list(v):
            n = os.path.basename(p)
            for alt in ('/var/lib/ascii-lazy/real/' + n, '/var/lib/ascii-lazy/retired/home/' + n):
                try:
                    if os.path.isdir(alt): v.append(alt)
                except OSError: pass
        _HIDE.update(t=time.time(), v=v)
        # warm's local testd runs 3 vitest forks outside keeld: leave those cores to it
        TEST_W.cap = max(1, TEST_W.base - (3 if os.path.exists('/home/user/warmtest/testd.pid') else 0))
    return _HIDE['v']
HOME_BASE = {'Desktop', 'Documents', 'Downloads', 'excalidraw', 'fc', 'mk-base.sh', 'Music', 'Pictures', 'Public', 'Templates', 'Videos'}   # keel-base image
def hide_script(texts, rdir, keep_root=False):
    if os.environ.get('KEEL_NO_HIDE'): return ''
    s = ''
    if not keep_root:
        keep = {rdir}
        for t in texts:
            for m in re.finditer(re.escape(ROOT) + r'/[^\s\'";|&)<>]+', str(t)):
                p = m.group(0)
                keep.add(p if os.path.isdir(p) else os.path.dirname(p))
        keep = sorted(k for k in keep if k.startswith(ROOT + '/') and os.path.isdir(k))
        keep = [k for k in keep if not any(k != o and k.startswith(o + '/') for o in keep)]
        s += 'mount -t tmpfs -o size=1m keelstage %s && ' % STAGE
        for i, k in enumerate(keep): s += 'mkdir %s/%d && mount --bind %s %s/%d && ' % (STAGE, i, shq(k), STAGE, i)
        s += 'mount -t tmpfs -o mode=755,size=1m keel %s && ' % shq(ROOT)
        for i, k in enumerate(keep): s += 'mkdir -p %s && mount --move %s/%d %s && ' % (shq(k), STAGE, i, shq(k))
        s += 'umount %s && ' % STAGE
    for h in hide_dirs(): s += 'mount -t tmpfs -o mode=755,size=1m keel %s && ' % shq(h)
    return s

OUT_CAP = int(os.environ.get('KEEL_OUT_CAP_MB', '64')) * 1024 * 1024
def _readcap(p):
    """a command that prints gigabytes (grep -r x ..) must not take keeld down: keep the first OUT_CAP bytes"""
    with open(p, 'rb') as f:
        b = f.read(OUT_CAP + 1)
    if len(b) > OUT_CAP:
        n = os.path.getsize(p)
        b = b[:OUT_CAP] + ('\n[keel: output cut at %d MB of %d MB]\n' % (OUT_CAP >> 20, n >> 20)).encode()
    return b
def _run(argv, rdir, tr, mode, timeout_s, t0, holder=None):
    rid = os.path.basename(rdir)
    with open(os.path.join(rdir, 'out'), 'wb') as fo, open(os.path.join(rdir, 'err'), 'wb') as fe:
        if holder is not None and holder.get('cancel'): raise RuntimeError('cancelled')
        p = subprocess.Popen(argv, stdout=fo, stderr=fe, stdin=subprocess.DEVNULL, start_new_session=True)
        if holder is not None: holder['p'] = p
        c = cur_call()
        if c is not None: c.add(p)
        timer = threading.Timer(timeout_s, lambda: os.killpg(p.pid, signal.SIGKILL))
        timer.start()
        _, status, ru = os.wait4(p.pid, 0)
        timer.cancel()
        p.returncode = os.waitstatus_to_exitcode(status)
    ms = now_ms() - t0
    out, err = _readcap(os.path.join(rdir, 'out')), _readcap(os.path.join(rdir, 'err'))
    exit_code = p.returncode if p.returncode >= 0 else 128 - p.returncode
    return dict(rid=rid, rdir=rdir, trace=tr if mode != 'plain' else None, out=out, err=err, exit=exit_code, ms=ms,
                cpu_s=ru.ru_utime + ru.ru_stime)

def build_entry(sess, pre_manifest, cmd, cwd, r):
    """turn a trace into a memo entry, or (None, reasons) if it is not safely cacheable"""
    t0 = now_ms()
    ev, flags, pids = parse_trace_offloaded(r['trace'], os.path.normpath(os.path.join(WS, cwd)))
    reasons = set(flags)
    reads, writes, written = {}, [], set()
    for op, p, kind in ev:
        if p is None: continue
        if p.startswith('/tmp/') and not p.startswith('/tmp/keel-'):
            reasons.add('tmp-io'); continue
        if ignored(p): continue
        if p.startswith('/proc/') or p == '/proc' or p.startswith('/sys/'):
            if op == 'r' and not PROC_BENIGN.match(p): reasons.add('proc-read:' + p)
            continue
        if p in ('/dev/urandom', '/dev/random'): reasons.add('random'); continue
        if op == 'w':
            if ws_rel(p) is None: reasons.add('write-outside-workspace:' + p); continue
            if p not in written: written.add(p); writes.append(p)
        else:
            if p in written: continue          # produced by this run: internal
            reads.setdefault((kind, p), True)
    # pids or time in output -> output not reproducible
    blob = r['out'] + r['err']
    for pid in pids:
        if pid >= 300 and re.search(rb'\b%d\b' % pid, blob): reasons.add('pid-in-output'); break
    normalized = False
    if TIME_RE.search(blob):
        if NORM and os.environ.get('KEEL_NORMALIZED_EQ', '1') == '1' and not TIME_RE.search(norm_text(cmd, r['out'], r['err']).encode()):
            normalized = True
        else:
            reasons.add('time-in-output')
    if reasons: return None, sorted(reasons)
    # values: reads of paths that this run later wrote need their PRE-run value
    wrels = {ws_rel(p) for p in writes}
    def pre_value(path, kind):
        rel = ws_rel(path)
        if rel is not None and (rel in wrels or any(w.startswith(rel + '/') for w in wrels) if kind == 'D' else rel in wrels):
            if kind == 'D':
                post = set(os.listdir(os.path.join(sess.merged, rel))) if os.path.isdir(os.path.join(sess.merged, rel)) else set()
                for w in wrels:
                    if os.path.dirname(w) == rel:
                        n = os.path.basename(w)
                        prev = pre_manifest.get(w) if w in pre_manifest else base_value(w, 'l')
                        if prev == '-': post.discard(n)
                        else: post.add(n)
                return 'D' + sha('\0'.join(sorted(post)).encode())
            if rel in pre_manifest: return pre_manifest[rel]
            return base_value(rel, kind)
        return sess.value(path, kind)
    rl = [[k, p, pre_value(p, k)] for (k, p) in reads]
    wl = []
    for p in writes:
        rel = ws_rel(p)
        v = observe(os.path.join(sess.merged, rel), 'l')
        if v.startswith('f'): put_blob(open(os.path.join(sess.merged, rel), 'rb').read())
        if v.startswith('o') or v.startswith('!'): return None, ['odd-write:' + p]
        wl.append([rel, v])
    out_h, err_h = put_blob(r['out']), put_blob(r['err'])
    e = dict(id=uuid.uuid4().hex[:12], key=memo_key(cmd, cwd), cmd=cmd, cwd=cwd, reads=rl, writes=wl, out=out_h, err=err_h,
             exit=r['exit'], ms=r['ms'], cpu_s=r['cpu_s'], created=time.time(), session=sess.sid, build_ms=now_ms() - t0, normalized=normalized)
    return e, []

PARSE_POOL = None
def parse_trace_offloaded(path, cwd):
    if PARSE_POOL is None: return parse_trace(path, cwd)
    t0 = now_ms()
    out = PARSE_POOL.submit(parse_trace, path, cwd).result()
    with ST_LOCK: STATS['parse_ms'] = STATS.get('parse_ms', 0) + now_ms() - t0
    return out

def check_entry(sess, e):
    for k, p, v in e['reads']:
        if sess.value(p, k) != v: return p
    return None

# ---------------- async tracing: answer the miss with an untraced run, build the memo entry on the side ----------------
SHADOW_SEM = threading.Semaphore(int(os.environ.get('KEEL_SHADOW_PAR', max(1, (os.cpu_count() or 4) // 4))))
def snapshot_upper(sess):
    rid = uuid.uuid4().hex[:10]
    sid = '__sh_' + rid
    d = os.path.join(ROOT, 'sessions', sid, 'upper')
    os.makedirs(os.path.dirname(d), exist_ok=True)
    subprocess.run(['cp', '-a', sess.upper, d], check=True)
    return sid
def shadow_trace(sid, cmd, cwd, r, timeout_s):
    with SHADOW_SEM:
        t0 = now_ms()
        try:
            s = session(sid)
            pre = dict(s.manifest)
            r2 = run_cmd(s, cmd, cwd, os.environ.get('KEEL_SHADOW_TRACER', 'seccomp'), timeout_s * 6, background=True)
            s.scan()
            e, reasons = build_entry(s, pre, cmd, cwd, r2)
            same = (r2['exit'], r2['out'], r2['err']) == (r['exit'], r['out'], r['err'])
            if e and not same and e.get('normalized'):
                same = r2['exit'] == r['exit'] and norm_text(cmd, r2['out'], r2['err']) == norm_text(cmd, r['out'], r['err'])
            if e and not same:
                e, reasons = None, ['nondeterministic: traced re-run output differs from the served run']
            if e:
                e['ms'] = r['ms']; e['cpu_s'] = r['cpu_s']; e['session'] = sid
                MEMO.add(e)
                with ST_LOCK: STATS['memo_entries'] += 1
            else:
                for x in reasons[:3]: count('uncacheable', x.split(':')[0])
            with ST_LOCK:
                STATS['shadow_traces'] = STATS.get('shadow_traces', 0) + 1
                STATS['shadow_cpu_s'] = STATS.get('shadow_cpu_s', 0) + r2['cpu_s']
                STATS['shadow_ms'] = STATS.get('shadow_ms', 0) + now_ms() - t0
            if r2.get('trace') and os.path.exists(r2['trace']) and not os.environ.get('KEEL_KEEP_TRACES'): os.remove(r2['trace'])
            shutil.rmtree(r2['rdir'], ignore_errors=True)
        except Exception:
            import traceback; traceback.print_exc()
        finally:
            drop_session(sid)

# ---------------- stats ----------------
STATS = dict(calls=0, by_how={}, wall_ms=0.0, wall_ms_saved=0.0, cpu_s=0.0, cpu_s_saved=0.0, memo_entries=0, uncacheable={},
             miss_reasons={}, router={}, replication={}, started=time.time(), bytes_in=0, guard={}, guarded=0, cancelled=0)
ST_LOCK = threading.Lock()
RECENT = []
def bump(res, saved_ms=0, saved_cpu=0):
    with ST_LOCK:
        STATS['calls'] += 1
        STATS['by_how'][res['how']] = STATS['by_how'].get(res['how'], 0) + 1
        STATS['wall_ms'] += res['ms']; STATS['wall_ms_saved'] += saved_ms
        STATS['cpu_s'] += res.get('detail', {}).get('cpu_s', 0); STATS['cpu_s_saved'] += saved_cpu
        RECENT.append(dict(t=time.time(), session=res.get('session'), cmd=res.get('cmd', '')[:80], how=res['how'], ms=round(res['ms'], 1), exit=res['exit']))
        del RECENT[:-200]
def count(name, reason):
    with ST_LOCK:
        d = STATS[name]; d[reason] = d.get(reason, 0) + 1

# ---------------- router ----------------
HANDLERS_FILE = os.path.join(ROOT, 'handlers.json')
DOWN_UNTIL = {}
# ---- config guard (red team 13:10): a session whose state touches a config file is served by the real command only ----
# warm handlers (tsc drivers, tsgo, testd workers), rw's eslint shim, pipelines, per-file lint and the memo all assume base config.
CONFIG_RE = re.compile(r'(?:^|/)(?:tsconfig[^/]*\.json|package\.json|pnpm-lock\.yaml|pnpm-workspace\.yaml|\.npmrc|vitest\.config\.[^/]+'
                       r'|vitest\.workspace\.[^/]+|vite\.config\.[^/]+|setupTests\.[^/]+|\.eslintrc[^/]*|\.eslintignore|\.prettierrc[^/]*'
                       r'|\.prettierignore|\.editorconfig|babel\.config\.[^/]+|\.babelrc[^/]*|postcss\.config\.[^/]+|\.postcssrc[^/]*|\.env[^/]*)$'
                       r'|(?:^|/)node_modules/|^\.[^/]+$')
# written by the tools themselves on every run (vitest's run-order cache, pnpm's workspace-state stamp; measured 13:25 in
# every session of the fleet): not configs, never guard
GUARD_EXEMPT_RE = re.compile(r'(?:^|/)node_modules/\.pnpm-workspace-state[^/]*\.json$|(?:^|/)node_modules/\.(?:vite|cache)(?:/|$)|(?:^|/)node_modules/\.vite/(?:vitest/)?(?:[0-9a-f]+/)?results\.json$|(?:^|/)node_modules/\.vite$|(?:^|/)node_modules/\.vite/vitest(?:/[0-9a-f]+)?$')
# ---- routing shapes: agents wrap the same tool call in 'cd <repo> &&', 'CI=true', watch-mode defaults ----
CD_RE = re.compile(r'^\s*cd\s+(?:%s/?|\./?)\s*(?:&&|;)\s*' % re.escape(WS))
ENVP_RE = re.compile(r'^(?:CI=(?:1|true)\s+)+')
WATCH_RE = re.compile(r'^(?P<pre>(?:timeout \d+[smh]? )?)(?P<tool>pnpm (?:run )?test(?::app)?|npx vitest|pnpm (?:exec )?vitest|(?:\./)?node_modules/\.bin/vitest)(?=\s|$)(?P<args>(?: (?!\d?>|\||;|&)[^\s|;&>]+)*)')
ANSI_RE = re.compile(r'\x1b\[[0-9;?]*[A-Za-z]')
def norm_cmd(cmd):
    """-> (command to route, True if a watch-mode test run was made run-once). 'cd <repo root> &&' and 'CI=true' are no-ops for
    routing (cwd is the repo root; vitest runs once either way); bare 'pnpm test' / 'npx vitest' would sit in watch mode until the
    timeout on a plain sandbox too (measured 13:43: 120 s, 'Waiting for file changes'), so they run once with --watch=false."""
    c = ENVP_RE.sub('', CD_RE.sub('', cmd, count=1), count=1)
    m = WATCH_RE.match(c)
    if not m: return c, False
    tool, a = m.group('tool'), m.group('args').split()
    if re.match(r'pnpm (?:run )?test$', tool): tool = 'pnpm test:app'
    if a and a[0] == '--': a = a[1:]
    if any(x in ('run', '--run') or x.startswith('--watch') or x in ('--ui', 'watch', 'dev', 'bench', 'list', '--coverage') or x.startswith('--coverage') for x in a):
        return (c, False) if tool == m.group('tool') else (m.group('pre') + tool + (' ' + ' '.join(a) if a else '') + c[m.end():], False)
    return m.group('pre') + tool + ' --watch=false' + (' ' + ' '.join(a) if a else '') + c[m.end():], True
CLOCK_RE = re.compile(r'\bdate\b|\s-[mca](?:min|time|newer)\b|\s-newer|\bls\b[^|;&]*?(?:\s-[a-zA-Z]*t[a-zA-Z]*\b|--sort=time)|\bstat\b|(?:^|[;&|(]\s*)watch\s')
def config_guard(sess, delta):
    if os.environ.get('KEEL_NO_GUARD'): return None
    for rel in list(delta or {}) + [r for r, v in sess.manifest.items() if v != 'd']:   # dirs: their files are listed
        rel = rel[2:] if rel.startswith('./') else rel
        if rel == '.git' or rel.startswith('.git/'): continue   # git status/add rewrite .git/index: not a tool config
        if CONFIG_RE.search(rel) and not GUARD_EXEMPT_RE.search(rel): return rel
    return None
# ---- client hang-up cancels the call: its processes are killed, its slots and the session lock are given back ----
class Cancelled(Exception): pass
class Call:
    def __init__(s): s.cancelled, s.done, s.procs, s.lk = False, False, set(), threading.Lock()
    def cancel(s):
        with s.lk:
            s.cancelled = True; ps = list(s.procs)
        for p in ps:
            try: os.killpg(p.pid, signal.SIGKILL)
            except Exception: pass
    def add(s, p):
        with s.lk:
            s.procs.add(p); dead = s.cancelled
        if dead:
            try: os.killpg(p.pid, signal.SIGKILL)
            except Exception: pass
CUR = threading.local()
def cur_call(): return getattr(CUR, 'call', None)
def check_cancel():
    c = cur_call()
    if c is not None and c.cancelled: raise Cancelled('client hung up')
def wait_ev(ev, timeout):
    """Event.wait that gives up when this call's client hangs up"""
    end = time.time() + timeout
    while not ev.wait(min(1.0, max(0.0, end - time.time()))):
        check_cancel()
        if time.time() >= end: return False
    return True
def watch_client(sock, c):
    while not c.done:
        try:
            r, _, _ = select.select([sock], [], [], 1.0)
            if r and not c.done:
                if sock.recv(1, socket.MSG_PEEK) == b'':
                    c.cancel(); return
                time.sleep(1.0)
        except (OSError, ValueError):
            if not c.done: c.cancel()
            return
def handlers():
    try: return json.load(open(HANDLERS_FILE))
    except Exception: return []
BUSY = {}
class Declined(Exception): pass
def _hname(h): return h.get('name', h['url'])
def _call_handler(h, body):
    name = _hname(h)
    with ST_LOCK: BUSY[name] = BUSY.get(name, 0) + 1
    try:
        rq = urllib.request.Request(h['url'].rstrip('/') + '/run', data=body, method='POST',
                                    headers={'Content-Type': 'application/json', 'Authorization': 'Bearer ' + h.get('token', TOKEN)})
        try:
            res = json.loads(urllib.request.urlopen(rq, timeout=h.get('timeout_s', 600)).read())
        except urllib.error.HTTPError as he:
            if he.code == 422: raise Declined(he.read()[:200].decode('utf8', 'replace'))
            raise
        if 'exit' not in res or 'stdout' not in res: raise ValueError('bad handler response: ' + str(res)[:200])
        return res
    finally:
        with ST_LOCK: BUSY[name] -= 1
def route(req, sess, timeout_s=600, cfg=False):
    # cfgtc-config-aware / config_ok: handlers flagged config_aware (cfgtc memo-cfg-tsc) or config_ok (cfgtest memo-cfg-test) serve
    # ONLY calls stopped by the config guard (cfg=True), keyed by the session's config hash; every other handler only unguarded ones
    """handlers matching the command: pick a free one (least busy). hedge_ms set: if the handler has not answered after
    hedge_ms (or every matching handler is busy), start the plain local run too; the first to finish is served, a losing
    local run is killed (a losing handler call finishes in the background)."""
    hs = [h for h in handlers() if re.search(h['pattern'], req['cmd']) and bool(h.get('config_aware') or h.get('config_ok')) == cfg]
    if not hs: return None, None
    up = [h for h in hs if DOWN_UNTIL.get(_hname(h), 0) <= time.time()]
    if not up:
        count('router', 'all-down'); return None, ','.join(_hname(h) for h in hs) + ' marked down'
    h = min(up, key=lambda x: BUSY.get(_hname(x), 0))
    name = _hname(h); all_busy = BUSY.get(name, 0) > 0
    t0 = now_ms()
    # the handler starts from base: send the session's whole state (every file in upper), not just this call's delta
    full = {}
    for rel, v in sess.manifest.items():
        if v == 'd' or GUARD_EXEMPT_RE.search(rel) or (SHIMS_ON and (rel == '.git' or rel.startswith('.git/'))): continue
        if v == '-': full[rel] = None
        elif v.startswith('f'): full[rel] = v[1:]
        else: return None, name + ': session has a symlink/special file, not routable'
    body = json.dumps(dict(tool=h['tool'], argv=h.get('argv', req['cmd'].split()[2:]), cmd=req['cmd'], cwd=req.get('cwd', '.'), delta=full,
                           blob_url=h.get('blob_url') or (os.environ.get('KEEL_PUBLIC_URL') or 'http://localhost:%d' % PORT) + '/blob/', session=sess.sid)).encode()
    q = queue.Queue(); call_ = cur_call()
    def qget(timeout=None):
        end = None if timeout is None else time.time() + timeout
        while True:
            try: return q.get(timeout=1.0 if end is None else max(0.0, min(1.0, end - time.time())))
            except queue.Empty:
                check_cancel()
                if end is not None and time.time() >= end: raise
    def warm():
        CUR.call = call_
        try: q.put(('warm', _call_handler(h, body)))
        except Declined as ex:
            count('router', name + ':declined'); q.put(('warm_err', ex))
        except Exception as ex:
            DOWN_UNTIL[name] = time.time() + 30; count('router', name + ':error'); q.put(('warm_err', ex))
    hedge = h.get('hedge_ms'); alt_won = False
    if hedge is None or not all_busy:
        threading.Thread(target=warm, daemon=True).start()
    if hedge is None:
        kind, v = qget()
        if kind == 'warm_err': return None, '%s: %s' % (name, str(v)[:200])
    else:
        holder = {}; alt_won = False
        def cold():
            CUR.call = call_
            alt = next((x for x in handlers() if h.get('hedge_to') and _hname(x) == h['hedge_to'] and DOWN_UNTIL.get(_hname(x), 0) <= time.time()), None)
            if alt is not None:   # hedge partner (e.g. native tsgo) instead of the local cold run; it declines -> cold run
                try:
                    b2 = json.loads(body); b2['tool'] = alt['tool']; b2['argv'] = alt.get('argv', b2['argv'])
                    q.put(('alt', (alt, _call_handler(alt, json.dumps(b2).encode())))); return
                except Declined: count('router', _hname(alt) + ':declined')
                except Exception: DOWN_UNTIL[_hname(alt)] = time.time() + 30; count('router', _hname(alt) + ':error')
            if getattr(call_, 'noshim', False):
                q.put(('cold_err', RuntimeError('shim call: the real tool runs inside the call'))); return
            try: q.put(('cold', run_cmd(sess, req['cmd'], req.get('cwd', '.') or '.', 'plain', timeout_s, holder=holder)))
            except Exception as ex: q.put(('cold_err', ex))
        cold_started = False
        if all_busy:
            count('router', name + ':busy->cold'); threading.Thread(target=cold, daemon=True).start(); cold_started = True
        errs = []
        while True:
            try: kind, v = qget(timeout=None if cold_started else hedge / 1000.0)
            except queue.Empty:
                count('router', name + ':hedged'); threading.Thread(target=cold, daemon=True).start(); cold_started = True; continue
            if kind == 'warm':
                if cold_started:
                    holder['cancel'] = True
                    p = holder.get('p')
                    if p is not None:
                        try: os.killpg(p.pid, signal.SIGKILL)
                        except Exception: pass
                break
            if kind == 'alt':
                h, v = v; name = _hname(h); alt_won = True; break
            if kind == 'cold':
                r = v; shutil.rmtree(r['rdir'], ignore_errors=True); sess.scan()
                count('router', name + ':cold-won')
                return dict(exit=r['exit'], stdout=r['out'].decode('utf8', 'replace'), stderr=r['err'].decode('utf8', 'replace'), how='cold',
                            detail=dict(hedge='local run won after %.0f ms (handler %s still busy)' % (now_ms() - t0, name), cpu_s=round(r['cpu_s'], 3), run_ms=round(r['ms'], 1))), None
            errs.append(str(v)[:200])
            if isinstance(v, Declined) and not cold_started: return None, name + ' declined: ' + str(v)[:150]
            if kind == 'warm_err' and not cold_started:
                threading.Thread(target=cold, daemon=True).start(); cold_started = True; continue
            if len(errs) >= 2 or kind == 'cold_err': return None, '; '.join(errs)
    res = v
    if 'FORCE_COLOR' not in req['cmd'] and '--color' not in req['cmd']:   # a real tool writing to a pipe prints no colours
        for k_ in ('stdout', 'stderr'):
            if isinstance(res.get(k_), str) and '\x1b[' in res[k_]: res[k_] = ANSI_RE.sub('', res[k_])
    res.setdefault('how', h.get('how', 'warm-clone'))
    res.setdefault('detail', {})['handler'] = name
    res['detail']['handler_ms'] = now_ms() - t0
    if hedge is not None and cold_started: res['detail']['hedge'] = 'hedge partner won' if alt_won else 'handler won; local run killed'
    count('router', name + ':ok')
    return res, None

# ---------------- per-file lint units ----------------
sys.path.insert(0, HERE)
import lintsplit
LINT = dict(graph=None, base=os.path.join(ROOT, 'lint', 'base.json'), ref=None, state='idle', build_ms=None)
LINT_CMD = 'pnpm test:code'
SHIM = os.path.join(ROOT, 'eslint-shim.sh')
def lint_binds(): return [(SHIM, WS + '/node_modules/.bin/eslint')]
def lint_build():
    try:
        LINT['state'] = 'building'
        t0 = now_ms()
        LINT['graph'] = lintsplit.Graph(BASE)
        LINT['graph_ms'] = now_ms() - t0
        if not os.path.exists(LINT['base']):
            os.makedirs(os.path.dirname(LINT['base']), exist_ok=True)
            s = session('__lintbase__')
            tmp = os.path.join(ROOT, 'tmp', 'keel-lintbase-%s.json' % uuid.uuid4().hex[:8])
            r = run_cmd(s, LINT_CMD, '.', 'plain', 1800, binds=lint_binds(), extra_env={'KEEL_LINT_MODE': 'build', 'KEEL_LINT_OUT': tmp})
            json.dump(dict(exit=r['exit'], out=put_blob(r['out']), err=put_blob(r['err']), ms=r['ms'], cpu_s=r['cpu_s']), open(LINT['base'] + '.ref', 'w'))
            if r['exit'] not in (0, 1) or not os.path.exists(tmp): raise RuntimeError('lint base run failed: exit %s %s' % (r['exit'], r['err'][-300:]))
            shutil.move(tmp, LINT['base']); os.chmod(LINT['base'], 0o644)
        LINT['ref'] = json.load(open(LINT['base'] + '.ref'))
        LINT['build_ms'] = now_ms() - t0
        LINT['state'] = 'ready'
    except Exception as e:
        import traceback; traceback.print_exc()
        LINT['state'] = 'error: ' + repr(e)[:200]

def lint_try(sess, req, timeout_s, t0, merged=False):
    if os.path.exists(RWSHIM): return None, None     # rw's shim is bound into every run: the plain run is the fast path
    if req['cmd'].strip() != LINT_CMD or (req.get('cwd') or '.') not in ('.', './', '') or LINT['state'] != 'ready':
        return None, None
    g = LINT['graph']
    changed, why = lintsplit.session_delta(sess.manifest, base_value, g)
    if why: return None, why
    texts = {rel: open(os.path.join(sess.merged, rel), errors='replace').read() for rel in changed}
    relint = sorted(WS + '/' + r for r in g.plan(texts))
    rid = uuid.uuid4().hex[:12]
    plan = os.path.join(ROOT, 'tmp', 'keel-lintplan-%s.json' % rid); stats_f = os.path.join(ROOT, 'tmp', 'keel-lintstats-%s.json' % rid)
    json.dump(dict(base=LINT['base'], relint=relint), open(plan, 'w')); os.chmod(plan, 0o644)
    r = run_cmd(sess, LINT_CMD + (' 2>&1' if merged else ''), '.', 'plain', timeout_s, binds=lint_binds(), extra_env={'KEEL_LINT_PLAN': plan, 'KEEL_LINT_STATS': stats_f})
    sess.scan()
    st = {}
    try: st = json.load(open(stats_f)); os.remove(stats_f)
    except Exception: pass
    os.remove(plan)
    shutil.rmtree(r['rdir'], ignore_errors=True)
    res = dict(exit=r['exit'], stdout=r['out'].decode('utf8', 'replace'), stderr=r['err'].decode('utf8', 'replace'), how='memo-file',
               ms=now_ms() - t0, detail=dict(changed=len(changed), relinted=st.get('relinted', len(relint)), files=st.get('total'),
                                             cpu_s=round(r['cpu_s'], 3), full_run_ms=round(LINT['ref']['ms']), relint_sample=[x[len(WS)+1:] for x in relint[:5]]))
    return res, None

# ---------------- pipelines: serve the heavy tool inside a real agent command ----------------
# Agents wrap tools: 'timeout 900 npx tsc 2>&1 | tail -20; echo ...', 'pnpm test:typecheck >/tmp/tc.log 2>&1', 'npx vitest run | tail'.
# Find ONE known tool invocation in the shell text, get its result the fast way (warm handler / per-file lint / state memo /
# dedupe), then run the agent's command for real with that invocation replaced by a stub that prints the same bytes and exits
# with the same code. Everything around it (tail, grep, redirects to /tmp, echo) runs for real in the session.
SEG_RE = re.compile(r'(?P<pre>(?:^|[;&|(]|\btimeout\s+\d+[smh]?)\s*)(?P<seg>pnpm (?:run )?test:typecheck|(?:npx |pnpm (?:exec )?|node_modules/\.bin/)tsc(?: --noEmit)?|pnpm (?:run )?test:code'
                    r'|(?:npx |pnpm (?:exec )?|node_modules/\.bin/)vitest(?: run| --watch=false| --run)*|(?:pnpm|yarn) (?:run )?test:app(?: --watch=false| --run)+)'
                    r'(?=\s*(?:$|[;&|)]|\d?>))')
MERGED_RE = re.compile(r'^\s*(?:>\s*\S+\s+)?2>&1')
def _unframe_pnpm(out, exit):
    tail = '[ELIFECYCLE] Command failed with exit code %d.\n' % exit
    return out[:-len(tail)] if exit and out.endswith(tail) else out
def pipe_try(sess, req, timeout_s, t0, detail):
    cmd = req['cmd']; cwd = req.get('cwd', '.') or '.'
    if cwd not in ('.', './', ''): return None
    ms = list(SEG_RE.finditer(cmd))
    if len(ms) != 1: return None
    m = ms[0]; seg = m.group('seg')
    merged = bool(MERGED_RE.match(cmd[m.end():]))
    if 'tsc' in seg or 'typecheck' in seg: kind, canon = 'tc', 'pnpm test:typecheck'
    elif 'test:code' in seg: kind, canon = 'lint', LINT_CMD
    else: kind, canon = 'test', seg
    if cmd.strip() == canon: return None     # exact command: the normal path serves it
    if kind == 'lint' and os.path.exists(RWSHIM): return None   # the agent's command runs for real with rw's eslint shim bound
    if kind in ('test', 'lint') and not merged: return None   # stdout/stderr interleaving unknown: run the real thing
    inner, how = None, None
    if kind == 'tc':
        res, why = route(dict(req, cmd=canon, cwd='.'), sess, timeout_s)
        if res is not None: inner, how = (res['exit'], res['stdout'], res['stderr']), res['how']; detail['handler'] = res.get('detail', {}).get('handler')
        elif why: detail['router_fallback'] = why
    if kind == 'test':
        res, why = route(dict(req, cmd=seg + (' 2>&1' if merged else ''), cwd='.'), sess, timeout_s)
        if res is not None: inner, how = (res['exit'], res['stdout'], res['stderr']), res['how']; detail['handler'] = res.get('detail', {}).get('handler')
        elif why: detail['router_fallback'] = why
    if kind == 'lint':
        # eslint writes its summary to stderr AFTER its report: keep the real interleaving when the agent merges the streams
        res, why = lint_try(sess, dict(req, cmd=canon, cwd='.'), timeout_s, now_ms(), merged=merged)
        if res is not None: inner, how = (res['exit'], res['stdout'], res['stderr']), res['how']; detail['relinted'] = res['detail'].get('relinted')
        elif why: detail['lintsplit_fallback'] = why
    if inner is None:
        icmd = canon + (' 2>&1' if merged else '')
        r, how = state_run(sess, icmd, '.', timeout_s, detail)
        inner = (r['exit'], r['out'].decode('utf8', 'replace'), r['err'].decode('utf8', 'replace'))
    exit_, out, err = inner
    if kind == 'tc' and 'test:typecheck' not in seg:
        # npx tsc = the bare tool: drop pnpm's frame ('$ tsc' on stderr, ELIFECYCLE line on stdout)
        out = _unframe_pnpm(out, exit_); err = err[len('$ tsc\n'):] if err.startswith('$ tsc\n') else err
        if merged and out.startswith('$ tsc\n'): out = out[len('$ tsc\n'):]
    rid = uuid.uuid4().hex[:12]; rd = os.path.join(ROOT, 'replay', rid); os.makedirs(rd)
    with open(rd + '/out', 'wb') as f: f.write(out.encode())
    with open(rd + '/err', 'wb') as f: f.write(err.encode())
    with open(rd + '/r.sh', 'w') as f: f.write('cat %s/err >&2; cat %s/out; exit %d\n' % (rd, rd, exit_))
    for x in ('out', 'err', 'r.sh'): os.chmod(os.path.join(rd, x), 0o644)
    os.chmod(rd, 0o755)
    newcmd = cmd[:m.start('seg')] + 'sh ' + rd + '/r.sh' + cmd[m.end('seg'):]
    r = run_cmd(sess, newcmd, cwd, 'plain', timeout_s)
    sess.scan(); shutil.rmtree(r['rdir'], ignore_errors=True); shutil.rmtree(rd, ignore_errors=True)
    detail.update(pipe=seg, inner_exit=exit_, outer_ms=round(r['ms'], 1), merged=merged)
    res = dict(exit=r['exit'], stdout=r['out'].decode('utf8', 'replace'), stderr=r['err'].decode('utf8', 'replace'), how=how, ms=now_ms() - t0, detail=detail)
    res['session'], res['cmd'] = sess.sid, cmd
    bump(res)
    return res

def state_run(sess, cmd, cwd, timeout_s, detail):
    """run cmd in sess, through the state memo (+ dedupe of identical in-flight calls). -> (r dict with out/err bytes, how)"""
    skey = state_key(sess, cmd, cwd)
    leader = False
    with INF_LOCK:
        fl = INFLIGHT.get(skey)
        if fl is None and STATEMEMO.get(skey) is None:
            fl = INFLIGHT[skey] = dict(ev=threading.Event(), n=0); leader = True
    if fl is not None and not leader:
        tw = now_ms(); wait_ev(fl['ev'], timeout_s + 120); detail['dedupe_wait_ms'] = round(now_ms() - tw)
    e = STATEMEMO.get(skey)
    if e is not None:
        for rel, v in sorted(e['changes'].items(), key=lambda kv: (kv[1] == '-', kv[0])): sess.write_path(rel, v)
        if e['changes']: sess.scan()
        detail.update(entry=e['id'], from_session=e['session'], orig_ms=round(e['ms'], 1), replayed_writes=len(e['changes']), remote=e.get('remote'))
        return dict(exit=e['exit'], out=get_blob(e['out']), err=get_blob(e['err'])), ('dedupe' if 'dedupe_wait_ms' in detail else 'memo-state')
    try:
        pre = dict(sess.manifest)
        r = run_cmd(sess, cmd, cwd, 'plain', timeout_s)
        sess.scan(); shutil.rmtree(r['rdir'], ignore_errors=True)
        detail.update(cpu_s=round(r['cpu_s'], 3), run_ms=round(r['ms'], 1))
        if leader and r['exit'] < 128:
            post = sess.manifest
            changes = {rel: v for rel, v in post.items() if pre.get(rel) != v}
            if all(rel in post for rel in pre) and not any(v.startswith('o') for v in changes.values()):
                STATEMEMO.add(dict(id=uuid.uuid4().hex[:12], skey=skey, cmd=cmd, cwd=cwd, changes=changes, out=put_blob(r['out']), err=put_blob(r['err']),
                                   exit=r['exit'], ms=r['ms'], cpu_s=r['cpu_s'], created=time.time(), session=sess.sid))
        return r, 'cold'
    finally:
        if leader:
            with INF_LOCK: fl = INFLIGHT.pop(skey, None)
            if fl: fl['ev'].set()

# ---------------- tool shims (shim/): the agent's shell line runs for real, only the tool binaries are drop-ins ----------------
# KEEL_SHIMS=1: every run binds ROOT/shims/* over node_modules/.bin/{vitest,tsc} (map.json, written by shim/install.py) and a
# per-call token file over /run/keel-call. The drop-in POSTs {tool, argv, cwd, merged, env} to /shim with that token; keeld
# rescans the session (the workspace as of NOW, with files the line wrote before it reached the tool) and asks the same warm
# handlers route() uses. 422 / error / timeout -> the drop-in runs the original pnpm launcher (the real tool) in the call.
SHIMS_ON = os.environ.get('KEEL_SHIMS') == '1'
SHIM_DIR = os.path.join(ROOT, 'shims'); SHIM_CALLFILE = '/run/keel-call'
SHIMCALLS, SHIM_LOCK, _SHIM_MAP = {}, threading.Lock(), dict(sig=None, v=[])
def shim_binds():
    p = os.path.join(SHIM_DIR, 'map.json')
    try:
        st = os.stat(p); sig = (st.st_mtime_ns, st.st_size)
        if _SHIM_MAP['sig'] != sig: _SHIM_MAP.update(sig=sig, v=[(a, b) for a, b in json.load(open(p))])
    except Exception: return []
    return _SHIM_MAP['v']
def shim_open(sess, rdir, binds, background):
    """-> the call's record (token, hits) after adding its binds, or None when this run uses the real tools"""
    if not SHIMS_ON or background or getattr(QW, 'guard', None) or getattr(QW, 'noshim', False) or getattr(cur_call(), 'noshim', False): return None
    sb = [(a, b) for a, b in shim_binds() if os.path.isfile(os.path.join(sess.merged, b)) and not os.path.islink(os.path.join(sess.merged, b))]
    if not sb or not os.path.exists(SHIM_CALLFILE): return None
    tok = uuid.uuid4().hex + uuid.uuid4().hex
    cf = os.path.join(rdir, 'call')
    with open(cf, 'w') as f: f.write('%s\nhttp://127.0.0.1:%d/shim\n' % (tok, PORT))
    os.chmod(cf, 0o644)
    binds.append((cf, SHIM_CALLFILE))
    binds.extend((a, WS + '/' + b) for a, b in sb)
    rec = dict(tok=tok, sess=sess, rdir=rdir, hits=[], lock=threading.Lock(), held=None, closed=False)
    with SHIM_LOCK: SHIMCALLS[tok] = rec
    return rec
def _shim_release(held):
    for k, w in held:
        if k == 'h': HEAVY_SEM.release()
        else: TEST_W.release(w)
    del held[:]
def shim_close(rec):
    if rec is None: return
    with SHIM_LOCK:
        SHIMCALLS.pop(rec['tok'], None); rec['closed'] = True
        if rec['held']: _shim_release(rec['held'])
def shim_admit(rec, tool, argv):
    """a declined vitest runs for real inside the call: it takes the slots a cold test line takes (whole suite: a heavy slot +
    every test worker; named files: one worker each), once per call, given back when the call ends"""
    if tool != 'vitest': return
    with SHIM_LOCK:
        if rec['held'] is not None or rec['closed']: return
        rec['held'] = []
    line = 'vitest ' + ' '.join(argv); got = []
    try:
        if is_heavy(line):
            while not HEAVY_SEM.acquire(timeout=1.0): check_cancel()
            got.append(('h', 0))
        got.append(('t', TEST_W.acquire(test_weight(line))))
    finally:
        with SHIM_LOCK:
            if rec['closed']: _shim_release(got)
            else: rec['held'].extend(got)
def shim_serve(hd, body):
    rec = SHIMCALLS.get(hd.get('X-Keel-Call') or '')
    if rec is None: return 404, 'unknown call'
    tool = hd.get('X-Keel-Tool') or ''; n = int(hd.get('X-Keel-Argc') or 0)
    parts = body.split(b'\0'); argv = [x.decode('utf8', 'replace') for x in parts[:n]]
    cwd = hd.get('X-Keel-Cwd') or ''; merged = hd.get('X-Keel-Merged') == '1'
    sess = rec['sess']; t0 = now_ms()
    hit = dict(tool=tool, argv=argv[:16], merged=merged)
    def done(code, text, **kw):
        hit.update(kw); hit['ms'] = round(now_ms() - t0, 1)
        with SHIM_LOCK: rec['hits'].append(hit)
        return code, text
    def decline(why):
        count('router', 'shim-%s:real' % tool)
        try: shim_admit(rec, tool, argv)
        except Cancelled: pass
        return done(422, why, how='real', why=str(why)[:200])
    if len(parts) < n + 1: return decline('argv')
    if os.path.normpath(cwd) != WS: return decline('cwd ' + cwd)
    if hd.get('X-Keel-Env'): return decline('environment changes the tool output: ' + hd.get('X-Keel-Env'))
    with rec['lock']:
        sess.scan()
        g = config_guard(sess, None)
        dpaths = sorted(rel for rel, v in sess.manifest.items() if v != 'd' and not GUARD_EXEMPT_RE.search(rel) and not rel.startswith('.git/'))
    hit['delta_n'] = len(dpaths); hit['delta'] = dpaths[:8]
    if g: return decline('config guard: ' + g)
    ci = hd.get('X-Keel-Ci') or ''
    if ci not in ('', '=true', '=1'): return decline('CI value')
    if tool == 'tsc':
        if argv not in ([], ['--noEmit']): return decline('tsc argv')
        line = 'pnpm test:typecheck'
    elif tool == 'vitest':
        line = ('CI=true ' if ci else '') + 'npx vitest' + ''.join(' ' + shq(a) for a in argv) + (' 2>&1' if merged else '')
    else: return decline('tool')
    res, why = route(dict(session=sess.sid, cmd=line, cwd='.'), sess, 600)
    if res is None: return decline(why or 'no handler')
    out, err, x = res.get('stdout') or '', res.get('stderr') or '', int(res['exit'])
    if tool == 'tsc':   # the handler answers 'pnpm test:typecheck': drop pnpm's frame, the real pnpm around the drop-in prints it
        out = _unframe_pnpm(out, x); err = err[len('$ tsc\n'):] if err.startswith('$ tsc\n') else err
        if out.startswith('$ tsc\n'): out = out[len('$ tsc\n'):]
    p = os.path.join(rec['rdir'], 'shim-' + uuid.uuid4().hex[:10])
    for suf, txt in (('.out', out), ('.err', err)):
        with open(p + suf, 'wb') as f: f.write(txt.encode('utf8', 'replace'))
        os.chmod(p + suf, 0o644)
    d = res.get('detail') or {}
    count('router', 'shim-%s:ok' % tool)
    return done(200, '%d %s\n' % (x, p), how=res.get('how'), exit=x, handler=d.get('handler'), handler_ms=round(d.get('handler_ms') or 0, 1),
                info={k: v for k, v in d.items() if k not in ('handler', 'handler_ms') and isinstance(v, (int, float, str, bool))})
def shim_http(h):
    if (h.headers.get('X-Keel-Call') or '') not in SHIMCALLS:      # no body is read for an unknown token
        h.close_connection = True; h.send_response(404); h.send_header('Content-Length', '0'); h.end_headers(); return
    body = h.body()
    c = CUR.call = Call(); c.noshim = True
    threading.Thread(target=watch_client, args=(h.connection, c), daemon=True).start()
    try: code, text = shim_serve(h.headers, body)
    except Cancelled:
        h.close_connection = True; return
    except Exception as ex:
        import traceback; traceback.print_exc(); code, text = 500, repr(ex)
    finally: c.done = True; CUR.call = None
    b = text.encode()
    h.send_response(code); h.send_header('Content-Type', 'text/plain'); h.send_header('Content-Length', str(len(b))); h.end_headers(); h.wfile.write(b)
def shim_how(r, detail, how):
    hits = r.get('shim') or []
    if not hits: return how
    detail['shim'] = hits
    served = [x for x in hits if x.get('how') != 'real']
    return served[-1]['how'] if served else how

# ---------------- exec ----------------
def do_exec(req):
    QW.ms = 0; QW.guard = None
    res = _do_exec(req)
    try:
        d = res.setdefault('detail', {})
        d['queue_ms'] = round(QW.ms + d.get('dedupe_wait_ms', 0), 1)
        if d.get('run_ms') is not None: d['run_s'] = round(d['run_ms'] / 1000, 3)
    except Exception: pass
    return res
def _do_exec(req):
    t0 = now_ms()
    sess = session(req['session'])
    cmd, cwd = req['cmd'], req.get('cwd', '.') or '.'
    mode = req.get('mode', 'auto')     # auto | cold | strace | seccomp | memo-only
    timeout_s = float(req.get('timeout_s', 600))
    tl = now_ms()
    while not sess.lock.acquire(timeout=1.0): check_cancel()
    try:
        return _do_exec_locked(req, sess, cmd, cwd, mode, timeout_s, t0, tl)
    finally: sess.lock.release()
def _do_exec_locked(req, sess, cmd, cwd, mode, timeout_s, t0, tl):
    if True:
        QW.ms = getattr(QW, 'ms', 0) + (now_ms() - tl)
        check_cancel()
        sess.apply_delta(req.get('delta') or {})
        detail = {}
        g = config_guard(sess, req.get('delta'))
        if g:
            QW.guard = g; detail['guard'] = g
            count('guard', g.rsplit('/', 1)[-1] if '/node_modules/' not in '/' + g else 'node_modules/')
            with ST_LOCK: STATS['guarded'] += 1
        rcmd, watchfix = norm_cmd(cmd)
        if watchfix:
            detail['rewrote'] = rcmd; cmd = rcmd; req = dict(req, cmd=rcmd)
        rreq = dict(req, cmd=rcmd)
        if g:
            # a config-hash handler may serve the session's NEW config; it declines what it cannot serve -> the real command cold
            if mode == 'auto' and any((h_.get('config_aware') or h_.get('config_ok')) and re.search(h_['pattern'], rcmd) for h_ in handlers()):
                res, why = route(rreq, sess, timeout_s, cfg=True)
                if res is not None:
                    res['ms'] = now_ms() - t0; res['session'], res['cmd'] = sess.sid, cmd
                    res.setdefault('detail', {})['guard'] = g; count('guard', 'config-aware-served')
                    bump(res); return res
                if why: detail['router_fallback'] = why
            mode = 'cold'
        key = memo_key(cmd, cwd)
        if mode == 'auto' and CLOCK_RE.search(cmd):   # output depends on the clock or file times: never from a memo
            detail['clock'] = True
        if mode in ('auto', 'memo-only') and not detail.get('clock'):
            tc = now_ms(); checked = 0
            for e in MEMO.candidates(key):
                checked += 1
                bad = check_entry(sess, e)
                if bad is None:
                    for rel, v in e['writes']: sess.write_path(rel, v)
                    if e['writes']: sess.scan()
                    res = dict(exit=e['exit'], stdout=get_blob(e['out']).decode('utf8', 'replace'), stderr=get_blob(e['err']).decode('utf8', 'replace'),
                               how='memo', detail=dict(entry=e['id'], equal_after_normalize=bool(e.get('normalized')), from_session=e['session'], reads_checked=len(e['reads']),
                                                       check_ms=round(now_ms() - tc, 2), orig_ms=round(e['ms'], 1), replayed_writes=len(e['writes'])))
                    res['ms'] = now_ms() - t0
                    res['session'], res['cmd'] = sess.sid, cmd
                    bump(res, saved_ms=max(0, e['ms'] - res['ms']), saved_cpu=e.get('cpu_s', 0))
                    return res
                detail.setdefault('miss_on', []).append(bad)
            detail['memo_candidates'] = checked
            detail['check_ms'] = round(now_ms() - tc, 2)
            if mode == 'memo-only':
                return dict(exit=-1, stdout='', stderr='', how='miss', ms=now_ms() - t0, detail=detail)
        if mode == 'auto' and not SHIMS_ON:
            res, why = route(rreq, sess, timeout_s)
            if res is not None:
                res['ms'] = now_ms() - t0; res['session'], res['cmd'] = sess.sid, cmd
                bump(res); return res
            if why: detail['router_fallback'] = why
        if mode == 'auto' and not SHIMS_ON and not os.environ.get('KEEL_NO_PIPE'):
            res = pipe_try(sess, rreq, timeout_s, t0, detail)
            if res is not None: return res
        if mode == 'auto' and not SHIMS_ON:
            res, why = lint_try(sess, req, timeout_s, t0)
            if res is not None:
                res['session'], res['cmd'] = sess.sid, cmd
                bump(res, saved_ms=max(0, LINT['ref']['ms'] - res['ms']), saved_cpu=max(0, LINT['ref']['cpu_s'] - res['detail']['cpu_s']))
                return res
            if why: detail['lintsplit_fallback'] = why
        skey = None
        if mode == 'auto' and not SHIMS_ON and is_heavy(cmd) and not detail.get('clock') and not os.environ.get('KEEL_NO_STATEMEMO'):
            skey = state_key(sess, cmd, cwd)
            leader = False
            with INF_LOCK:
                fl = INFLIGHT.get(skey)
                if fl is None and STATEMEMO.get(skey) is None:
                    fl = INFLIGHT[skey] = dict(ev=threading.Event(), n=0); leader = True
            if fl is not None and not leader:
                fl['n'] += 1; tw = now_ms()
                wait_ev(fl['ev'], timeout_s + 120)
                detail['dedupe_wait_ms'] = round(now_ms() - tw)
            e = STATEMEMO.get(skey)
            if e is not None:
                for rel, v in sorted(e['changes'].items(), key=lambda kv: (kv[1] == '-', kv[0])): sess.write_path(rel, v)
                if e['changes']: sess.scan()
                how = 'dedupe' if 'dedupe_wait_ms' in detail else 'memo-state'
                detail.update(entry=e['id'], from_session=e['session'], orig_ms=round(e['ms'], 1), replayed_writes=len(e['changes']), remote=e.get('remote'))
                res = dict(exit=e['exit'], stdout=get_blob(e['out']).decode('utf8', 'replace'), stderr=get_blob(e['err']).decode('utf8', 'replace'), how=how, detail=detail)
                res['ms'] = now_ms() - t0; res['session'], res['cmd'] = sess.sid, cmd
                bump(res, saved_ms=max(0, e['ms'] - res['ms']), saved_cpu=e.get('cpu_s', 0))
                return res
            if not leader: skey = None
        try:
            return _exec_run(sess, req, cmd, cwd, mode, timeout_s, detail, t0, skey)
        finally:
            if skey is not None:
                with INF_LOCK: fl = INFLIGHT.pop(skey, None)
                if fl: fl['ev'].set()

def _exec_run(sess, req, cmd, cwd, mode, timeout_s, detail, t0, skey):
    if True:
        run_mode = {'auto': os.environ.get('KEEL_TRACER', 'async'), 'cold': 'plain'}.get(mode, mode)
        QW.noshim = mode == 'cold'
        pre = dict(sess.manifest)
        if detail.get('clock') and run_mode != 'plain': run_mode = 'plain'; detail['trace'] = 'skipped: clock/file-time command'
        if run_mode == 'async' and is_heavy(cmd) and not os.environ.get('KEEL_TRACE_HEAVY'):
            run_mode = 'plain'; detail['trace'] = 'skipped: whole-suite test runner (memory; reads everything, rarely hits)'
        if run_mode == 'async':
            sid = snapshot_upper(sess)
            r = run_cmd(sess, cmd, cwd, 'plain', timeout_s)
            if r.get('shim'):
                shutil.rmtree(os.path.join(ROOT, 'sessions', sid), ignore_errors=True); detail['trace'] = 'skipped: a tool shim was called'
            else:
                threading.Thread(target=shadow_trace, args=(sid, cmd, cwd, r, timeout_s), daemon=True).start()
                detail['trace'] = 'async'
            run_mode = 'plain'
        else:
            r = run_cmd(sess, cmd, cwd, run_mode, timeout_s)
        sess.scan()
        detail.update(cpu_s=round(r['cpu_s'], 3), run_ms=round(r['ms'], 1), tracer=run_mode)
        if skey is not None and r['exit'] < 128:
            post = sess.manifest
            changes = {rel: v for rel, v in post.items() if pre.get(rel) != v}
            if all(rel in post for rel in pre) and not any(v.startswith('o') for v in changes.values()):
                STATEMEMO.add(dict(id=uuid.uuid4().hex[:12], skey=skey, cmd=cmd, cwd=cwd, changes=changes, out=put_blob(r['out']), err=put_blob(r['err']),
                                   exit=r['exit'], ms=r['ms'], cpu_s=r['cpu_s'], created=time.time(), session=sess.sid))
                detail['state_stored'] = True
        if r['trace'] and not r.get('shim'):
            e, reasons = build_entry(sess, pre, cmd, cwd, r)
            if e:
                MEMO.add(e); detail.update(memo_stored=e['id'], reads=len(e['reads']), writes=len(e['writes']), build_ms=round(e['build_ms'], 1))
                with ST_LOCK: STATS['memo_entries'] += 1
            else:
                detail['uncacheable'] = reasons[:10]
                for x in reasons[:3]: count('uncacheable', x.split(':')[0])
            if not os.environ.get('KEEL_KEEP_TRACES'): os.remove(r['trace'])
        shutil.rmtree(r['rdir'], ignore_errors=True) if not os.environ.get('KEEL_KEEP_TRACES') else None
        how = 'cold' if run_mode == 'plain' else 'traced'
        how = shim_how(r, detail, how)
        res = dict(exit=r['exit'], stdout=r['out'].decode('utf8', 'replace'), stderr=r['err'].decode('utf8', 'replace'), ms=now_ms() - t0, how=how, detail=detail)
        res['session'], res['cmd'] = sess.sid, cmd
        bump(res)
        return res

# ---------------- HTTP ----------------
class H(http.server.BaseHTTPRequestHandler):
    protocol_version = 'HTTP/1.1'
    disable_nagle_algorithm = True   # headers and body are separate writes: without this, Nagle + delayed ACK add ~40 ms per call
    def log_message(self, *a): pass
    def reply(self, code, obj, raw=None):
        b = raw if raw is not None else json.dumps(obj).encode()
        self.send_response(code)
        self.send_header('Content-Type', 'application/octet-stream' if raw is not None else 'application/json')
        self.send_header('Content-Length', str(len(b)))
        self.send_header('Access-Control-Allow-Origin', '*')
        self.end_headers(); self.wfile.write(b)
    def auth(self):
        if self.headers.get('Authorization', '') == 'Bearer ' + TOKEN or ('token=' + TOKEN) in self.path: return True
        self.reply(401, {'error': 'unauthorized'}); return False
    def body(self):
        n = int(self.headers.get('Content-Length', 0) or 0)
        return self.rfile.read(n) if n else b''
    def do_OPTIONS(self):
        self.send_response(204); self.send_header('Access-Control-Allow-Origin', '*')
        self.send_header('Access-Control-Allow-Headers', 'Authorization, Content-Type'); self.send_header('Content-Length', '0'); self.end_headers()
    def do_GET(self):
        if self.path.startswith('/health'): return self.reply(200, {'ok': True})
        if not self.auth(): return
        if self.path.startswith('/handlers'): return self.reply(200, handlers())
        if self.path.startswith('/stats'):
            with ST_LOCK:
                s = json.loads(json.dumps(STATS)); s['recent'] = RECENT[-50:]
            s['sessions'] = len(SESSIONS); s['uptime_s'] = time.time() - s['started']
            try:
                mi = dict(l.split(':', 1) for l in open('/proc/meminfo'))
                s['mem_avail_mb'] = int(mi['MemAvailable'].split()[0]) // 1024
            except Exception: pass
            if 'upper' in self.path:
                s['upper_kb'] = int(subprocess.run(['du', '-skx', os.path.join(ROOT, 'sessions')], capture_output=True, text=True).stdout.split()[0])
            s['hits'] = sum(s['by_how'].get(k, 0) for k in ('memo', 'memo-file', 'memo-state', 'dedupe'))
            s['state_entries'] = len(STATEMEMO.d); s['handler_busy'] = dict(BUSY); s['inflight_dedupe'] = len(INFLIGHT)
            s['machine'] = os.environ.get('KEEL_PUBLIC_URL'); s['repl_queue'] = REPL_Q.qsize()
            s['lintsplit'] = {k: v for k, v in LINT.items() if k in ('state', 'build_ms', 'graph_ms')}
            return self.reply(200, s)
        m = re.match(r'^/blob/([0-9a-f]{64})', self.path)
        if m:
            try: return self.reply(200, None, raw=get_blob(m.group(1)))
            except FileNotFoundError: return self.reply(404, {'error': 'no blob'})
        self.reply(404, {'error': 'not found'})
    def do_PUT(self):
        if not self.auth(): return
        m = re.match(r'^/blob/([0-9a-f]{64})$', self.path)
        if not m: return self.reply(404, {'error': 'not found'})
        data = self.body()
        if sha(data) != m.group(1): return self.reply(400, {'error': 'sha mismatch'})
        put_blob(data, m.group(1))
        with ST_LOCK: STATS['bytes_in'] += len(data)
        self.reply(200, {'ok': True, 'bytes': len(data)})
    def do_POST(self):
        if self.path.startswith('/shim'): return shim_http(self)
        if not self.auth(): return
        try: req = json.loads(self.body() or b'{}')
        except Exception: return self.reply(400, {'error': 'bad json'})
        try:
            if self.path.startswith('/exec'):
                missing = [h for h in (req.get('delta') or {}).values() if h and not os.path.exists(blob_path(h))]
                if missing: return self.reply(409, {'error': 'missing blobs', 'missing': missing})
                c = CUR.call = Call()
                threading.Thread(target=watch_client, args=(self.connection, c), daemon=True).start()
                try: res = do_exec(req)
                except Cancelled:
                    with ST_LOCK: STATS['cancelled'] += 1
                    self.close_connection = True; return
                finally: c.done = True; CUR.call = None
                if c.cancelled:
                    with ST_LOCK: STATS['cancelled'] += 1
                    self.close_connection = True; return
                res.pop('cmd', None); res.pop('session', None)
                res['ms'] = round(res['ms'], 2)
                return self.reply(200, res)
            if self.path.startswith('/write'):
                missing = [h for h in (req.get('delta') or {}).values() if h and not os.path.exists(blob_path(h))]
                if missing: return self.reply(409, {'error': 'missing blobs', 'missing': missing})
                sess = session(req['session'])
                with sess.lock: n = sess.apply_delta(req.get('delta') or {})
                return self.reply(200, {'ok': True, 'changed': n, 'upper_entries': len(sess.manifest), 'state': state_key(sess, '', '.')[:16]})
            if self.path.startswith('/memo/import'):
                import_entry(req['kind'], req['entry'], req['origin'])
                return self.reply(200, {'ok': True})
            if self.path.startswith('/peers'):
                json.dump(req, open(PEERS_FILE, 'w'))
                return self.reply(200, {'ok': True, 'peers': req})
            if self.path.startswith('/handlers'):
                # upsert by name (several teams register here); {"replace": [...]} replaces the list; {"remove": [names]}
                cur = [] if isinstance(req, dict) and 'replace' in req else handlers()
                new = req['replace'] if isinstance(req, dict) and 'replace' in req else (req if isinstance(req, list) else req.get('add', []))
                new = [h for h in new if h.get('name', '').startswith('memo-') or '127.0.0.1' not in h.get('url', '')]
                names = {h.get('name') for h in new} | set(req.get('remove', []) if isinstance(req, dict) else [])
                cur = [h for h in cur if h.get('name') not in names and (h.get('name', '').startswith('memo-') or '127.0.0.1' not in h.get('url', ''))] + new
                json.dump(cur, open(HANDLERS_FILE, 'w')); DOWN_UNTIL.clear()
                return self.reply(200, {'ok': True, 'handlers': cur})
            if self.path.startswith('/reset'):
                if req.get('sessions'):   # drop every session (unmount + delete) that is not running a call right now
                    dropped = 0
                    for sid in list(SESSIONS):
                        s_ = SESSIONS.get(sid)
                        if s_ is not None and s_.lock.acquire(blocking=False):
                            try: drop_session(sid); dropped += 1
                            finally: s_.lock.release()
                    return self.reply(200, {'ok': True, 'dropped': dropped, 'busy': len(SESSIONS)})
                with ST_LOCK:
                    for k in ('calls', 'wall_ms', 'wall_ms_saved', 'cpu_s', 'cpu_s_saved'): STATS[k] = 0
                    for k in ('by_how', 'uncacheable', 'miss_reasons', 'router', 'guard'): STATS[k] = {}
                    STATS['guarded'] = STATS['cancelled'] = 0
                    RECENT.clear()
                if req.get('memo'):
                    MEMO.by_key.clear(); open(MEMO.path, 'w').close()
                    STATEMEMO.d.clear(); open(STATEMEMO.path, 'w').close()
                return self.reply(200, {'ok': True})
        except Exception as ex:
            import traceback; traceback.print_exc()
            return self.reply(500, {'error': repr(ex)})
        self.reply(404, {'error': 'not found'})

class Srv(socketserver.ThreadingMixIn, http.server.HTTPServer):
    daemon_threads = True
    request_queue_size = 1024     # default 5: 100 agents connecting at once overflowed the backlog (proxy answered 502)
    address_family = __import__('socket').AF_INET6
    allow_reuse_address = True

if __name__ == '__main__':
    os.makedirs(os.path.join(ROOT, 'blobs'), exist_ok=True)
    # sessions from before a restart: unmount + delete (their names get reused by the next run)
    sd = os.path.join(ROOT, 'sessions')
    if os.path.isdir(sd):
        for n in os.listdir(sd):
            subprocess.run(['umount', '-l', os.path.join(sd, n, 'merged')], capture_output=True)
            shutil.rmtree(os.path.join(sd, n), ignore_errors=True)
    for d in ('tmp', 'replay'):
        os.makedirs(os.path.join(ROOT, d), exist_ok=True); os.chmod(os.path.join(ROOT, d), 0o1777)
    os.makedirs(STAGE, exist_ok=True)
    if SHIMS_ON:
        open(SHIM_CALLFILE, 'a').close(); os.chmod(SHIM_CALLFILE, 0o644)
    try: HOME_BASE.update(json.load(open(os.path.join(ROOT, 'home-base.json'))))   # /home/user entries of the keel-base image
    except Exception: pass
    try:
        with open('/proc/self/oom_score_adj', 'w') as f: f.write('-900')
    except OSError as e: print('oom_score_adj', e, flush=True)
    import concurrent.futures, multiprocessing
    PARSE_POOL = concurrent.futures.ProcessPoolExecutor(max_workers=max(1, (os.cpu_count() or 4) // 4), mp_context=multiprocessing.get_context('fork'))
    PARSE_POOL.submit(len, '').result()    # fork the workers now, before any thread starts
    MEMO = Memo()
    STATEMEMO = StateMemo()
    threading.Thread(target=repl_worker, daemon=True).start()
    STATS['memo_entries'] = sum(len(v) for v in MEMO.by_key.values())
    run_env()
    sys.path.insert(0, HERE)
    if os.path.exists(SHIM) and not os.environ.get('KEEL_NO_LINTSPLIT'): threading.Thread(target=lint_build, daemon=True).start()
    print('keeld on :%d base=%s ws=%s entries=%d' % (PORT, BASE, WS, STATS['memo_entries']), flush=True)
    Srv(('::', PORT), H).serve_forever()
