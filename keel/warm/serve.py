#!/usr/bin/env python3
"""warm tool handler (README "Tool handler API"). Bearer token required.
POST /run {"tool":"typecheck"|"test","argv":[...],"delta":{path: sha256|null},"blob_url":"http://.../blob/"}
  -> {"exit","stdout","stderr","ms","how":"warm-clone"|"warm-proc","detail":{...}}
Backends: CELLD=http://127.0.0.1:7070 -> memory clone of celld template warm-tsc / warm-test per call;
          otherwise the local plain-process drivers (tsc_driver.js :7701, vitest_driver.mjs :7702), restored after each call.
usage: [CELLD=...] PORT=7080 python3 serve.py
"""
import hashlib, http.server, json, os, re, socketserver, sys, threading, time, urllib.request
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from frame import pnpm_frame
TOKEN = open(os.environ.get('KEEL_TOKEN_FILE', os.path.expanduser('~/.keel-token'))).read().strip()
CELLD = os.environ.get('CELLD')
TOOLS = {'typecheck': ('tc', 7701, os.environ.get('TPL_TC', 'warm-tsc')), 'test': ('vt', 7702, os.environ.get('TPL_VT', 'warm-test'))}
BLOBS = {}
lock = threading.Lock()  # plain-process drivers hold one mutable worktree: serialise (clones need no lock)
import queue, shellcmd
# typecheck pool: N warm tsc_driver processes, one worktree each (TSC_PORTS=7701,7703,...); a call takes a free one
TSC_POOL = queue.Queue()
for _p in (os.environ.get('TSC_PORTS') or '7701').split(','): TSC_POOL.put(int(_p))
TSC_RUNNERS = [(['pnpm', 'test:typecheck'], 'pnpm-script'), (['pnpm', 'run', 'test:typecheck'], 'pnpm-script'), (['npx', 'tsc'], 'bare'),
               (['pnpm', 'tsc'], 'bare'), (['pnpm', 'exec', 'tsc'], 'bare'), (['node_modules/.bin/tsc'], 'bare'), (['./node_modules/.bin/tsc'], 'bare'),
               (['yarn', 'tsc'], 'bare'), (['npx', '--no-install', 'tsc'], 'bare')]
TSC_OK_ARGS = [[], ['--noEmit'], ['-p', 'tsconfig.json'], ['--project', 'tsconfig.json'], ['--noEmit', '-p', 'tsconfig.json'], ['-p', 'tsconfig.json', '--noEmit'],
               ['-p', '.'], ['--noEmit', '-p', '.'], ['-p', '.', '--noEmit']]
STATS = {'calls': 0, 'declined': 0, 'ms': []}

def blob(url, sha):
    if sha in BLOBS: return BLOBS[sha]
    req = urllib.request.Request(url.rstrip('/') + '/' + sha, headers={'Authorization': 'Bearer ' + TOKEN})
    b = urllib.request.urlopen(req, timeout=60).read()
    if hashlib.sha256(b).hexdigest() != sha: raise ValueError('blob hash mismatch ' + sha)
    BLOBS[sha] = b
    return b

def post(url, body, auth=False, timeout=900):
    h = {'Authorization': 'Bearer ' + TOKEN} if auth else {}
    return json.loads(urllib.request.urlopen(urllib.request.Request(url, data=json.dumps(body).encode(), headers=h), timeout=timeout).read())

