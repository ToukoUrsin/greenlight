#!/usr/bin/env python3
"""burst head (bvt): spreads the test-file units of ONE vitest call over every machine of the fleet, then renders one
full-run report locally with warm's renderer (warm/vtworker.mjs /run with inject), so the output is the same bytes the
single warm worker (and, after normalize, the cold CLI run) would print.

Serves two faces:
  [::]:7790 (bearer)       POST /burst {delta_text:{rel:text|null} | delta:{rel:sha|null}+blob_url, files:[..]|"all", inject:{},
                           only, machines:k, mode:"lpt"|"chunks", chunk:n} -> vtworker /run shape + detail (per machine timings)
                           GET /stats
  127.0.0.1:7791..779N     the vtworker API itself (/run {delta,files,inject,only}, /render, /importers, GET /) so warm/testd.py
                           can use the fleet unchanged: WORKERS=7791,7792 python3 testd.py (selection -> memo -> burst).
Scheduling: unit = one test file (same unit as warm's selection + memo). Cost estimate per file = last measured
(prepare+environment+setup+collect+tests ms, from the agent), seeded from a cold JSON-reporter run (costs.json).
lpt: longest-first, each file to the machine with the least (outstanding fleet load + assigned) -> one batch per machine.
chunks: shared longest-first queue, each machine pulls <chunk> files at a time when its worker frees (work stealing).
Unhandled errors in a remote unit -> those files re-run on the local render worker (so the report carries the errors)."""
import json, os, sys, time, threading, hashlib, urllib.request, urllib.error, collections, socket, select, uuid
from http.server import ThreadingHTTPServer, BaseHTTPRequestHandler
HERE = os.path.dirname(os.path.abspath(__file__))
TOKEN = open(os.environ.get('TOKEN_FILE', os.path.join(HERE, 'token'))).read().strip()
FLEET = [u for u in os.environ.get('FLEET', '').split(',') if u]      # agent URLs http://[ip]:7800
RENDER = int(os.environ.get('RENDER', '7712'))                        # local vtworker used for rendering
COSTS = {}
try: COSTS.update(json.load(open(os.path.join(HERE, 'costs.json'))))
except Exception: pass
CLOCK = threading.Lock()
LOAD = collections.Counter()         # outstanding estimated ms per machine (all concurrent requests)
BUSY = collections.Counter()         # outstanding batches per machine
STATS = collections.Counter(); LOG = []
DEFAULT_COST = 3000
THREADS = int(os.environ.get('THREADS', '8'))
BUSY_MS = float(os.environ.get('BUSY_MS', '20000'))   # /run answers 503 busy when the fleet queue is longer: caller runs locally
# per machine slowness (1 = fam-26 large). Static, from cold runs of the full suite on each host type (w0 fam 25: 102 s vs 62 s).
SLOW = collections.defaultdict(lambda: 1.0)
for i, x in enumerate(os.environ.get('SLOW', '').split(',')):
    if x: SLOW[i] = float(x)
LEARNED = os.path.join(HERE, 'costs-learned.json')
try: COSTS.update(json.load(open(LEARNED)))
except Exception: pass

def est(f):
    return COSTS.get(f, DEFAULT_COST)

def post(url, body, timeout=1800, auth=True):
    h = {'content-type': 'application/json'}
    if auth: h['Authorization'] = 'Bearer ' + TOKEN
    rq = urllib.request.Request(url, data=json.dumps(body).encode(), headers=h)
    return json.loads(urllib.request.urlopen(rq, timeout=timeout).read())

def get(url, timeout=10, auth=True):
    rq = urllib.request.Request(url, headers={'Authorization': 'Bearer ' + TOKEN} if auth else {})
    return json.loads(urllib.request.urlopen(rq, timeout=timeout).read())

def wcall(port, path, body=None, timeout=1800):
    if body is None: return get('http://127.0.0.1:%d%s' % (port, path), auth=False)
    return post('http://127.0.0.1:%d%s' % (port, path), body, timeout, auth=False)

