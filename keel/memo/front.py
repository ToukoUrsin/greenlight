#!/usr/bin/env python3
"""memo/front.py: one URL in front of N keeld machines. Session affinity (sha256(session) mod N), blobs fanned out to every
machine, handlers/peers/reset broadcast, /stats aggregated. Every keeld replicates its memo entries to its peers, so a result
computed on machine A is a hit on B.  usage: KEEL_BACKENDS=http://[ip]:8780,... PORT=8790 python3 front.py"""
import os, json, hashlib, threading, time, http.server, socketserver, http.client, urllib.parse, socket
TOKEN = open(os.environ.get('KEEL_TOKEN_FILE', '/var/keel/token')).read().strip()
BACKENDS = [u.rstrip('/') for u in os.environ['KEEL_BACKENDS'].split(',') if u]
PORT = int(os.environ.get('PORT', '8790'))
tl = threading.local()
LAT, LAT_LOCK = [], threading.Lock()
PER = {b: 0 for b in BACKENDS}
def conn(b):
    d = getattr(tl, 'c', None)
    if d is None: d = tl.c = {}
    c = d.get(b)
    if c is None:
        u = urllib.parse.urlparse(b)
        c = d[b] = http.client.HTTPConnection(u.hostname, u.port, timeout=3600)
        c.connect(); c.sock.setsockopt(socket.IPPROTO_TCP, socket.TCP_NODELAY, 1)
    return c
def call(b, method, path, body=None, headers=None, cancel=None):
    h = {'Authorization': 'Bearer ' + TOKEN}
    if body is not None: h['Content-Type'] = 'application/json'
    h.update(headers or {})
    for attempt in (0, 1):
        try:
            c = conn(b); c.request(method, path, body=body, headers=h); r = c.getresponse()
            return r.status, r.read(), r.getheader('Content-Type') or 'application/json'
        except (http.client.HTTPException, OSError):
            tl.c.pop(b, None)
            if attempt or (cancel and cancel.get('cancel')): raise
def pick(sid): return BACKENDS[int(hashlib.sha256(sid.encode()).hexdigest(), 16) % len(BACKENDS)]
def fanout(method, path, body):
    out = {}
    def one(b):
        try: out[b] = call(b, method, path, body)
        except Exception as e: out[b] = (502, json.dumps({'error': repr(e)}).encode(), 'application/json')
    ts = [threading.Thread(target=one, args=(b,)) for b in BACKENDS]
    [t.start() for t in ts]; [t.join() for t in ts]
    return out
def merge(a, b):
    for k, v in b.items():
        if isinstance(v, bool): continue
        if isinstance(v, (int, float)) and isinstance(a.get(k, 0), (int, float)): a[k] = a.get(k, 0) + v
        elif isinstance(v, dict): merge(a.setdefault(k, {}), v)
    return a
