#!/usr/bin/env python3
"""redteam/run.py: run every case in redteam/cases against (a) the real command, cold, in base+delta and (b) the owner's handler.
On a keel-base Boat sandbox (cases + this file in /home/user/red):
  python3 run.py cold    [--jobs 5] [--shard i/n] [--targets test,typecheck,...]   -> results/cold/<coldkey>.json
      real command in a private mount namespace: overlayfs over /home/user/excalidraw (delta applied in the upper), tmpfs /tmp
  python3 run.py handler [--targets ...]                                             -> results/handler/<id>.json
      POST /run to the handlers on 127.0.0.1 (testd :7091, warm tsc :7081/:7082, native :7095, rw-lint :7093, bearer ./tok);
      target "shim" = the same namespace as cold with rewrite's eslint-shim bound over node_modules/.bin/eslint
Locally:  python3 redteam/compare.py   -> results/summary.json, results/cases.jsonl, results/claims.json
"""
import json, os, sys, subprocess, hashlib, base64, time, threading, shlex, glob, urllib.request, urllib.error, signal
from concurrent.futures import ThreadPoolExecutor
from http.server import ThreadingHTTPServer, BaseHTTPRequestHandler
HERE = os.path.dirname(os.path.abspath(__file__))
REPO = '/home/user/excalidraw'
CAP = 300000
OV = os.environ.get('RED_OV', '/var/tmp/red-ov')   # overlay upper/work dirs: must be on a real filesystem (not FUSE/overlay)
def coldkey(c): return hashlib.sha1(json.dumps([c['cmd'], c['cwd'], c['env'], c['delta']], sort_keys=True).encode()).hexdigest()[:16]
def cbytes(v):
    if isinstance(v, str): return v.encode('utf8')
    if isinstance(v, dict) and 'b64' in v: return base64.b64decode(v['b64'])
    return None
def load(targets=None):
    cs = [json.load(open(f)) for f in sorted(glob.glob(os.path.join(HERE, 'cases', '*.json')))]
    return [c for c in cs if not targets or c['target'] in targets]

def ns_main(casefile, outfile, shim, U):
    c = json.load(open(casefile))
    sh = lambda a: subprocess.check_call(a)
    sh(['mount', '--make-rprivate', '/'])
    sh(['mount', '-t', 'overlay', 'overlay', '-o', 'lowerdir=%s,upperdir=%s/up,workdir=%s/wk' % (REPO, U, U), REPO])
    sh(['mount', '-t', 'tmpfs', '-o', 'mode=1777', 'tmpfs', '/tmp'])
    st = os.stat(REPO + '/package.json'); uid, gid = st.st_uid, st.st_gid
    for p, v in c['delta'].items():
        full = os.path.join(REPO, p)
        if v is None:
            if os.path.lexists(full): os.remove(full)
            continue
        d = os.path.dirname(full); mk = []
        while not os.path.isdir(d): mk.append(d); d = os.path.dirname(d)
        for x in reversed(mk): os.mkdir(x); os.chown(x, uid, gid)
        if isinstance(v, dict) and 'symlink' in v:
            if os.path.lexists(full): os.remove(full)
            os.symlink(v['symlink'], full); os.lchown(full, uid, gid); continue
        open(full, 'wb').write(cbytes(v)); os.chown(full, uid, gid)
    if shim: sh(['mount', '--bind', '/home/user/rwlint/eslint-shim', REPO + '/node_modules/.bin/eslint'])
    envs = ['-u', 'CI'] + ['%s=%s' % kv for kv in c['env'].items()]
    t = time.time()
    p = subprocess.Popen(['sudo', '-u', 'user', '-H', 'env'] + envs + ['bash', '-lc', c['cmd']], cwd=os.path.join(REPO, c['cwd']),
                         stdin=subprocess.DEVNULL, stdout=subprocess.PIPE, stderr=subprocess.PIPE, start_new_session=True)
    try: so, se = p.communicate(timeout=900); to = False
    except subprocess.TimeoutExpired:
        os.killpg(p.pid, signal.SIGKILL); so, se = p.communicate(); to = True
    ms = round((time.time() - t) * 1000)
    json.dump(dict(exit=p.returncode, stdout=so.decode('utf8', 'replace')[-CAP:], stderr=se.decode('utf8', 'replace')[-CAP:], ms=ms, harness_timeout=to), open(outfile, 'w'))