RREPO = [None]
RLOCK = threading.Lock()   # the render worker is one process (serial anyway); keep the queue visible
BLOBS = {}
def blob(url, s):
    if s in BLOBS: return BLOBS[s]
    rq = urllib.request.Request(url.rstrip('/') + '/' + s, headers={'Authorization': 'Bearer ' + TOKEN})
    b = urllib.request.urlopen(rq, timeout=60).read()
    if hashlib.sha256(b).hexdigest() != s: raise ValueError('blob sha mismatch')
    BLOBS[s] = b.decode('utf8', 'surrogateescape'); return BLOBS[s]

CANCELLED = set()
def cancel(req):
    CANCELLED.add(req); STATS['cancelled'] += 1
    for u in FLEET:
        try: post(u + '/cancel', {'req': req}, timeout=5)
        except Exception: pass

def run_batch(m, delta, files, out, timing, req=None):
    t0 = time.time()
    if req in CANCELLED: out['_cancelled'] = True; return
    try:
        r = post(FLEET[m] + '/units', {'delta': delta, 'files': files, 'req': req})
        if 'error' in r: raise RuntimeError(r['error'][:500])
    except Exception as e:
        if req in CANCELLED: out['_cancelled'] = True; return
        timing.append(dict(m=m, files=len(files), error=repr(e)[:300])); out['_failed'] += files; return
    t1 = time.time()
    with CLOCK:
        for f, c in (r.get('costs') or {}).items():
            if c: COSTS[f] = c / SLOW[m]   # store machine-normalised cost
        try: json.dump(COSTS, open(LEARNED + '.tmp', 'w')); os.replace(LEARNED + '.tmp', LEARNED)
        except Exception: pass
    rr = r.get('repo')
    rp = RREPO[0]
    def fixp(v):   # results carry the worker's absolute worktree path; the render worker has its own
        if not v or not rr or rr == rp: return v
        return json.loads(json.dumps(v).replace(rr + '/', rp + '/').replace(rr + '"', rp + '"'))
    out.update({f: fixp(v) for f, v in (r.get('results') or {}).items()})
    if r.get('unhandled_errors'): out['_errfiles'] += files
    timing.append(dict(m=m, files=len(files), est_ms=sum(est(f) for f in files), wall_ms=round((t1 - t0) * 1000),
                       run_ms=r.get('run_ms'), queue_ms=r.get('queue_ms'), rerun_ms=(r.get('wdetail') or {}).get('rerun_ms')))

def burst(delta, files, k=None, mode='lpt', chunk=8, mids=None, req=None):
    ms = list(mids) if mids else sorted(range(len(FLEET)), key=lambda m: SLOW[m])[:k or len(FLEET)]
    out = {'_failed': [], '_errfiles': []}; timing = []
    order = sorted(files, key=lambda f: -est(f))
    if mode == 'lpt':
        with CLOCK:
            assign = {m: [] for m in ms}; acc = {m: LOAD[m] for m in ms}
            for f in order:
                m = min(ms, key=lambda m: acc[m] + est(f) * SLOW[m]); assign[m].append(f); acc[m] += est(f) * SLOW[m]
            added = {m: sum(est(f) for f in assign[m]) for m in ms}   # remember: est() changes as costs are learned
            for m in ms: LOAD[m] += added[m]
        th = [threading.Thread(target=run_batch, args=(m, delta, fs, out, timing, req)) for m, fs in assign.items() if fs]
        for t in th: t.start()
        for t in th: t.join()
        with CLOCK:
            for m in ms: LOAD[m] -= added[m]
    else:
        q = collections.deque(order); ql = threading.Lock()
        def pull(m):
            while True:
                with ql:
                    if not q: return
                    fs = [q.popleft() for _ in range(min(chunk, len(q)))]
                with CLOCK: add = sum(est(f) for f in fs); LOAD[m] += add
                run_batch(m, delta, fs, out, timing, req)
                with CLOCK: LOAD[m] -= add
        # least-loaded machines start pulling first
        with CLOCK: ms = sorted(ms, key=lambda m: LOAD[m])
        th = [threading.Thread(target=pull, args=(m,)) for m in ms]
        for t in th: t.start()
        for t in th: t.join()
    return out, timing

class Cancelled(Exception): pass

def busy_ms():
    """estimated wait before a new request's first batch could start: least-loaded machine's outstanding est ms / threads"""
    with CLOCK: return min((LOAD[m] for m in range(len(FLEET))), default=0) / THREADS

