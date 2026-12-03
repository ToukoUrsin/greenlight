#!/usr/bin/python3
"""keel resume guest agent (PID 1 inside the microVM).

Listens on vsock port 7000; one JSON line in, one JSON line out, one request per connection (Firecracker resets
vsock connections at snapshot time but keeps listening sockets, so a restored clone is reachable at once).

ops: ping | run | status | freeze | thaw | traceoff | put | settime | collect | touches
The job runs in its own cgroup (v2) together with the strace that traces it, so "freeze" stops the tool and
its tracer atomically from the tool's point of view.
"""
import socket, json, os, sys, time, threading, subprocess, base64, zlib, re

PORT = 7000
CG = '/sys/fs/cgroup/job'
OUT = '/run/keel'
NODE = '/home/user/.nvm/versions/node/v24.22.1/bin'
S = {'pid': None, 'exit': None, 't_start': None, 't_end': None, 'cwd': None}
WEAK = {'stat', 'lstat', 'newfstatat', 'statx', 'access', 'faccessat', 'faccessat2'}
FT, CTL, LIB = OUT + '/ft.log', OUT + '/ft.ctl', '/keel/libkeeltrace.so'


def reaper():
    while True:
        try:
            pid, st = os.waitpid(-1, 0)
        except ChildProcessError:
            time.sleep(0.02)
            continue
        if pid == S['pid']:
            S['t_end'] = time.time()
            S['exit'] = os.waitstatus_to_exitcode(st)


def op_run(r):
    os.makedirs(OUT, exist_ok=True)
    os.makedirs(CG, exist_ok=True)
    env = {'PATH': NODE + ':/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin', 'HOME': '/home/user',
           'LANG': 'C.UTF-8', 'TERM': 'dumb', 'COREPACK_ENABLE_NETWORK': '0', 'COREPACK_ENABLE_DOWNLOAD_PROMPT': '0'}
    env.update(r.get('env') or {})
    argv = ['/bin/bash', '-c', r['cmd']]
    mode = r.get('trace', True)
    mode = 'strace' if mode is True else (mode or None)      # strace | preload | both | None
    if mode in ('preload', 'both'):
        # in-process aggregator (guest/keeltrace.c): first touches only, no tracer process. ft.ctl is its on/off byte.
        with open(CTL, 'wb') as f:
            f.write(b'\x01')
        open(FT, 'wb').close()
        env.update(LD_PRELOAD=LIB, KEELTRACE_LOG=FT, KEELTRACE_CTL=CTL)
    if mode in ('strace', 'both'):
        # --seccomp-bpf: only the traced syscalls stop the tracee, everything else runs at full speed.
        # %file = every syscall that takes a path (open, stat, access, readlink, execve, chdir, ...).
        # -y annotates dirfds and AT_FDCWD with their path, so relative paths resolve without tracking cwd.
        argv = ['/usr/bin/strace', '-f', '-ttt', '-y', '--seccomp-bpf', '-e', 'trace=%file',
                '-o', OUT + '/trace.log', '--'] + argv

    def pre():
        with open(CG + '/cgroup.procs', 'w') as f:
            f.write(str(os.getpid()))
        os.setsid()
    so = open(OUT + '/stdout', 'wb')
    se = open(OUT + '/stderr', 'wb')
    S.update(exit=None, t_end=None, cwd=r.get('cwd', '/'))
    S['t_start'] = time.time()
    p = subprocess.Popen(argv, cwd=S['cwd'], env=env, stdin=subprocess.DEVNULL, stdout=so, stderr=se, preexec_fn=pre)
    S['pid'] = p.pid
    return {'pid': p.pid, 't': S['t_start']}


def tsize():
    n = 0
    for p in (OUT + '/trace.log', FT):
        try:
            n += os.path.getsize(p)
        except OSError:
            pass
    return n


def op_traceoff(r):
    # a resumed tail does not need a read set: every process that has keeltrace mapped sees this byte and stops logging
    try:
        with open(CTL, 'r+b') as f:
            f.write(b'\x00')
        return {'off': True}
    except OSError:
        return {'off': False}


def op_status(r):
    return {'done': S['exit'] is not None, 'exit': S['exit'], 't': time.time(), 't_start': S['t_start'],
            't_end': S['t_end'], 'trace_bytes': tsize()}


def op_freeze(r):
    if S['exit'] is not None or S['pid'] is None:
        return {'done': True, 't': time.time()}
    with open(CG + '/cgroup.freeze', 'w') as f:
        f.write('1')
    dl = time.time() + 5
    frozen = False
    while time.time() < dl:
        with open(CG + '/cgroup.events') as f:
            if 'frozen 1' in f.read():
                frozen = True
                break
        time.sleep(0.0005)
    # t is taken AFTER the cgroup reports frozen. strace stamps a syscall when the tracee stops at syscall ENTRY,
    # before the kernel runs it, so: stamp > t  =>  the syscall had not executed when the checkpoint was taken.
    return {'done': S['exit'] is not None, 'frozen': frozen, 't': time.time(), 'trace_bytes': tsize()}


def op_thaw(r):
    try:
        with open(CG + '/cgroup.freeze', 'w') as f:
            f.write('0')
    except OSError as e:
        return {'err': str(e)}
    return {'t': time.time()}


def op_put(r):
    # Edits are written through the guest's own VFS (overlay copy-up), never behind its back on the block device,
    # so page cache and dentry cache are consistent by construction, whether or not the guest had the file cached.
    out = []
    for f in r['files']:
        p = f['path']
        existed = os.path.lexists(p)
        st = os.stat(p) if existed and f.get('keep_mtime') else None
        if f.get('b64') is None:
            if existed:
                os.unlink(p)
        else:
            os.makedirs(os.path.dirname(p), exist_ok=True)
            data = base64.b64decode(f['b64'])
            with open(p, 'wb') as fh:
                fh.write(data)
            if st is not None:
                os.utime(p, ns=(st.st_atime_ns, st.st_mtime_ns))
        out.append({'path': p, 'existed': existed})
    return {'files': out}


