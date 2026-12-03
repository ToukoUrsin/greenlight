#!/usr/bin/env python3
"""keel resume: make any unmodified program incremental by checkpointing the whole machine while it runs.

Runs on a Boat sandbox (needs /dev/kvm). Subcommands:
  build-agent                 pack guest/ (agent + init) and the pnpm cache into the extras drive
  boot                        boot the guest once, snapshot it idle  -> the template every run is cloned from
  run   ID --cmd C --cwd D    clone template, run C under strace, diff-checkpoint every --interval s
  rerun ID --edit P=FILE ...  pick the latest checkpoint taken before the tool first touched any edited path,
                              clone it, write the edits into the guest, unfreeze, run to the end
  cold  --cmd C --cwd D [--edit ...]   baseline: clone template, apply edits, run C untraced
  plan  ID                    reusable fraction for every file the tool touched (analytic, from the log)
"""
import os, sys, json, time, socket, subprocess, http.client, base64, zlib, shutil, argparse, re, threading

HOME = os.path.expanduser('~')
RES = os.environ.get('KEEL_RES', HOME + '/res')
SRC = os.path.dirname(os.path.abspath(__file__))
FC = HOME + '/fc/fc'
W = RES + '/w'
FLAT = RES + '/x'          # XFS (reflink) mount: checkpoints stored as ready-to-map flat files that share unchanged blocks
MEM = int(os.environ.get('KEEL_MEM_MIB', '4096'))
VCPU = int(os.environ.get('KEEL_VCPU', '2'))
PROCS = {}


class UHTTP(http.client.HTTPConnection):
    def __init__(self, path):
        super().__init__('localhost', timeout=120)
        self.p = path

    def connect(self):
        self.sock = socket.socket(socket.AF_UNIX)
        self.sock.settimeout(120)
        self.sock.connect(self.p)


def api(d, method, path, body=None):
    c = UHTTP(d + '/api.sock')
    c.request(method, path, json.dumps(body) if body is not None else None, {'Content-Type': 'application/json'})
    r = c.getresponse()
    data = r.read()
    c.close()
    if r.status >= 300:
        raise RuntimeError('%s %s: %s %s' % (method, path, r.status, data[:400]))
    return data


def vs(d, req, timeout=60):
    s = socket.socket(socket.AF_UNIX)
    s.settimeout(timeout)
    s.connect(d + '/v.sock')
    s.sendall(b'CONNECT 7000\n')
    f = s.makefile('rb')
    ok = f.readline()
    if not ok.startswith(b'OK'):
        s.close()
        raise RuntimeError('vsock handshake: %r' % ok)
    s.sendall(json.dumps(req).encode() + b'\n')
    data = f.readline()     # one line; do not wait for EOF (the VMM closes the host side lazily)
    s.close()
    res = json.loads(data)
    if isinstance(res, dict) and res.get('err'):
        raise RuntimeError('agent %s: %s' % (req.get('op'), res['err']))
    return res


def wait_agent(d, timeout=20):
    dl = time.time() + timeout
    last = None
    while time.time() < dl:
        try:
            return vs(d, {'op': 'ping'}, timeout=2)
        except Exception as e:
            last = e
            time.sleep(0.005)
    raise RuntimeError('agent not reachable in %s: %r\n%s' % (d, last, tail(d + '/fc.log')))


def tail(p, n=1500):
    try:
        return open(p, 'rb').read()[-n:].decode('utf8', 'replace')
    except OSError:
        return ''


def cur_agent():
    # extras-drive images are versioned and never overwritten: a checkpoint has that drive's metadata in its page
    # cache, so a clone must get the very image its recording ran with
    try:
        return open(RES + '/agent.current').read().strip()
    except OSError:
        return RES + '/agent.ext4'


def tmpl_agent():
    try:
        return os.readlink(W + '/tmpl/agent.ext4')
    except OSError:
        return RES + '/agent.ext4'


def tmpl_of(man=None):
    # templates are versioned too (tmpl-<epoch>, "tmpl" links to the newest): diff checkpoints only make sense on top
    # of the template memory they were recorded from, so a recording names its template and keeps working after a re-boot
    if man is not None:
        return man.get('tmpl') or (W + '/tmpl-0' if os.path.isdir(W + '/tmpl-0') else W + '/tmpl')
    return os.path.realpath(W + '/tmpl')


def spawn(d, agent_img=None):
    os.makedirs(d, exist_ok=True)
    for n, t in (('root.ext4', RES + '/root.ext4'), ('agent.ext4', agent_img or tmpl_agent()), ('vmlinux', HOME + '/fc/vmlinux')):
        if not os.path.lexists(d + '/' + n):
            os.symlink(t, d + '/' + n)
    for n in ('api.sock', 'v.sock'):
        if os.path.lexists(d + '/' + n):
            os.unlink(d + '/' + n)
    # relative socket and drive paths resolve against the VMM's cwd, so every clone gets its own
    p = subprocess.Popen([FC, '--api-sock', 'api.sock'], cwd=d, stdout=open(d + '/fc.log', 'ab'),
                         stderr=subprocess.STDOUT, stdin=subprocess.DEVNULL, start_new_session=True)
    PROCS[d] = p
    while not os.path.exists(d + '/api.sock'):
        time.sleep(0.001)
    return p


