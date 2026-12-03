#!/usr/bin/env python3
"""Tool handler (README contract) for resumable tools. Runs on the Boat sandbox next to keelres.py.

  POST /run {"tool":"lint","argv":["pnpm","test:code"],"delta":{"packages/x.ts":"<sha>"|null},"blob_url":"http://host/blob/"}
    -> {"exit","stdout","stderr","ms","how":"resume|cold-vm|memo|cold","detail":{...}}
  GET /stats
Every request needs "Authorization: Bearer <token>" (token file: ~/res/.keel-token or $KEEL_TOKEN).
A command is served by resume only if it was recorded before ("keelres.py run ID --cmd ..."); the recording is of the
base workspace, delta is the edit set. Unrecorded commands run cold in a clone of the idle template with delta applied.
  python3 serve.py [--port 7811] [--decline-over SECONDS]
--decline-over S (handler behind keeld): S = the caller's own cold time for the command. If the predicted resumed tail is
not below S, or nothing is reusable, answer HTTP 422 {"declined": why} at once so the caller runs its own cold path.
Stat rule: strict (any touch of an edited path is a dependency); per-tool exception vitest-env (keelres.PRESCAN).
"""
import os, sys, json, time, hashlib, argparse, urllib.request, glob, threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import keelres as K

REPO = '/home/user/excalidraw'
TOKEN = (os.environ.get('KEEL_TOKEN') or open(K.RES + '/.keel-token').read()).strip()
STATS = {'calls': 0, 'by_how': {}, 'ms_total': 0.0, 'skipped_s_total': 0.0}
LOCK = threading.Lock()
WEAK = set()
DECLINE_OVER = [None]
COLD_SCALE = [1.0]


def recorded():
    out, best = {}, {}
    for m in glob.glob(K.W + '/r/*/manifest.json'):
        try:
            j = json.load(open(m))
            c = ' '.join(j['cmd'].split())
            mt = os.path.getmtime(m)
            if j['checkpoints'] and (c not in best or mt > best[c]):      # several recordings of one command: newest wins
                best[c] = mt
                out[c] = j['id']
        except Exception:
            pass
    return out


def fetch(blob_url, sha):
    os.makedirs('/tmp/keel-blobs', exist_ok=True)
    p = '/tmp/keel-blobs/' + sha
    if not os.path.exists(p):
        req = urllib.request.Request(blob_url.rstrip('/') + '/' + sha, headers={'Authorization': 'Bearer ' + TOKEN})
        data = urllib.request.urlopen(req, timeout=30).read()
        if hashlib.sha256(data).hexdigest() != sha:
            raise RuntimeError('blob %s: content does not match its sha256' % sha)
        open(p + '.tmp', 'wb').write(data)
        os.rename(p + '.tmp', p)
    return p


def handle(req):
    t0 = time.time()
    # keeld's route() sends the whole command in "cmd" and argv = cmd.split()[2:]; the README contract sends argv only
    cmd = ' '.join((req.get('cmd') or ' '.join(req['argv'])).split())
    cwd = os.path.normpath(os.path.join(REPO, req.get('cwd', '.')))
    specs = []
    for path, sha in (req.get('delta') or {}).items():
        specs.append('%s=%s' % (os.path.normpath(os.path.join(REPO, path)), fetch(req['blob_url'], sha) if sha else 'DELETE'))
    rid = recorded().get(cmd)
    if rid is None and DECLINE_OVER[0] is not None:
        raise K.Declined('command not recorded: ' + cmd)
    if rid is None:
        out, so, se = K.do_run('srv-%d-%d' % (os.getpid(), threading.get_ident() % 100000), cmd, cwd, 0, edits=K.load_edits(specs),
                               trace=False, checkpoints=False, keep=False)
        res = {'exit': out['exit'], 'how': 'cold', 'detail': {'why': 'command not recorded yet'}}
    elif not specs:
        d = K.W + '/r/' + rid
        res, so, se = {'exit': json.load(open(d + '/manifest.json'))['exit'], 'how': 'memo', 'detail': {'why': 'empty delta'}}, open(d + '/stdout', 'rb').read(), open(d + '/stderr', 'rb').read()
    else:
        rule = 'vitest-env' if ('test:app' in cmd or 'vitest' in cmd) else None     # declared prescan rule, see keelres.PRESCAN
        ref = DECLINE_OVER[0]
        if ref is not None:      # the caller's cold time for THIS command: its machine is faster than the 2-vCPU microVM
            cs = json.load(open(K.W + '/r/' + rid + '/manifest.json')).get('cold_s')
            ref = min(ref, COLD_SCALE[0] * cs) if cs else ref
        res, so, se = K.do_rerun(rid, specs, weak=rid in WEAK, cid='srv-%s-%d' % (rid, threading.get_ident() % 100000), rule=rule,
                                 cold_ref=ref, decline=ref is not None)
    res['stdout'] = so.decode('utf8', 'replace')
    res['stderr'] = se.decode('utf8', 'replace')
    res['ms'] = round((time.time() - t0) * 1000, 1)
    with LOCK:
        STATS['calls'] += 1
        STATS['by_how'][res['how']] = STATS['by_how'].get(res['how'], 0) + 1
        STATS['ms_total'] += res['ms']
        STATS['skipped_s_total'] += (res.get('detail') or {}).get('skipped_s', 0) or 0
    return res


class H(BaseHTTPRequestHandler):
    def log_message(self, *a):
        pass

    def reply(self, code, obj):
        b = json.dumps(obj).encode()
        self.send_response(code)
        self.send_header('Content-Type', 'application/json')
        self.send_header('Content-Length', str(len(b)))
        self.end_headers()
        self.wfile.write(b)

    def auth(self):
        if self.headers.get('Authorization', '') != 'Bearer ' + TOKEN:
            self.reply(401, {'error': 'bearer token required'})
            return False
        return True

    def do_GET(self):
        if not self.auth():
            return
        if self.path == '/stats':
            self.reply(200, dict(STATS, recorded=recorded()))
        else:
            self.reply(404, {'error': 'not found'})

    def do_POST(self):
        if not self.auth():
            return
        if self.path != '/run':
            return self.reply(404, {'error': 'not found'})
        try:
            req = json.loads(self.rfile.read(int(self.headers.get('Content-Length', '0'))))
            self.reply(200, handle(req))
        except K.Declined as e:
            with LOCK:
                STATS['by_how']['declined'] = STATS['by_how'].get('declined', 0) + 1
            self.reply(422, {'declined': str(e)})
        except Exception as e:
            self.reply(500, {'error': repr(e)})


if __name__ == '__main__':
    ap = argparse.ArgumentParser()
    ap.add_argument('--port', type=int, default=7811)
    ap.add_argument('--weak-for', default='')
    ap.add_argument('--decline-over', type=float)
    ap.add_argument('--cold-scale', type=float, default=1.0, help="caller's cold time / microVM cold time for the same command (keeld large: 23.2 / 42.8 s measured)")
    a = ap.parse_args()
    DECLINE_OVER[0] = a.decline_over
    COLD_SCALE[0] = a.cold_scale
    WEAK.update(x for x in a.weak_for.split(',') if x)
    import socket

    class S6(ThreadingHTTPServer):
        address_family = socket.AF_INET6      # Boat sandboxes are reachable over public IPv6; v4-mapped works too
    S6(('::', a.port), H).serve_forever()