def op_settime(r):
    time.clock_settime(time.CLOCK_REALTIME, r['t'])
    return {'t': time.time()}


def z(b):
    return base64.b64encode(zlib.compress(b, 1)).decode()


def op_collect(r):
    def rd(n):
        try:
            with open(OUT + '/' + n, 'rb') as f:
                return f.read()
        except OSError:
            return b''
    return {'exit': S['exit'], 't_start': S['t_start'], 't_end': S['t_end'], 'stdout': z(rd('stdout')),
            'stderr': z(rd('stderr')), 'trace_bytes': tsize()}


LINE = re.compile(r'^(\d+)\s+(\d+\.\d+) (\w+)\((.*)$')
DIRFD = re.compile(r'^(AT_FDCWD|\d+)(?:<((?:[^>\\]|\\.)*)>)?, ')
QSTR = re.compile(r'^"((?:[^"\\]|\\.)*)"')


def unesc(p):
    if '\\' not in p:
        return p
    try:
        return p.encode('latin1', 'backslashreplace').decode('unicode_escape').encode('latin1').decode('utf8', 'replace')
    except Exception:
        return p


def op_touches(r):
    """First-touch table from the strace log: path -> [first touch of any kind, first strong touch].
    weak = stat/access family (metadata or existence only); strong = everything else (open, readlink, execve, ...).
    Failed probes count: the line is logged at syscall entry whatever the result."""
    roots = tuple(r.get('roots') or ['/home/user'])
    ab, rel = {}, {}
    n = 0
    t0 = time.time()

    def add(d, k, ts, strong):
        # e = [first touch of any kind, first strong touch, second strong touch]
        e = d.get(k)
        if e is None:
            d[k] = [ts, ts if strong else None, None]
            return
        if ts < e[0]:
            e[0] = ts
        if strong:
            s = sorted(set(x for x in (e[1], e[2], ts) if x is not None))[:2]
            e[1] = s[0]
            e[2] = s[1] if len(s) > 1 else None

    def merge(d, k, e):
        add(d, k, e[0], False)
        for x in (e[1], e[2]):
            if x is not None:
                add(d, k, x, True)
    src = r.get('src') or ('preload' if os.path.exists(FT) else 'strace')
    try:
        fh = open(FT if src == 'preload' else OUT + '/trace.log', 'r', errors='replace')
    except OSError:
        return {'err': 'no trace'}
    for line in fh:
        if src == 'preload':      # "sec.usec w|s /abs/path": already first touches only
            f3 = line.rstrip('\n').split(' ', 2)
            if len(f3) == 3 and f3[2].startswith('/'):
                n += 1
                try:
                    add(ab, os.path.normpath(f3[2]), float(f3[0]), f3[1] == 's')
                except ValueError:
                    pass
            continue
        m = LINE.match(line)
        if not m:
            continue
        n += 1
        ts = float(m.group(2))
        name = m.group(3)
        args = m.group(4)
        base = None
        dm = DIRFD.match(args)
        if dm:
            base = dm.group(2)
            args = args[dm.end():]
        q = QSTR.match(args)
        if not q:
            continue
        p = unesc(q.group(1))
        strong = name not in WEAK
        if p.startswith('/'):
            add(ab, os.path.normpath(p), ts, strong)
        elif base is not None and base.startswith('/'):
            add(ab, os.path.normpath(os.path.join(base, p)) if p else base, ts, strong)
        else:
            add(rel, p, ts, strong)   # cwd unknown: the host matches these conservatively by path suffix
    fh.close()
    # canonicalise through symlinks (pnpm workspaces reach packages/x via node_modules/@scope/x)
    dcache = {}
    out = {}
    for p, e in ab.items():
        if not p.startswith(roots):
            continue
        merge(out, p, e)
        dn, bn = os.path.split(p)
        rd = dcache.get(dn)
        if rd is None:
            rd = dcache[dn] = os.path.realpath(dn)
        c = os.path.join(rd, bn)
        if os.path.islink(c):
            c = os.path.realpath(c)
        if c != p:
            merge(out, c, e)
    return {'z': z(json.dumps({'abs': out, 'rel': rel}).encode()), 'lines': n, 'paths': len(ab), 'parse_s': time.time() - t0}


OPS = {'ping': lambda r: {'pong': time.time()}, 'run': op_run, 'status': op_status, 'freeze': op_freeze,
       'thaw': op_thaw, 'traceoff': op_traceoff, 'put': op_put, 'settime': op_settime, 'collect': op_collect, 'touches': op_touches}


def main():
    threading.Thread(target=reaper, daemon=True).start()
    s = socket.socket(socket.AF_VSOCK, socket.SOCK_STREAM)
    s.bind((socket.VMADDR_CID_ANY, PORT))
    s.listen(16)
    print('KEEL_AGENT_READY', flush=True)
    while True:
        try:
            c, _ = s.accept()
        except OSError:
            continue
        try:
            f = c.makefile('rb')
            line = f.readline()
            req = json.loads(line)
            try:
                res = OPS[req['op']](req)
            except Exception as e:
                res = {'err': repr(e)}
            c.sendall(json.dumps(res).encode() + b'\n')
        except Exception as e:
            print('agent conn error', repr(e), flush=True)
        finally:
            try:
                c.close()
            except Exception:
                pass


if __name__ == '__main__':
    try:
        main()
    except Exception as e:
        print('KEEL_AGENT_FATAL', repr(e), flush=True)
        time.sleep(3600)