def kill(d):
    p = PROCS.pop(d, None)
    if p:
        p.kill()
        p.wait()


def snapshot(d, vmstate, mem):
    a = time.time()
    api(d, 'PATCH', '/vm', {'state': 'Paused'})
    api(d, 'PUT', '/snapshot/create', {'snapshot_type': 'Diff', 'snapshot_path': vmstate, 'mem_file_path': mem})
    api(d, 'PATCH', '/vm', {'state': 'Resumed'})
    return (time.time() - a) * 1000


def restore(d, vmstate, mem, track, agent_img=None):
    spawn(d, agent_img)
    api(d, 'PUT', '/snapshot/load', {'snapshot_path': vmstate, 'mem_backend': {'backend_type': 'File', 'backend_path': mem},
                                     'track_dirty_pages': bool(track), 'resume_vm': True})


def cmd_build_agent(a):
    st = RES + '/agentdir'
    shutil.rmtree(st, ignore_errors=True)
    os.makedirs(st)
    for n in ('agent.py', 'init.sh'):
        shutil.copy(SRC + '/guest/' + n, st + '/' + n)
    subprocess.check_call(['gcc', '-O2', '-fPIC', '-shared', '-o', st + '/libkeeltrace.so', SRC + '/guest/keeltrace.c', '-ldl'])
    cp = HOME + '/.cache/node/corepack'
    if os.path.isdir(cp):
        shutil.copytree(cp, st + '/corepack', symlinks=True)
    img = RES + '/agent-%d.ext4' % int(time.time())
    subprocess.check_call(['truncate', '-s', '256M', img])
    subprocess.check_call(['mkfs.ext4', '-q', '-F', '-d', st, img])
    open(RES + '/agent.current', 'w').write(img)
    print(json.dumps({'agent_img': img}))


def cmd_boot(a):
    d = W + '/tmpl-%d' % int(time.time())
    t0 = time.time()
    spawn(d, cur_agent())
    api(d, 'PUT', '/boot-source', {'kernel_image_path': 'vmlinux',
                                   'boot_args': 'console=ttyS0 reboot=k panic=1 pci=off quiet init=/keel-init'})
    api(d, 'PUT', '/drives/rootfs', {'drive_id': 'rootfs', 'path_on_host': 'root.ext4', 'is_root_device': True, 'is_read_only': True})
    api(d, 'PUT', '/drives/agent', {'drive_id': 'agent', 'path_on_host': 'agent.ext4', 'is_root_device': False, 'is_read_only': True})
    api(d, 'PUT', '/vsock', {'guest_cid': 3, 'uds_path': 'v.sock'})
    api(d, 'PUT', '/machine-config', {'vcpu_count': VCPU, 'mem_size_mib': MEM, 'track_dirty_pages': True})
    api(d, 'PUT', '/actions', {'action_type': 'InstanceStart'})
    # do not connect to the vsock before the guest driver is up: an early CONNECT wedged the device in our tests
    dl = time.time() + 30
    while 'KEEL_AGENT_READY' not in tail(d + '/fc.log', 400) and time.time() < dl:
        time.sleep(0.01)
    wait_agent(d, 30)
    t1 = time.time()
    ms = snapshot(d, d + '/snap.vmstate', d + '/mem')
    kill(d)
    if os.path.isdir(W + '/tmpl') and not os.path.islink(W + '/tmpl'):
        os.rename(W + '/tmpl', W + '/tmpl-0')
    if os.path.lexists(W + '/tmpl.new'):
        os.unlink(W + '/tmpl.new')
    os.symlink(d, W + '/tmpl.new')
    os.rename(W + '/tmpl.new', W + '/tmpl')
    print(json.dumps({'boot_s': round(t1 - t0, 2), 'snapshot_ms': round(ms), 'mem_bytes': os.stat(d + '/mem').st_blocks * 512,
                      'mem_mib': MEM, 'vcpu': VCPU}))


def cmd_mkflat(a=None):
    """Loop-mounted XFS with reflink. With it, checkpoint k = reflink copy of checkpoint k-1 (shares all blocks, ms)
    + Firecracker merging the dirty pages into that copy in place. Every checkpoint is then a complete memory file
    a clone can map directly: no flattening at restore, pages come off disk only when the resumed tail touches them."""
    if not os.path.ismount(FLAT):
        os.makedirs(FLAT, exist_ok=True)
        img = RES + '/flat.xfs'
        if not os.path.exists(img):
            subprocess.check_call(['truncate', '-s', '80G', img])
            subprocess.check_call(['mkfs.xfs', '-q', '-m', 'reflink=1', img])
        subprocess.check_call(['sudo', 'mount', '-o', 'loop,noatime', img, FLAT])
        subprocess.check_call(['sudo', 'chown', '%d:%d' % (os.getuid(), os.getgid()), FLAT])
    os.makedirs(FLAT + '/r', exist_ok=True)
    t, f = W + '/tmpl/mem', FLAT + '/tmpl.mem'
    if not os.path.exists(f) or os.path.getmtime(f) < os.path.getmtime(t):
        subprocess.check_call(['cp', '--sparse=always', t, f + '.tmp'])
        os.rename(f + '.tmp', f)
    return f


def fs_used(p):
    s = os.statvfs(p)
    return (s.f_blocks - s.f_bfree) * s.f_frsize