def ns_run(c, out, shim):
    subprocess.run(['sudo', 'mkdir', '-p', OV]); subprocess.run(['sudo', 'chmod', '1777', OV]); os.makedirs('/home/user/red/tmpcases', exist_ok=True)
    U = OV + '/%s-%d-%d' % (c['id'][:20], os.getpid(), threading.get_ident() % 100000)
    os.makedirs(U + '/up'); os.makedirs(U + '/wk')
    cf = '/home/user/red/tmpcases/%s-%d.json' % (c['id'], shim); json.dump(c, open(cf, 'w'))
    r = subprocess.run(['sudo', 'unshare', '-m', 'python3', os.path.abspath(__file__), '_ns', cf, out, str(shim), U], capture_output=True, text=True)
    subprocess.run(['sudo', 'rm', '-rf', U])
    if r.returncode != 0 or not os.path.exists(out):
        json.dump(dict(exit=None, stdout='', stderr='', ms=0, harness_error=(r.stderr or r.stdout)[-2000:]), open(out, 'w'))
    else: subprocess.run(['sudo', 'chown', 'user', out])

def cold(args):
    jobs = int(args.get('--jobs', 5)); shard = args.get('--shard'); OUTD = args.get('--out', 'cold'); os.makedirs(HERE + '/results/' + OUTD, exist_ok=True)
    todo = {}
    for c in load(args.get('--targets')):
        k = coldkey(c)
        if args.get('--ids') and not any(c['id'].startswith(x) for x in args['--ids'].split(',')): continue
        if shard:
            i, n = map(int, shard.split('/'))
            if int(k, 16) % n != i: continue
        if not os.path.exists('%s/results/%s/%s.json' % (HERE, OUTD, k)): todo.setdefault(k, c)
    print('cold todo', len(todo), flush=True)
    def one(kc):
        k, c = kc; ns_run(c, '%s/results/%s/%s.json' % (HERE, OUTD, k), 0); print('cold', c['id'], flush=True)
    order = sorted(todo.items(), key=lambda kc: (0 if 'pnpm test:app --watch=false' == kc[1]['cmd'] or kc[1]['cmd'].endswith(' .') or 'test:code' in kc[1]['cmd'] else 1, kc[1]['id']))
    with ThreadPoolExecutor(jobs) as ex: list(ex.map(one, order))

TOKEN = None
def post(url, body, timeout=600):
    t = time.time()
    rq = urllib.request.Request(url, data=json.dumps(body).encode(), headers={'Authorization': 'Bearer ' + TOKEN, 'content-type': 'application/json'})
    try:
        r = urllib.request.urlopen(rq, timeout=timeout); code = r.status; txt = r.read().decode('utf8', 'replace')
    except urllib.error.HTTPError as e: code = e.code; txt = e.read().decode('utf8', 'replace')
    except Exception as e: code = 0; txt = json.dumps({'error': 'transport: %r' % e})
    ms = round((time.time() - t) * 1000)
    try: j = json.loads(txt)
    except Exception: j = {'raw': txt[:2000]}
    return code, j, ms
def shape(code, j, ms):
    if code == 200 and isinstance(j, dict) and 'exit' in j:
        return dict(status='answered', http=code, exit=j.get('exit'), stdout=(j.get('stdout') or '')[-CAP:], stderr=(j.get('stderr') or '')[-CAP:], ms=ms, how=j.get('how'),
                    detail=json.dumps(j.get('detail'))[:1500])
    if code == 422: return dict(status='declined', http=code, ms=ms, reason=json.dumps(j)[:400])
    return dict(status='error', http=code, ms=ms, reason=json.dumps(j)[:600])