import re
# redteam B1 (status/redteam.md): a delta touching test/build config restarts Vite under a warm worker and poisons it for every later
# session; B4: a new file shadowing a module (range.js next to range.ts). Both classes are declined (422), the caller runs cold.
CONFIG_RE = re.compile(r'(^|/)((vitest|vite)\.(config|workspace)\.[\w.]+|vitest\.workspace\.\w+|setupTests\.\w+|package\.json|'
                       r'tsconfig[\w.-]*\.json|pnpm-lock\.yaml|pnpm-workspace\.yaml|\.npmrc|\.env[\w.-]*|\.babelrc[\w.]*|'
                       r'babel\.config\.\w+|postcss\.config\.\w+|\.browserslistrc)$|(^|/)node_modules/|(^|/)__snapshots__/')
class Declined(Exception): pass
def decline_reason(delta):
    for p, t in (delta or {}).items():
        if CONFIG_RE.search(p): return 'config-or-snapshot file in delta: ' + p
        if p.startswith('/') or '..' in p.split('/'): return 'path outside repo: ' + p
        base = RREPO[0]
        if t is not None and base and not os.path.exists(os.path.join(base, p)):
            d, stem = os.path.split(os.path.join(base, p)); stem = os.path.splitext(stem)[0]
            if os.path.isdir(d) and any(os.path.splitext(x)[0] == stem for x in os.listdir(d)):
                return 'new file next to a module of the same name (resolution may change): ' + p
    return None

def run_like_vtworker(q, k=None, mode='lpt', chunk=8, mids=None, req=None):
    """vtworker /run semantics over the fleet: run q.files with q.delta, merge q.inject, render with q.only."""
    t0 = time.time()
    files = list(q.get('files') or [])
    delta = q.get('delta') or {}
    why = decline_reason(delta)
    if why: STATS['declined'] += 1; raise Declined(why)
    res, timing = burst(delta, files, k, mode, chunk, mids, req) if files else ({'_failed': [], '_errfiles': []}, [])
    t1 = time.time()
    if res.pop('_cancelled', False) or req in CANCELLED: raise Cancelled(req)
    local = sorted(set(res.pop('_failed')) | set(res.pop('_errfiles')))
    inject = dict(q.get('inject') or {})
    for f, v in res.items():
        if f not in local and v: inject[f] = {'file': v['file'], 'snap': v['snap'], 'logs': v.get('logs') or []}
    with RLOCK:
        t2 = time.time()
        r = wcall(RENDER, '/run', {'delta': delta, 'files': local, 'inject': inject, 'only': q.get('only')})
    t3 = time.time()
    results = dict(r.get('results') or {})
    for f, v in res.items():
        if f not in local: results[f] = v
    r['results'] = results
    d = dict(burst_ms=round((t1 - t0) * 1000), render_wait_ms=round((t2 - t1) * 1000), render_ms=round((t3 - t2) * 1000),
             local_rerun=local, machines=len(set(x['m'] for x in timing)), batches=timing, mode=mode, files=len(files))
    r['detail'] = dict(r.get('detail') or {}, burst=d)
    STATS['calls'] += 1; STATS['files'] += len(files); STATS['local_rerun'] += len(local)
    LOG.append(dict(t=time.strftime('%H:%M:%S'), files=len(files), k=k, mode=mode, burst_ms=d['burst_ms'], render_ms=d['render_ms']))
    del LOG[:-200]
    return r