def load_edits(specs, keep_mtime=False):
    files = []
    for s in specs or []:
        p, _, src = s.partition('=')
        if src in ('', '-', 'DELETE'):
            files.append({'path': p, 'b64': None})
        else:
            files.append({'path': p, 'b64': base64.b64encode(open(src, 'rb').read()).decode(), 'keep_mtime': keep_mtime})
    return files


def unz(s):
    return zlib.decompress(base64.b64decode(s))


def finish(d, t_run):
    while True:
        st = vs(d, {'op': 'status'})
        if st['done']:
            break
        time.sleep(0.02)
    c = vs(d, {'op': 'collect'}, timeout=300)
    return c


def do_run(rid, cmd, cwd, interval, edits=None, trace=True, checkpoints=True, keep=True, roots=None, budget=0.0, flat=False):
    d = W + '/r/' + rid
    if os.path.islink(d):
        shutil.rmtree(os.path.realpath(d), ignore_errors=True)
        os.unlink(d)
    shutil.rmtree(d, ignore_errors=True)
    shutil.rmtree(W + '/flat/' + rid, ignore_errors=True)
    shutil.rmtree(W + '/rk/' + rid, ignore_errors=True)
    shm, movers = flat == 'shm', []
    if flat == 'shm':     # layered diffs on host tmpfs: the pause is a memcpy instead of disk I/O (costs host RAM)
        real = '/dev/shm/res/r/' + rid
        shutil.rmtree(real, ignore_errors=True)
        os.makedirs(real)
        os.makedirs(W + '/r', exist_ok=True)
        os.symlink(real, d)
        flat = False
    if flat:
        prev = cmd_mkflat()
        os.makedirs(FLAT + '/r/' + rid)
        os.makedirs(W + '/r', exist_ok=True)
        os.symlink(FLAT + '/r/' + rid, d)
    os.makedirs(d + '/ck')
    T = tmpl_of()
    t0 = time.time()
    restore(d, T + '/snap.vmstate', T + '/mem', track=checkpoints)
    wait_agent(d)
    vs(d, {'op': 'settime', 't': time.time()})
    if edits:
        vs(d, {'op': 'put', 'files': edits})
    t_run = time.time()
    vs(d, {'op': 'run', 'cmd': cmd, 'cwd': cwd, 'trace': trace})
    cks = []
    paused = 0.0
    next_ck = t_run + interval
    while True:
        st = vs(d, {'op': 'status'})
        if st['done']:
            break
        if checkpoints and time.time() >= next_ck:
            a = time.time()
            fr = vs(d, {'op': 'freeze'})
            if fr['done']:
                vs(d, {'op': 'thaw'})
                break
            k = len(cks) + 1
            memf = '%s/ck/%d.mem' % (d, k)
            if flat:
                u0 = fs_used(FLAT)
                subprocess.check_call(['cp', '--reflink=always', prev, memf])
                prev = memf
            snap_ms = snapshot(d, '%s/ck/%d.vmstate' % (d, k), memf)   # Diff into an existing file = merged in place
            vs(d, {'op': 'thaw'})
            b = time.time()
            if shm:
                nbytes_ck = os.stat(memf).st_blocks * 512
                movers = [m for m in movers if m.is_alive()]
                if len(movers) < 2:        # never more than two copies at once; a skipped file simply stays in tmpfs
                    movers.append(threading.Thread(target=spill, args=(memf, rid)))
                    movers[-1].start()
            cks.append({'k': k, 't_guest': fr['t'], 'progress_s': round(a - t_run - paused, 3), 'pause_ms': round((b - a) * 1000, 1),
                        'snap_ms': round(snap_ms, 1), 'bytes': (fs_used(FLAT) - u0) if flat else (nbytes_ck if shm else os.stat(memf).st_blocks * 512),
                        'trace_bytes': fr.get('trace_bytes', 0)})
            paused += b - a
            # policy: as often as "interval", but never spend more than "budget" of the run paused:
            # the next checkpoint waits until the last pause is at most that fraction of the gap
            next_ck = b + max(interval, (b - a) / budget if budget > 0 else 0)
        time.sleep(0.02)
    wall = time.time() - t_run
    for m in movers:
        m.join()
    c = vs(d, {'op': 'collect'}, timeout=300)
    out = {'id': rid, 'cmd': cmd, 'cwd': cwd, 'exit': c['exit'], 'wall_s': round(wall, 3), 'paused_s': round(paused, 3),
           'progress_s': round(wall - paused, 3), 'setup_ms': round((t_run - t0) * 1000, 1), 'interval': interval,
           'traced': trace, 'checkpoints': cks, 'mem_mib': MEM, 'vcpu': VCPU, 'flat': flat, 'agent_img': os.readlink(T + '/agent.ext4'), 'tmpl': T}
    stdout, stderr = unz(c['stdout']), unz(c['stderr'])
    if trace:
        out['tracer'] = 'strace' if trace is True else trace
        tz = vs(d, {'op': 'touches', 'roots': roots or ['/home/user']}, timeout=600)
        out['trace'] = {'lines': tz['lines'], 'paths': tz['paths'], 'parse_s': round(tz['parse_s'], 2), 'bytes': c['trace_bytes']}
        tj = unz(tz['z'])
        if trace == 'both':
            # cross-check run: the same processes seen by both tracers. What strace saw and keeltrace did not
            # (static binaries, libc-internal calls) is written to supp.json and counted.
            sz = vs(d, {'op': 'touches', 'roots': roots or ['/home/user'], 'src': 'strace'}, timeout=900)
            sj = unz(sz['z'])
            open(d + '/touches.strace.json', 'wb').write(sj)
            pt, stt = json.loads(tj)['abs'], json.loads(sj)
            stt = dict(stt['abs'], **{k: v for k, v in stt['rel'].items() if k.startswith('/')})
            miss = sorted(p for p in stt if p not in pt)
            weak_only = sorted(p for p in stt if p in pt and stt[p][1] is not None and pt[p][1] is None)
            early = sorted(p for p in stt if p in pt and stt[p][0] < pt[p][0] - 0.05)
            json.dump({'missed': miss, 'strong_seen_weak': weak_only, 'seen_later': early}, open(d + '/supp.json', 'w'))
            out['crosscheck'] = {'strace_paths': len(stt), 'preload_paths': len(pt), 'missed': len(miss), 'strong_seen_weak': len(weak_only),
                                 'seen_later_50ms': len(early), 'strace_lines': sz['lines'], 'preload_lines': tz['lines']}
        open(d + '/touches.json', 'wb').write(tj)
    kill(d)
    if keep:
        open(d + '/stdout', 'wb').write(stdout)
        open(d + '/stderr', 'wb').write(stderr)
        json.dump(out, open(d + '/manifest.json', 'w'), indent=1)
    else:
        shutil.rmtree(d, ignore_errors=True)
    return out, stdout, stderr