def run(q):
    t0 = time.time()
    tool = q.get('tool')
    if tool not in TOOLS: return 400, {'error': 'unsupported tool ' + str(tool)}
    if tool == 'test' and [a for a in q.get('argv') or [] if a not in ('--watch=false', '--run')]:
        return 400, {'error': 'only the full suite (argv [--watch=false]) is served warm'}
    pc = None
    if tool == 'typecheck' and not CELLD:
        if (q.get('cwd') or '.') not in ('.', './', ''): return 422, {'error': 'declined: cwd'}
        try: pc = shellcmd.parse(q.get('cmd') or 'pnpm test:typecheck', TSC_RUNNERS)
        except shellcmd.Decline as e: STATS['declined'] += 1; return 422, {'error': 'declined: %s' % e}
        if pc['args'] not in TSC_OK_ARGS: STATS['declined'] += 1; return 422, {'error': 'declined: tsc args %s' % pc['args']}
    short, port, tpl = TOOLS[tool]
    delta = {}
    # tsc options/inputs the warm checker loaded at start (red-team A: tsconfig edits were ignored, old options used) -> decline
    cfg = [p for p in (q.get('delta') or {}) if re.match(r'^(tsconfig.*\.json|jsconfig\.json|package\.json|pnpm-lock\.yaml|pnpm-workspace\.yaml|\.npmrc)$', os.path.basename(p)) or '/node_modules/' in '/' + p]
    if cfg: STATS['declined'] += 1; return 422, {'error': 'declined: config file in delta: %s' % cfg[0]}
    for p, sha in (q.get('delta') or {}).items():
        delta[p] = None if sha is None else blob(q['blob_url'], sha).decode('utf8')
    t1 = time.time()
    if CELLD:
        r = post(CELLD + '/run', {'template': tpl, 'files': delta, 'message': json.dumps({'paths': list(delta)}), 'timeout': 900}, auth=True)
        line = [l for l in r['stdout'].split('\n') if l.startswith('{')]
        if not line: return 502, {'error': 'clone gave no result', 'stdout': r['stdout'][-2000:], 'stderr': r['stderr'][-2000:]}
        w = json.loads(line[0]); w['detail']['celld'] = r.get('timings'); w['detail']['pages_dirtied'] = r.get('pages_dirtied'); how = 'warm-clone'
    else:
        if tool == 'typecheck':
            tw = time.time(); port = TSC_POOL.get()
            try: w = post('http://127.0.0.1:%d/check' % port, {'delta': delta, 'restore': True})
            finally: TSC_POOL.put(port)
            w.setdefault('detail', {})['pool_wait_ms'] = round((time.time() - tw) * 1000 - w.get('ms', 0), 1); w['detail']['driver'] = port
        else:
            with lock:
                w = post('http://127.0.0.1:%d/check' % port, {'delta': delta, 'restore': True})
        how = 'warm-proc'
    exit_ = w['exit']
    if pc is not None:
        if pc['kind'] == 'pnpm-script':
            pre = '$ tsc' + ''.join(' ' + a for a in pc['args']) + '\n'
            post_ = ('[ELIFECYCLE] Command failed with exit code %d.\n' % exit_) if exit_ else ''
            so, se, mt = w['stdout'] + post_, pre, pre + w['stdout'] + post_
        else:
            so, se, mt = w['stdout'], '', w['stdout']
        so, se, exit_ = shellcmd.finish(so, se, mt, exit_, pc)
    else:
        so, se = pnpm_frame(short, w['stdout'], w['exit']); se = se + (w.get('stderr') or '')
    d = w.get('detail', {}); d['blob_ms'] = round((t1 - t0) * 1000, 1)
    ms = round((time.time() - t0) * 1000); STATS['calls'] += 1; STATS['ms'].append(ms)
    return 200, {'exit': exit_, 'stdout': so, 'stderr': se, 'ms': ms, 'how': how, 'detail': d}

class H(http.server.BaseHTTPRequestHandler):
    def _send(self, code, obj):
        b = json.dumps(obj).encode(); self.send_response(code); self.send_header('content-type', 'application/json')
        self.send_header('content-length', str(len(b))); self.end_headers(); self.wfile.write(b)
    def do_GET(self):
        if self.path == '/health':
            m = sorted(STATS['ms']); q = lambda f: m[min(len(m) - 1, int(f * len(m)))] if m else None
            return self._send(200, {'ok': True, 'backend': 'celld' if CELLD else 'proc', 'tsc_pool_free': TSC_POOL.qsize(), 'calls': STATS['calls'], 'declined': STATS['declined'], 'p50_ms': q(.5), 'p95_ms': q(.95)})
        self._send(404, {})
    def do_POST(self):
        if self.headers.get('Authorization') != 'Bearer ' + TOKEN: return self._send(401, {'error': 'bad token'})
        if self.path != '/run': return self._send(404, {})
        try:
            q = json.loads(self.rfile.read(int(self.headers.get('content-length') or 0)) or b'{}')
            self._send(*run(q))
        except Exception as e:
            self._send(500, {'error': repr(e)})
    def log_message(self, *a): pass

class S(socketserver.ThreadingMixIn, http.server.HTTPServer):
    daemon_threads = True
    import socket; address_family = socket.AF_INET6
S(('::', int(os.environ.get('PORT', '7080'))), H).serve_forever()
