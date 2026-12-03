#!/usr/bin/env python3
"""keel client: one persistent HTTP(S) keep-alive connection to keeld.
Library:  c = Keel(url, token); c.exec('s1', 'git status', delta={...}) ; c.put_blob(bytes)
CLI:      keel exec [-s SESSION] [--mode auto|cold|strace|seccomp] [--json] -- CMD...
          keel bench-transport N      (per-call overhead of 'true' over one connection)
          keel stats
Env: KEEL_URL (default from memo/url), KEEL_TOKEN (default ../.keel-token)"""
import os, sys, json, time, hashlib, http.client, urllib.parse

HERE = os.path.dirname(os.path.abspath(__file__))
def default_url():
    if os.environ.get('KEEL_URL'): return os.environ['KEEL_URL']
    p = os.path.join(HERE, 'url')
    return open(p).read().strip() if os.path.exists(p) else 'http://localhost:8780'
def default_token():
    if os.environ.get('KEEL_TOKEN'): return os.environ['KEEL_TOKEN']
    return open(os.environ.get('KEEL_TOKEN_FILE', os.path.join(HERE, '..', '.keel-token'))).read().strip()

class Keel:
    def __init__(self, url=None, token=None, timeout=900):
        self.url = urllib.parse.urlparse(url or default_url())
        self.token = token or default_token(); self.timeout = timeout; self.conn = None
    def _c(self):
        if self.conn is None:
            C = http.client.HTTPSConnection if self.url.scheme == 'https' else http.client.HTTPConnection
            self.conn = C(self.url.hostname, self.url.port, timeout=self.timeout)
            self.conn.connect()
            import socket
            try: self.conn.sock.setsockopt(socket.IPPROTO_TCP, socket.TCP_NODELAY, 1)
            except OSError: pass
        return self.conn
    def req(self, method, path, body=None, raw=False):
        hdr = {'Authorization': 'Bearer ' + self.token, 'Connection': 'keep-alive'}
        if body is not None and not isinstance(body, bytes): body = json.dumps(body).encode(); hdr['Content-Type'] = 'application/json'
        for attempt in range(2):
            try:
                c = self._c(); c.request(method, path, body=body, headers=hdr)
                r = c.getresponse(); data = r.read()
                if r.status >= 400 and r.status != 409: raise RuntimeError('%s %s -> %d %s' % (method, path, r.status, data[:300]))
                return data if raw else json.loads(data)
            except (http.client.RemoteDisconnected, BrokenPipeError, ConnectionResetError, http.client.CannotSendRequest):
                self.conn = None
                if attempt: raise
    def put_blob(self, data):
        h = hashlib.sha256(data).hexdigest(); self.req('PUT', '/blob/' + h, data); return h
    def exec(self, session, cmd, cwd='.', delta=None, mode='auto', timeout_s=600, blobs=None):
        body = dict(session=session, cmd=cmd, cwd=cwd, delta=delta or {}, timeout_s=timeout_s, mode=mode)
        r = self.req('POST', '/exec', body)
        if isinstance(r, dict) and r.get('error') == 'missing blobs' and blobs:
            for h in r['missing']: self.put_blob(blobs[h])
            r = self.req('POST', '/exec', body)
        return r
    def stats(self): return self.req('GET', '/stats')

def main(a):
    if not a or a[0] in ('-h', '--help'): print(__doc__); return 0
    k = Keel()
    if a[0] == 'stats': print(json.dumps(k.stats(), indent=1)); return 0
    if a[0] == 'bench-transport':
        n = int(a[1]) if len(a) > 1 else 50; ts = []
        k.exec('transport', 'true', mode='cold')
        for _ in range(n):
            t = time.time(); r = k.exec('transport', 'true', mode=a[2] if len(a) > 2 else 'auto'); ts.append((time.time() - t) * 1000)
        ts.sort(); print(json.dumps(dict(n=n, p50_ms=round(ts[n // 2], 1), p90_ms=round(ts[int(n * .9)], 1), min_ms=round(ts[0], 1), server_ms_last=r['ms'], how_last=r['how'])))
        return 0
    if a[0] == 'exec':
        a = a[1:]; sess, mode, js, cwd = os.environ.get('KEEL_SESSION', 'cli'), 'auto', False, '.'
        while a and a[0] != '--':
            if a[0] == '-s': sess = a[1]; a = a[2:]
            elif a[0] == '--mode': mode = a[1]; a = a[2:]
            elif a[0] == '--cwd': cwd = a[1]; a = a[2:]
            elif a[0] == '--json': js = True; a = a[1:]
            else: break
        if a and a[0] == '--': a = a[1:]
        r = k.exec(sess, ' '.join(a), cwd=cwd, mode=mode)
        if js: print(json.dumps(r)); return 0
        sys.stdout.write(r.get('stdout', '')); sys.stderr.write(r.get('stderr', ''))
        sys.stderr.write('[keel how=%s ms=%.1f]\n' % (r.get('how'), r.get('ms', 0))) if os.environ.get('KEEL_VERBOSE') else None
        return r.get('exit', 1)
    print(__doc__); return 2

if __name__ == '__main__': sys.exit(main(sys.argv[1:]))