def copy_extents(p, q):
    a, b = os.open(p, os.O_RDONLY), os.open(q, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o644)
    size = os.fstat(a).st_size
    os.ftruncate(b, size)
    off = n = 0
    while off < size:
        try:
            ds = os.lseek(a, off, os.SEEK_DATA)
        except OSError:
            break
        de = os.lseek(a, ds, os.SEEK_HOLE)
        while ds < de:
            w = os.pwrite(b, os.pread(a, min(de - ds, 8 << 20), ds), ds)
            ds += w
            n += w
        off = de
    os.close(a)
    os.close(b)
    return n


def spill(memf, rid):
    """--shm recordings: a Diff file is never written again once its snapshot call returned, so it moves to disk in the
    background while the tool runs on. Host RAM use stays at one or two checkpoints however long the recording is."""
    dd = W + '/rk/' + rid
    os.makedirs(dd, exist_ok=True)
    q = dd + '/' + os.path.basename(memf)
    copy_extents(memf, q)
    os.unlink(memf)
    os.symlink(q, memf)


def persist(rid):
    """Move a --shm recording from host RAM to disk, extent for extent. Do NOT use cp --sparse=always for this: a page the
    guest dirtied with zeros is DATA in a diff layer (it must override older layers); turning it into a hole brings the
    old page back and the restored guest hangs (measured: it did)."""
    d = W + '/r/' + rid
    src = os.path.realpath(d)
    if not os.path.islink(d) or not src.startswith('/dev/shm/'):
        return 0
    dst = d + '.persist'
    shutil.rmtree(dst, ignore_errors=True)
    n = 0
    for root, dirs, files in os.walk(src):
        o = dst + root[len(src):]
        os.makedirs(o, exist_ok=True)
        for f in files:
            p = os.path.join(root, f)
            if os.path.islink(p):
                os.symlink(os.readlink(p), os.path.join(o, f))
                continue
            if not os.path.isfile(p):
                continue                      # sockets
            n += copy_extents(p, os.path.join(o, f))
    os.unlink(d)
    os.rename(dst, d)
    shutil.rmtree(src, ignore_errors=True)
    return n


def norm_rel(r):
    r = os.path.normpath(r)
    if r.startswith('..'):
        r = os.path.basename(r)
    return r


PRESCAN = {
    # Declared, tool-specific knowledge: before running anything vitest opens EVERY test file once, only to look for an
    # environment pragma (groupFilesByEnv). If an edit leaves the matches of this regex unchanged, that first open saw
    # nothing that changed, so the dependency starts at the file's second open (its real transform/import).
    'vitest-env': (re.compile(r'\.(test|spec)\.[cm]?[tj]sx?$'), re.compile(rb'@(?:vitest|jest)-environment(?:-options)?[^\n]*')),
}
# Same rule without the size-rank precondition. An edit that changes the file's size rank changes the ORDER in which
# vitest runs files, nothing else (files are isolated). The resumed run keeps the recorded order, a cold run uses the new
# one: same lines, different order. Use only where output is compared without file order (workload/normalize.py sorts
# the per-file lines, because with more than one worker the order is not deterministic anyway).
PRESCAN['vitest-env-unordered'] = PRESCAN['vitest-env']


def size_rank_same(t, path, old_len, new_len, fre):
    """vitest 3.0.6 BaseSequencer.sort: with no usable results cache (its loader only accepts a cache whose MINOR
    version is >= 30, resolveConfig.*.js 'Number(version.split(".")[1]) >= 30', so 3.0.6 never loads its own cache)
    test files run in order of stat size, largest first, ties in glob order. That is the ONLY use of a test file's
    stat. So the stat is not a dependency iff no other test file of the run has a size between old and new."""
    if new_len == old_len:
        return True
    lo, hi = min(old_len, new_len), max(old_len, new_len)
    me = os.path.realpath(RES + '/sq' + path)
    for p, e in t['abs'].items():
        if p == path or '/node_modules/' in p or not fre.search(p):
            continue
        try:
            if os.path.realpath(RES + '/sq' + p) != me and lo <= os.path.getsize(RES + '/sq' + p) <= hi:
                return False
        except OSError:
            continue
    return True