BLOBS = {}
BPORT = int(os.environ.get('RED_BLOB_PORT', '8999'))
class BH(BaseHTTPRequestHandler):
    def log_message(self, *a): pass
    def do_GET(self):
        b = BLOBS.get(self.path.rsplit('/', 1)[-1])
        if b is None: self.send_response(404); self.end_headers(); return
        self.send_response(200); self.send_header('content-length', str(len(b))); self.end_headers(); self.wfile.write(b)
URLS = {'test': ['http://127.0.0.1:7091/run'] * 2, 'typecheck': ['http://127.0.0.1:7081/run', 'http://127.0.0.1:%s/run' % os.environ.get('RED_TSC2', '7082')], 'native': ['http://127.0.0.1:7095/run'] * 2,
        'lint': ['http://127.0.0.1:7093/run'] * 2, 'shim': [None, None]}
def handler(args):
    global TOKEN
    TOKEN = open(HERE + '/tok').read().strip(); os.makedirs(HERE + '/results/handler', exist_ok=True)
    cases = load(args.get('--targets'))
    if args.get('--phase'): cases = [c for c in cases if str(c.get('phase', 1)) == args['--phase']]
    if args.get('--ids'): cases = [c for c in cases if any(c['id'].startswith(x) for x in args['--ids'].split(','))]
    for c in cases:
        for v in c['delta'].values():
            b = cbytes(v)
            if b is not None: BLOBS[hashlib.sha256(b).hexdigest()] = b
    srv = ThreadingHTTPServer(('127.0.0.1', BPORT), BH); threading.Thread(target=srv.serve_forever, daemon=True).start()
    def body(c):
        delta = {}
        for p, v in c['delta'].items():
            if isinstance(v, dict) and 'symlink' in v: continue
            delta[p] = None if v is None else hashlib.sha256(cbytes(v)).hexdigest()
        tool = {'test': 'test', 'typecheck': 'typecheck', 'native': 'typecheck', 'lint': 'lint'}[c['target']]
        b = dict(tool=tool, argv=[], cwd=c['cwd'], delta=delta, blob_url='http://127.0.0.1:%d/blob/' % BPORT)
        if c['target'] in ('test', 'typecheck'): b['cmd'] = c['cmd']
        return b
    def one(c, url):
        out = '%s/results/handler/%s.json' % (HERE, c['id'])
        if os.path.exists(out): return
        if c['target'] == 'shim':
            tmp = out + '.ns'; ns_run(c, tmp, 1); r = json.load(open(tmp)); os.unlink(tmp)
            r = dict(status='answered' if r.get('exit') is not None else 'error', how='shim', **r)
        elif c.get('twice'):
            box = {}
            th = threading.Thread(target=lambda: box.update(b=shape(*post(url, body(c))))); th.start()
            r = shape(*post(url, body(c))); th.join(); r['second'] = box.get('b')
        else: r = shape(*post(url, body(c)))
        json.dump(r, open(out, 'w')); print('handler', c['id'], r['status'], r.get('exit'), r.get('ms'), flush=True)
    def lane(target, i):
        mine = [c for c in cases if c['target'] == target]
        for c in mine[i::2]:
            try: one(c, URLS[target][i])
            except Exception as e: print('ERR', c['id'], repr(e), flush=True)
    ths = [threading.Thread(target=lane, args=(t, i)) for t in URLS for i in (0, 1)]
    for t in ths: t.start()
    for t in ths: t.join()

if __name__ == '__main__':
    mode = sys.argv[1]
    if mode == '_ns': ns_main(sys.argv[2], sys.argv[3], int(sys.argv[4]), sys.argv[5]); sys.exit(0)
    a = sys.argv[2:]; args = {a[i]: a[i + 1] for i in range(0, len(a) - 1, 2)}
    if '--targets' in args: args['--targets'] = set(args['--targets'].split(','))
    {'cold': cold, 'handler': handler}[mode](args)