class Pub(BaseHTTPRequestHandler):
    def log_message(self, *a): pass
    def reply(self, code, obj):
        b = json.dumps(obj).encode(); self.send_response(code); self.send_header('content-type', 'application/json')
        self.send_header('content-length', str(len(b))); self.end_headers(); self.wfile.write(b)
    def do_GET(self):
        if self.headers.get('Authorization') != 'Bearer ' + TOKEN: return self.reply(401, {'error': 'bearer required'})
        if self.path.startswith('/vt'):
            try: return self.reply(200, dict(wcall(RENDER, '/'), busy_ms=round(busy_ms()), fleet=len(FLEET)))
            except Exception as e: return self.reply(500, {'error': repr(e)})
        fl = {}
        for i, u in enumerate(FLEET):
            try: a = get(u + '/'); fl[i] = dict(url=u, ready=all(w.get('ready') for w in a['workers'].values()), served=a['served'], busy_ms=a['busy_ms'])
            except Exception as e: fl[i] = dict(url=u, error=repr(e)[:120])
        self.reply(200, dict(stats=STATS, load=LOAD, slow={m: round(SLOW[m], 3) for m in range(len(FLEET))}, fleet=fl, costs=len(COSTS), log=LOG[-20:]))
    def watch_hangup(self, req, done):
        """cancel the request's queued batches when the caller hangs up (cancellable units)"""
        s = self.connection
        while not done.is_set():
            try:
                r, _, _ = select.select([s], [], [], 0.5)
                if r and s.recv(1, socket.MSG_PEEK) == b'': cancel(req); return
            except Exception: return
    def do_POST(self):
        if self.headers.get('Authorization') != 'Bearer ' + TOKEN: return self.reply(401, {'error': 'bearer required'})
        done = threading.Event()
        try:
            q = json.loads(self.rfile.read(int(self.headers.get('content-length') or 0)) or b'{}')
            if self.path == '/cancel': cancel(q.get('req')); return self.reply(200, {'ok': True})
            if self.path in ('/importers', '/render'):
                with RLOCK: return self.reply(200, wcall(RENDER, self.path, q))
            if 'delta_text' in q: delta = q['delta_text']
            elif self.path == '/run' and 'blob_url' not in q: delta = q.get('delta') or {}      # vtworker semantics: contents inline
            else: delta = {p: (None if s is None else blob(q['blob_url'], s)) for p, s in (q.get('delta') or {}).items()}
            files = q.get('files') or []
            if files == 'all': files = sorted(COSTS)
            if self.path == '/run' and not q.get('wait') and files and busy_ms() > BUSY_MS:
                STATS['busy_503'] += 1
                return self.reply(503, {'error': 'busy', 'est_wait_ms': round(busy_ms())})
            req = q.get('req') or uuid.uuid4().hex
            threading.Thread(target=self.watch_hangup, args=(req, done), daemon=True).start()
            r = run_like_vtworker(dict(delta=delta, files=files, inject=q.get('inject') or {}, only=q.get('only')),
                                  q.get('machines'), q.get('mode', 'lpt'), q.get('chunk', 8), q.get('machine_ids'), req)
            if self.path != '/run' and not q.get('keep_results'): r.pop('results', None)
            self.reply(200, r)
        except Cancelled as e:
            self.reply(409, {'error': 'cancelled', 'req': str(e)})
        except Declined as e:
            self.reply(422, {'declined': str(e)})
        except Exception as e:
            import traceback; self.reply(500, {'error': repr(e), 'trace': traceback.format_exc()[-1500:]})
        finally:
            done.set()

class Loc(Pub):   # vtworker-compatible, localhost only, no auth (same trust as warm's vtworkers)
    def do_GET(self):
        try: self.reply(200, wcall(RENDER, '/'))
        except Exception as e: self.reply(500, {'error': repr(e)})
    def do_POST(self):
        try:
            q = json.loads(self.rfile.read(int(self.headers.get('content-length') or 0)) or b'{}')
            if self.path in ('/importers', '/render'):
                with RLOCK: return self.reply(200, wcall(RENDER, self.path, q))
            self.reply(200, run_like_vtworker(q, None, os.environ.get('MODE', 'lpt')))
        except Declined as e:
            self.reply(422, {'declined': str(e)})
        except Exception as e:
            import traceback; self.reply(500, {'error': repr(e), 'trace': traceback.format_exc()[-1500:]})

if __name__ == '__main__':
    class S6(ThreadingHTTPServer): address_family = socket.AF_INET6; daemon_threads = True
    class S4(ThreadingHTTPServer): daemon_threads = True
    for p in [int(x) for x in os.environ.get('LOCAL_PORTS', '7791,7792').split(',')]:
        threading.Thread(target=S4(('127.0.0.1', p), Loc).serve_forever, daemon=True).start()
    RREPO[0] = os.environ.get('RENDER_REPO', '/home/user/vt2')
    print('bvt fleet', FLEET, 'render repo', RREPO[0], 'render', RENDER, 'costs', len(COSTS), flush=True)
    S6(('::', int(os.environ.get('PORT', '7790'))), Pub).serve_forever()