class H(http.server.BaseHTTPRequestHandler):
    protocol_version = 'HTTP/1.1'
    disable_nagle_algorithm = True
    def log_message(self, *a): pass
    def reply(self, code, raw, ctype='application/json'):
        self.send_response(code); self.send_header('Content-Type', ctype); self.send_header('Content-Length', str(len(raw)))
        self.send_header('Access-Control-Allow-Origin', '*'); self.end_headers(); self.wfile.write(raw)
    def auth(self):
        if self.headers.get('Authorization', '') == 'Bearer ' + TOKEN or ('token=' + TOKEN) in self.path: return True
        self.reply(401, b'{"error":"unauthorized"}'); return False
    def body(self):
        n = int(self.headers.get('Content-Length', 0) or 0)
        return self.rfile.read(n) if n else b''
    def do_GET(self):
        if self.path.startswith('/health'): return self.reply(200, json.dumps({'ok': True, 'backends': BACKENDS}).encode())
        if not self.auth(): return
        if self.path.startswith('/stats'):
            res = fanout('GET', self.path, None)
            agg, machines, recent = {}, {}, []
            for b, (st, raw, _) in res.items():
                try: s = json.loads(raw)
                except Exception: machines[b] = {'error': raw[:200].decode('utf8', 'replace')}; continue
                recent += s.pop('recent', [])
                machines[b] = {k: s.get(k) for k in ('calls', 'hits', 'by_how', 'mem_avail_mb', 'sessions', 'state_entries', 'memo_entries', 'replication', 'handler_busy', 'lintsplit')}
                for k in ('lintsplit', 'machine', 'handler_busy', 'mem_avail_mb', 'started', 'uptime_s'): s.pop(k, None)
                merge(agg, s)
            agg['recent'] = sorted(recent, key=lambda r: r.get('t', 0))[-50:]
            agg['machines'] = machines
            with LAT_LOCK: l = sorted(LAT[-2000:])
            if l: agg['front_added_ms'] = dict(n=len(l), p50=round(l[len(l) // 2], 2), p90=round(l[int(len(l) * .9)], 2), max=round(l[-1], 2))
            agg['affinity'] = PER
            return self.reply(200, json.dumps(agg).encode())
        if self.path.startswith('/handlers'):
            st, raw, ct = call(BACKENDS[0], 'GET', '/handlers'); return self.reply(st, raw, ct)
        if self.path.startswith('/blob/'):
            for b in BACKENDS:
                st, raw, ct = call(b, 'GET', self.path)
                if st == 200: return self.reply(200, raw, ct)
            return self.reply(404, b'{"error":"no blob"}')
        self.reply(404, b'{"error":"not found"}')
    def do_PUT(self):
        if not self.auth(): return
        data = self.body()
        res = fanout('PUT', self.path, data)
        bad = [(b, r[0]) for b, r in res.items() if r[0] != 200]
        if bad: return self.reply(bad[0][1], list(res.values())[0][1])
        self.reply(200, list(res.values())[0][1])
    def do_POST(self):
        if not self.auth(): return
        data = self.body()
        if self.path.startswith('/write'):
            try: sid = json.loads(data).get('session', '')
            except Exception: return self.reply(400, b'{"error":"bad json"}')
            st, raw, ct = call(pick(sid), 'POST', self.path, data); return self.reply(st, raw, ct)
        if self.path.startswith('/exec'):
            t0 = time.time()
            try: sid = json.loads(data).get('session', '')
            except Exception: return self.reply(400, b'{"error":"bad json"}')
            b = pick(sid); PER[b] += 1
            # a client that hangs up cancels the call: close the upstream connection, keeld kills the run and frees its slots
            flag = dict(cancel=False, done=False)
            def watch(sock=self.connection):
                import select
                while not flag['done']:
                    try:
                        r, _, _ = select.select([sock], [], [], 1.0)
                        if r and not flag['done']:
                            if sock.recv(1, socket.MSG_PEEK) == b'': break
                            time.sleep(1.0)
                    except (OSError, ValueError): break
                else: return
                flag['cancel'] = True
                c = up.get('c')
                try: c.sock.shutdown(socket.SHUT_RDWR)
                except Exception: pass
            up = dict(c=conn(b))
            threading.Thread(target=watch, daemon=True).start()
            try: st, raw, ct = call(b, 'POST', self.path, data, cancel=flag)
            except Exception:
                if flag['cancel']: self.close_connection = True; return
                raise
            finally: flag['done'] = True
            if flag['cancel']: self.close_connection = True; return
            if st == 200:
                try:
                    r = json.loads(raw); added = (time.time() - t0) * 1000 - r.get('ms', 0)
                    r.setdefault('detail', {})['machine'] = BACKENDS.index(b)
                    raw = json.dumps(r).encode()
                    with LAT_LOCK: LAT.append(added); del LAT[:-5000]
                except Exception: pass
            return self.reply(st, raw, ct)
        res = fanout('POST', self.path, data)   # handlers, peers, reset: every machine
        self.reply(200, json.dumps({b: json.loads(r[1] or b'{}') if r[0] == 200 else {'status': r[0]} for b, r in res.items()}).encode())
class S(socketserver.ThreadingMixIn, http.server.HTTPServer):
    daemon_threads = True; request_queue_size = 1024; allow_reuse_address = True
    address_family = socket.AF_INET6
if __name__ == '__main__':
    print('front on :%d -> %s' % (PORT, BACKENDS), flush=True)
    S(('::', PORT), H).serve_forever()
