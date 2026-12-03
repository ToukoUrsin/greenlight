#!/usr/bin/env python3
"""plaind: the PLAIN arm of the live race. Boat's recipe: one sandbox per agent, every command runs cold in
/home/user/excalidraw. Serves the keel Exec API (PUT /blob/<sha>, POST /exec, GET /stats) so live/keel-run can
drive it exactly like keeld; nothing is cached, memoised or warm.
  python3 plaind.py [port]     (token in /home/user/live/token, pristine copy of the repo in /var/lib/live-base, root-only)"""
import hashlib, json, os, resource, shutil, signal, subprocess, sys, threading, time
from http.server import ThreadingHTTPServer, BaseHTTPRequestHandler

ROOT, WS = '/home/user/live', '/home/user/excalidraw'
BASE, BLOBS = '/var/lib/live-base', ROOT + '/blobs'   # root-only (0700): an agent's 'find /' must not reach the pristine copy (r1 plain-m023 did)
TOKEN = open(ROOT + '/token').read().strip()
os.makedirs(BLOBS, exist_ok=True)
LOCK = threading.Lock()
APPLIED = {}
STATS = dict(calls=0, ms=0.0, cpu_s=0.0, started=time.time(), by_how={'cold': 0})


def apply(delta):
    n = 0
    for path in set(APPLIED) | set(delta):
        want = delta.get(path, '__base__')
        if APPLIED.get(path, '__base__') == want:
            continue
        p = os.path.join(WS, path)
        if want == '__base__':
            b = os.path.join(BASE, path)
            q = subprocess.run(['sudo', '-n', 'cat', '--', b], capture_output=True)
            if q.returncode == 0:
                os.makedirs(os.path.dirname(p), exist_ok=True)
                with open(p, 'wb') as g: g.write(q.stdout)
            elif os.path.lexists(p):
                os.remove(p)
            APPLIED.pop(path, None)
        elif want is None:
            if os.path.lexists(p):
                os.remove(p)
            APPLIED[path] = None
        else:
            os.makedirs(os.path.dirname(p), exist_ok=True)
            with open(os.path.join(BLOBS, want), 'rb') as f, open(p, 'wb') as g:
                g.write(f.read())
            APPLIED[path] = want
        n += 1
    return n


def run(cmd, cwd, timeout_s):
    env = dict(os.environ, CI='true')
    t0 = time.time(); r0 = resource.getrusage(resource.RUSAGE_CHILDREN)
    p = subprocess.Popen(['bash', '-c', cmd], cwd=os.path.normpath(os.path.join(WS, cwd)), env=env, stdin=subprocess.DEVNULL,
                         stdout=subprocess.PIPE, stderr=subprocess.PIPE, start_new_session=True)
    timed_out = False
    try:
        out, err = p.communicate(timeout=timeout_s)
    except subprocess.TimeoutExpired:
        timed_out = True
        try: os.killpg(p.pid, signal.SIGKILL)
        except OSError: pass
        out, err = p.communicate()
    r1 = resource.getrusage(resource.RUSAGE_CHILDREN)
    rc = p.returncode if p.returncode >= 0 else 128 - p.returncode
    return dict(exit=rc, stdout=out.decode('utf8', 'replace'), stderr=err.decode('utf8', 'replace'), ms=round((time.time() - t0) * 1000, 2),
                how='cold', detail=dict(cpu_s=round(r1.ru_utime + r1.ru_stime - r0.ru_utime - r0.ru_stime, 3), timed_out=timed_out))


class H(BaseHTTPRequestHandler):
    protocol_version = 'HTTP/1.1'
    def log_message(self, *a): pass
    def send(self, code, obj):
        b = json.dumps(obj).encode()
        self.send_response(code); self.send_header('Content-Type', 'application/json'); self.send_header('Content-Length', str(len(b)))
        self.end_headers(); self.wfile.write(b)
    def body(self):
        n = int(self.headers.get('Content-Length') or 0)
        return self.rfile.read(n) if n else b''
    def auth(self):
        if self.headers.get('Authorization') == 'Bearer ' + TOKEN: return True
        self.body(); self.send(401, {'error': 'unauthorized'}); return False
    def do_GET(self):
        if self.path.startswith('/health'): return self.send(200, {'ok': True})
        if not self.auth(): return
        if self.path.startswith('/stats'):
            cpu = open('/proc/stat').readline().split()
            return self.send(200, dict(STATS, vm_cpu_s=(int(cpu[1]) + int(cpu[2]) + int(cpu[3])) / os.sysconf('SC_CLK_TCK'), ncpu=os.cpu_count()))
        self.send(404, {'error': 'not found'})
    def do_PUT(self):
        if not self.auth(): return
        data = self.body(); h = self.path.rsplit('/', 1)[-1]
        if hashlib.sha256(data).hexdigest() != h: return self.send(400, {'error': 'sha mismatch'})
        with open(os.path.join(BLOBS, h), 'wb') as f: f.write(data)
        self.send(200, {'ok': True})
    def do_POST(self):
        if not self.auth(): return
        try:
            req = json.loads(self.body() or b'{}')
            if self.path.startswith('/exec'):
                delta = req.get('delta') or {}
                missing = [h for h in delta.values() if h and not os.path.exists(os.path.join(BLOBS, h))]
                if missing: return self.send(409, {'error': 'missing blobs', 'missing': missing})
                with LOCK: n = apply(delta)
                res = run(req['cmd'], req.get('cwd') or '.', float(req.get('timeout_s') or 600))
                res['detail']['applied'] = n
                with LOCK:
                    STATS['calls'] += 1; STATS['ms'] += res['ms']; STATS['cpu_s'] += res['detail']['cpu_s']; STATS['by_how']['cold'] += 1
                return self.send(200, res)
            self.send(404, {'error': 'not found'})
        except Exception as e:
            self.send(500, {'error': repr(e)[:2000]})


if __name__ == '__main__':
    port = int(sys.argv[1]) if len(sys.argv) > 1 else 8791
    import socket
    class S6(ThreadingHTTPServer):
        address_family = socket.AF_INET6
        daemon_threads = True
    srv = S6(('::', port), H)
    print('plaind on :%d' % port, flush=True)
    srv.serve_forever()