def prescan_ok(rule, path, new_bytes, t=None):
    """Per-tool exception to "any touch is a dependency" (an edit always changes mtime, usually size, so a stat of the
    edited file is a dependency by default). Returns True only if BOTH early observations provably saw nothing new:
    the pragma scan (first open) and the size-ordering stat."""
    if rule not in PRESCAN or new_bytes is None:
        return False
    fre, cre = PRESCAN[rule]
    try:
        old = open(RES + '/sq' + path, 'rb').read()       # base content = what the recorded run saw
    except OSError:
        return False
    if not fre.search(path) or cre.findall(old) != cre.findall(new_bytes):
        return False
    return t is None or rule.endswith('-unordered') or size_rank_same(t, path, len(old), len(new_bytes), fre)


def load_touches(d):
    t = json.load(open(d + '/touches.json'))
    if os.path.exists(d + '/supp.json'):
        # paths a strace cross-check of the same command saw and keeltrace did not: dependency from time 0 (=> cold run)
        for p in json.load(open(d + '/supp.json'))['missed']:
            t['abs'].setdefault(p, [0.0, 0.0, 0.0])
    return t


def first_touch(t, path, weak=False, structural=False, skip1=False):
    """Earliest guest time at which the tool could have observed 'path'. None = never.
    strict: any syscall naming the path (stat, access, open, failed probes ...).
    weak:   only strong touches (open/readlink/exec) of the path, provided at least one exists.
    skip1:  a declared prescan rule holds for this edit: start at the second strong touch (if there is one).
    structural (create/delete): also the first open of each ancestor directory (a listing would change)."""
    def when(e):
        if skip1 and len(e) > 2 and e[2] is not None:
            return e[2]
        return e[1] if ((weak or skip1) and e[1] is not None) else e[0]
    c = []
    e = t['abs'].get(path)
    if e:
        c.append(when(e))
    for r, e in t['rel'].items():
        rr = norm_rel(r)
        if rr == '.' or path.endswith('/' + rr):
            c.append(when(e))
    if structural:
        p = os.path.dirname(path)
        while p and p != '/':
            e = t['abs'].get(p)
            if e and e[1] is not None:
                c.append(e[1])
            p = os.path.dirname(p)
    return min(c) if c else None


def pick(man, t, paths, weak=False, structural=False, skip=()):
    fts = [first_touch(t, p, weak, structural, p in skip) for p in paths]
    fts = [x for x in fts if x is not None]
    if not fts:
        return None, None     # nothing the tool looked at changed: the recorded output stands
    ft = min(fts)
    k = 0
    for c in man['checkpoints']:
        if c['t_guest'] < ft:
            k = c['k']
    return k, ft


def materialize(d, k):
    """Diff checkpoints hold only pages dirtied since the previous one; a clone needs one flat file.
    Layer template + diffs 1..k (data extents only, sparse stays sparse)."""
    # The flat file is a pure function of (recording, k) and clones map it MAP_PRIVATE, so it is built once and shared
    # by every later resume from that checkpoint (the fleet case: N agents, one base): W/flat/ID/k.mem.
    fdir = W + '/flat/' + os.path.basename(d)
    final = '%s/%d.mem' % (fdir, k)
    if os.path.exists(final):
        return final, 0
    os.makedirs(fdir, exist_ok=True)
    out = '%s.tmp.%d.%d' % (final, os.getpid(), threading.get_ident() % 100000)
    layers = [tmpl_of(json.load(open(d + '/manifest.json'))) + '/mem'] + ['%s/ck/%d.mem' % (d, i) for i in range(1, k + 1)]
    size = os.path.getsize(layers[0])
    PG = 4096
    filled = bytearray(size // PG)      # newest layer first: each page is read once, from the last diff that has it,
    dst = os.open(out, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o644)   # so I/O = guest RSS at k, not the sum of diffs
    os.ftruncate(dst, size)
    n = 0
    for l in reversed(layers):
        src = os.open(l, os.O_RDONLY)
        off = 0
        while off < size:
            try:
                ds = os.lseek(src, off, os.SEEK_DATA)
            except OSError:
                break
            de = os.lseek(src, ds, os.SEEK_HOLE)
            p, pe = ds // PG, (de + PG - 1) // PG
            while p < pe:
                s = filled.find(0, p, pe)
                if s < 0:
                    break
                e = filled.find(1, s, pe)
                if e < 0:
                    e = pe
                o, lim = s * PG, e * PG
                while o < lim:
                    try:
                        w = os.copy_file_range(src, dst, lim - o, o, o)
                    except OSError:      # EXDEV: layers on tmpfs and disk (--shm recordings); plain copy instead
                        w = os.pwrite(dst, os.pread(src, min(lim - o, 8 << 20), o), o)
                    if w <= 0:
                        raise RuntimeError('copy_file_range')
                    o += w
                    n += w
                filled[s:e] = b'\x01' * (e - s)
                p = e
            off = de
        os.close(src)
    os.close(dst)
    os.rename(out, final)
    return final, n


def warm_file(p):
    """Read a flat checkpoint's data extents so they are in the host page cache BEFORE the clone thaws. Otherwise the
    guest pays a disk read per first touch while its clock runs, and a test that was in flight at the checkpoint can
    hit its timeout (measured: vt3p pair export.test.ts under load; equal when the file was cached)."""
    fd = os.open(p, os.O_RDONLY)
    size = os.fstat(fd).st_size
    off = n = 0
    try:
        while off < size:
            try:
                ds = os.lseek(fd, off, os.SEEK_DATA)
            except OSError:
                break
            de = os.lseek(fd, ds, os.SEEK_HOLE)
            while ds < de:
                b = os.pread(fd, min(de - ds, 16 << 20), ds)
                if not b:
                    break
                ds += len(b)
                n += len(b)
            off = de
    finally:
        os.close(fd)
    return n


class Declined(Exception):
    pass


def do_rerun(rid, specs, weak=False, cid=None, min_fraction=0.35, rule=None, cold_ref=None, decline=False):
    """cold_ref: the caller's own cold time for this command (default: the recording's cold_s). decline: instead of
    running the cold fallback here, raise Declined so the caller runs its own cold path (handler mode)."""
    d = W + '/r/' + rid
    man = json.load(open(d + '/manifest.json'))
    t = load_touches(d)
    # the edit is written like any editor would: new mtime, new size. Nothing is hidden from the tool.
    edits = load_edits(specs)
    paths = [e['path'] for e in edits]
    skip = set(e['path'] for e in edits if prescan_ok(rule, e['path'], base64.b64decode(e['b64']) if e['b64'] is not None else None, t))
    untraced = man.get('tracer') == 'preload'
    if rule in ('vitest-env', 'vitest-env-unordered') and not re.search(r'vitest|test:app', man['cmd']):
        rule, skip = None, set()      # exceptions are per tool: a vitest rule says nothing about tsc or eslint
    a = time.time()
    structural = any(e['b64'] is None for e in edits)
    while True:
        k, ft = pick(man, t, paths, weak, structural, skip)
        total = man['progress_s']
        if k is None:
            return {'exit': man['exit'], 'ms': round((time.time() - a) * 1000, 1), 'how': 'memo',
                    'detail': {'why': 'no edited path was ever touched by the tool'}}, open(d + '/stdout', 'rb').read(), open(d + '/stderr', 'rb').read()
        why = None
        cold_s = cold_ref or man.get('cold_s')
        if k and cold_s:
            # a cold time is known for this command: resume only when the predicted tail beats it. The tail still runs
            # under strace, so it costs (recorded - skipped) of *traced* time, plus ~1 s to restore and page in.
            # keeltrace recordings: the tail runs untraced (traceoff), so it is scaled to cold speed.
            pred = (total - man['checkpoints'][k - 1]['progress_s']) * (min(1.0, man['cold_s'] / total) if (untraced and man.get('cold_s')) else 1.0) + 1.0
            if pred >= cold_s:
                why = 'predicted resume %.1fs >= cold %.1fs' % (pred, cold_s)
                k = 0
        elif k and man['checkpoints'][k - 1]['progress_s'] / total < min_fraction:
            # measured break-even (lua make, tsc): the resumed tail still runs under strace and the diffs must be
            # flattened first, so a small skip loses to an untraced cold start. Take the cold path instead.
            why = 'reusable fraction %.2f below break-even %.2f' % (man['checkpoints'][k - 1]['progress_s'] / total, min_fraction)
            k = 0
        if k == 0 and decline:
            raise Declined(why or 'an edited path was touched before the first checkpoint (first touch %.1fs into the run)' % max(0.0, ft - man['checkpoints'][0]['t_guest'] + man['checkpoints'][0]['progress_s']))
        d2 = W + '/c/' + (cid or '%s-%d' % (rid, os.getpid()))
        shutil.rmtree(d2, ignore_errors=True)
        t1 = time.time()
        flat = bool(man.get('flat'))
        if k == 0:
            mem, vmst, nbytes = W + '/tmpl/mem', W + '/tmpl/snap.vmstate', 0
        elif flat:
            mem, vmst, nbytes = '%s/ck/%d.mem' % (d, k), '%s/ck/%d.vmstate' % (d, k), 0     # already flat: map it as is
        else:
            (mem, nbytes), vmst = materialize(d, k), '%s/ck/%d.vmstate' % (d, k)
            if nbytes == 0:
                warm_file(mem)        # an existing flat file may have left the page cache; a new one is in it
        t2 = time.time()
        restore(d2, vmst, mem, track=False, agent_img=None if k == 0 else man.get('agent_img', RES + '/agent.ext4'))
        wait_agent(d2)
        t3 = time.time()
        put = vs(d2, {'op': 'put', 'files': edits})
        if not structural and any(not f['existed'] for f in put['files']):
            structural = True          # the edit creates a file: directory listings matter too, pick again
            k2, _ = pick(man, t, paths, weak, True, skip)
            if k and k2 != k:
                kill(d2)
                shutil.rmtree(d2, ignore_errors=True)
                continue
        if k == 0:
            vs(d2, {'op': 'settime', 't': time.time()})
        # k > 0: the clone's clock is NOT set forward. It continues from the checkpoint instant, so the tool sees no gap.
        # Setting it to host time broke tests that were in flight at the checkpoint: vitest's runner fails a test when
        # Date.now() - startTime >= timeout, and the jump made that true (measured: 2 of 10 vt3p pairs, wave 1's "timeouts").
        if k == 0:
            # nothing reusable: plain cold run from the idle template, untraced, so the worst case costs what cold costs
            vs(d2, {'op': 'run', 'cmd': man['cmd'], 'cwd': man['cwd'], 'trace': False})
        else:
            if untraced:
                vs(d2, {'op': 'traceoff'})
            vs(d2, {'op': 'thaw'})
        t4 = time.time()
        c = finish(d2, t4)
        t5 = time.time()
        kill(d2)
        shutil.rmtree(d2, ignore_errors=True)
        prog = 0.0 if k == 0 else man['checkpoints'][k - 1]['progress_s']
        res = {'exit': c['exit'], 'ms': round((t5 - a) * 1000, 1), 'how': 'resume' if k else 'cold-vm',
               'detail': {'checkpoint': k, 'of': len(man['checkpoints']), 'skipped_s': prog, 'recorded_s': total,
                          'reusable_fraction': round(prog / total, 4) if total else 0, 'mode': ('weak-stat' if weak else 'strict') + ('+' + rule if skip else ''), 'why': why, 'tail': 'untraced' if (untraced or k == 0) else 'strace',
                          'materialize_ms': round((t2 - t1) * 1000, 1), 'materialize_bytes': nbytes,
                          'restore_ms': round((t3 - t2) * 1000, 1), 'apply_ms': round((t4 - t3) * 1000, 1),
                          'tail_ms': round((t5 - t4) * 1000, 1)}}
        return res, unz(c['stdout']), unz(c['stderr'])


def do_rerun_seq(rids, specs, weak=False, rule=None):
    """A pipeline "a && b && c" recorded as one run can only resume before the first stage that read the edited file
    (for a .ts file that is tsc, the first stage: nothing is reusable). Recorded stage by stage, each stage answers on
    its own: recorded output if it never touched the file, resume from its own checkpoint, or cold. && semantics kept."""
    t0 = time.time()
    so, se, stages, code = b'', b'', [], 0
    for rid in rids:
        r, o, e = do_rerun(rid, specs, weak, cid='seq-%s-%d-%d' % (rid, os.getpid(), threading.get_ident() % 100000), rule=rule)
        so += o
        se += e
        code = r['exit']
        stages.append({'id': rid, 'how': r['how'], 'ms': r['ms'], 'exit': r['exit'], 'checkpoint': r['detail'].get('checkpoint'),
                       'reusable_fraction': r['detail'].get('reusable_fraction')})
        if code != 0:
            break
    return {'exit': code, 'ms': round((time.time() - t0) * 1000, 1), 'how': 'resume-stages', 'detail': {'stages': stages}}, so, se


def plan(rid, weak=False, filt=None, rule=None):
    d = W + '/r/' + rid
    man = json.load(open(d + '/manifest.json'))
    t = load_touches(d)
    total = man['progress_s']
    rows = []
    for p in t['abs']:
        if '/node_modules/' in p or '/.git/' in p or not p.startswith(man['cwd']):
            continue
        if filt and not re.search(filt, p):
            continue
        k, ft = pick(man, t, [p], weak, False, [p] if (rule in PRESCAN and PRESCAN[rule][0].search(p)) else ())
        prog = 0.0 if not k else man['checkpoints'][k - 1]['progress_s']
        rows.append((prog / total if total else 0, k, p))
    rows.sort()
    return man, rows


def q(v, f):
    return v[min(len(v) - 1, int(f * len(v)))] if v else None


def main():
    ap = argparse.ArgumentParser()
    sp = ap.add_subparsers(dest='c', required=True)
    sp.add_parser('build-agent')
    sp.add_parser('boot')
    sp.add_parser('mkflat')
    p = sp.add_parser('persist'); p.add_argument('id')
    p = sp.add_parser('setcold'); p.add_argument('id'); p.add_argument('seconds', type=float)
    p = sp.add_parser('supp'); p.add_argument('id'); p.add_argument('from_id')
    p = sp.add_parser('run'); p.add_argument('id'); p.add_argument('--tracer', default='preload', choices=['preload', 'strace', 'both']); p.add_argument('--cmd', required=True); p.add_argument('--cwd', default='/home/user/excalidraw')
    p.add_argument('--interval', type=float, default=2.0); p.add_argument('--no-trace', action='store_true'); p.add_argument('--no-ck', action='store_true'); p.add_argument('--shm', action='store_true'); p.add_argument('--budget', type=float, default=0.1); p.add_argument('--flat', action='store_true')
    p = sp.add_parser('rerun'); p.add_argument('id'); p.add_argument('--edit', action='append'); p.add_argument('--weak', action='store_true'); p.add_argument('--out'); p.add_argument('--min-fraction', type=float, default=0.35); p.add_argument('--rule')
    p = sp.add_parser('rerun-seq'); p.add_argument('ids'); p.add_argument('--edit', action='append'); p.add_argument('--weak', action='store_true'); p.add_argument('--out'); p.add_argument('--rule')
    p = sp.add_parser('cold'); p.add_argument('--cmd', required=True); p.add_argument('--cwd', default='/home/user/excalidraw'); p.add_argument('--edit', action='append'); p.add_argument('--out'); p.add_argument('--id')
    p = sp.add_parser('plan'); p.add_argument('id'); p.add_argument('--weak', action='store_true'); p.add_argument('--filter'); p.add_argument('--list', action='store_true'); p.add_argument('--rule')
    a = ap.parse_args()
    if a.c == 'build-agent':
        cmd_build_agent(a)
    elif a.c == 'boot':
        cmd_boot(a)
    elif a.c == 'mkflat':
        print(cmd_mkflat())
    elif a.c == 'persist':
        print(json.dumps({'id': a.id, 'bytes': persist(a.id)}))
    elif a.c == 'supp':
        # cross-check a keeltrace recording against a strace run of the same command (FROM): every path strace saw
        # that keeltrace did not becomes a dependency from time 0 in ID (an edit to it => cold run). Counted, not hidden.
        fd, dd = W + '/r/' + a.from_id, W + '/r/' + a.id
        sj = json.load(open(fd + ('/touches.strace.json' if os.path.exists(fd + '/touches.strace.json') else '/touches.json')))
        pt = json.load(open(dd + '/touches.json'))['abs']
        miss = set(p for p in sj['abs'] if p not in pt)
        if os.path.exists(fd + '/supp.json'):
            # FROM ran with both tracers on the same processes: also what keeltrace saw LATER than strace (a static
            # binary such as esbuild read it first) or only as a stat while strace saw an open/readlink
            x = json.load(open(fd + '/supp.json'))
            miss |= set(x['missed']) | set(x.get('seen_later', [])) | set(x.get('strong_seen_weak', []))
        miss = sorted(miss)
        src = [p for p in miss if '/node_modules/' not in p and '/.git/' not in p]
        json.dump({'missed': miss, 'from': a.from_id}, open(dd + '/supp.json', 'w'))
        print(json.dumps({'id': a.id, 'from': a.from_id, 'strace_paths': len(sj['abs']), 'keeltrace_paths': len(pt), 'missed': len(miss),
                          'missed_outside_node_modules': len(src), 'sample': src[:15]}))
    elif a.c == 'setcold':
        m = W + '/r/' + a.id + '/manifest.json'
        j = json.load(open(m))
        j['cold_s'] = a.seconds
        json.dump(j, open(m, 'w'), indent=1)
    elif a.c == 'run':
        out, so, se = do_run(a.id, a.cmd, a.cwd, a.interval, trace=False if a.no_trace else a.tracer, checkpoints=not a.no_ck, budget=a.budget, flat='shm' if a.shm else a.flat)
        cks = out.pop('checkpoints')
        out['n_checkpoints'] = len(cks)
        if cks:
            out['ck_pause_ms_median'] = sorted(c['pause_ms'] for c in cks)[len(cks) // 2]
            out['ck_bytes_median'] = sorted(c['bytes'] for c in cks)[len(cks) // 2]
            out['ck_bytes_total'] = sum(c['bytes'] for c in cks)
        print(json.dumps(out))
    elif a.c == 'rerun':
        res, so, se = do_rerun(a.id, a.edit, a.weak, min_fraction=a.min_fraction, rule=a.rule)
        if a.out:
            open(a.out + '.stdout', 'wb').write(so); open(a.out + '.stderr', 'wb').write(se)
        res['stdout_tail'] = so[-600:].decode('utf8', 'replace'); res['stderr_tail'] = se[-300:].decode('utf8', 'replace')
        print(json.dumps(res))
    elif a.c == 'rerun-seq':
        res, so, se = do_rerun_seq(a.ids.split(','), a.edit, a.weak, a.rule)
        if a.out:
            open(a.out + '.stdout', 'wb').write(so); open(a.out + '.stderr', 'wb').write(se)
        print(json.dumps(res))
    elif a.c == 'cold':
        t0 = time.time()
        out, so, se = do_run(a.id or 'cold-%d' % os.getpid(), a.cmd, a.cwd, 0, edits=load_edits(a.edit), trace=False, checkpoints=False, keep=False)
        if a.out:
            open(a.out + '.stdout', 'wb').write(so); open(a.out + '.stderr', 'wb').write(se)
        print(json.dumps({'exit': out['exit'], 'ms': round((time.time() - t0) * 1000, 1), 'how': 'cold-vm', 'wall_s': out['wall_s'],
                          'stdout_tail': so[-600:].decode('utf8', 'replace'), 'stderr_tail': se[-300:].decode('utf8', 'replace')}))
    elif a.c == 'plan':
        man, rows = plan(a.id, a.weak, a.filter, a.rule)
        fr = [r[0] for r in rows]
        print(json.dumps({'id': a.id, 'mode': ('weak-stat' if a.weak else 'strict') + ('+' + a.rule if a.rule else ''), 'files': len(rows), 'recorded_s': man['progress_s'],
                          'checkpoints': len(man['checkpoints']), 'reusable_fraction': {'min': q(fr, 0), 'p10': q(fr, .1), 'p25': q(fr, .25), 'median': q(fr, .5),
                          'p75': q(fr, .75), 'p90': q(fr, .9), 'max': q(fr, .999)}, 'zero_gain_files': sum(1 for x in fr if x == 0)}))
        if a.list:
            for f, k, p in rows:
                print('%.3f\t%s\t%s' % (f, k, p))


if __name__ == '__main__':
    main()
