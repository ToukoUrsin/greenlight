#!/usr/bin/env python3
"""cfgd: keel tool handler for tool "test" when the session state touches a CONFIG file (cfgtest/, 3.12.2026).
Warm processes are keyed by a config hash instead of one global base set:
  config hash = sha256 over the (path, content sha) of the session's config-class files that vitest reads AND that differ from base.
  no such file            -> hash "base": warm's certified base testd answers; files proven inert for vitest (lint/format config,
                             tsconfig edits outside the options vite/esbuild reads, package.json scripts not used by the command)
                             are stripped first, so a base worker never sees a changed config (red team B1).
  new hash                -> an own overlay (base + ONLY the config files of the hash), an own vtworker whose Vitest instance is
                             created from those files (lazy: no suite run at start) and an own testd (CFG_INSTANCE=1). The FIRST
                             call is answered by the real command run cold in base+delta (never slower than cold: it IS cold);
                             the new process runs the same request beside it and is CERTIFIED for that hash only if its answer
                             equals the cold one after normalize. Later calls: warm from that process (session edits on top).
  bound                   -> CFG_MAX processes per machine (RAM ~1-3 GB each), least recently used out.
  anything fails          -> HTTP 422 = keeld runs the real command cold (start failure, answer != cold, deps/lockfile/
                             node_modules edits, a changed script that the command runs, unknown root dotfile).
POST /run {tool:"test", cmd, cwd, delta:{path: sha|null}, blob_url} (or delta_text {path: text|null}); GET / = state. Bearer.
detail.config_hash, detail.config_call = "first (start-up)" | "warm" | "cold (config process starting)"."""
import json, os, re, sys, hashlib, threading, time, subprocess, urllib.request, urllib.error, signal, shutil, collections, uuid
from http.server import ThreadingHTTPServer, BaseHTTPRequestHandler
HERE = os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0, HERE)
import frame
BASE = os.environ.get('KEEL_BASE', '/var/keel/base' if os.path.isdir('/var/keel/base') else '/home/user/excalidraw')
PORT = int(os.environ.get('PORT', '7093'))
TOKEN_FILE = os.environ.get('TOKEN_FILE', os.path.join(HERE, '.keel-token'))
TOKEN = open(TOKEN_FILE).read().strip()
BASE_TESTD = os.environ.get('BASE_TESTD', 'http://127.0.0.1:7091')
MAX = int(os.environ.get('CFG_MAX', '2')); FORKS = int(os.environ.get('CFG_FORKS', '3'))
RUN, MNT = os.environ.get('CFG_RUN', '/var/tmp/cfgw'), os.environ.get('CFG_MNT', '/home/user/cfgw')
COVMAP = os.environ.get('COVMAP', '/home/user/warmtest/covmap.json')
ROOT = os.geteuid() == 0; SUDO = [] if ROOT else ['sudo']
assert ROOT, 'cfgd mounts overlays and runs the cold command in a namespace: start it with sudo (deploy.sh does)'
AS_USER = (['runuser', '-u', 'user', '--'] if ROOT else [])
def sha(s): return hashlib.sha256(s.encode('utf8', 'surrogateescape')).hexdigest()
class Decline(Exception): pass

# ---------------- file classes (what each one means for VITEST; measured by cfgtest/oracle.py, not assumed) ----------------
EXEMPT = re.compile(r'(?:^|/)node_modules/\.pnpm-workspace-state[^/]*\.json$|(?:^|/)node_modules/\.vite(?:/|$)|(?:^|/)node_modules/\.cache/|(?:^|/)\.eslintcache$|^coverage/')
DEPS = re.compile(r'(?:^|/)node_modules/|(?:^|/)(?:pnpm-lock\.yaml|pnpm-workspace\.yaml|\.npmrc|\.pnpmfile\.cjs)$')
LINT_ONLY = re.compile(r'(?:^|/)(?:\.eslintrc[^/]*|\.eslintignore|\.prettierrc[^/]*|\.prettierignore|prettier\.config\.[^/]+|\.editorconfig|\.lintstagedrc[^/]*|\.gitignore|\.gitattributes|\.dockerignore)$')
TSCONF = re.compile(r'(?:^|/)(?:tsconfig[^/]*\.json|jsconfig[^/]*\.json)$')
PKG = re.compile(r'(?:^|/)package\.json$')
VCFG = re.compile(r'(?:^|/)(?:vitest\.config\.[^/]+|vitest\.workspace\.[^/]+|vite\.config\.[^/]+|setupTests\.[^/]+|vitest\.setup\.[^/]+|\.env[^/]*|babel\.config\.[^/]+|\.babelrc[^/]*|postcss\.config\.[^/]+|\.postcssrc[^/]*|\.browserslistrc)$')
ROOT_DOT = re.compile(r'^\.[^/]+$')
# the compilerOptions vite hands to esbuild (vite:esbuild loadTsconfigJsonForFile + esbuild tsconfigRaw) plus what picks the file
ESB = ('alwaysStrict', 'baseUrl', 'experimentalDecorators', 'importsNotUsedAsValues', 'jsx', 'jsxFactory', 'jsxFragmentFactory', 'jsxImportSource',
       'paths', 'preserveValueImports', 'strict', 'target', 'useDefineForClassFields', 'verbatimModuleSyntax', 'emitDecoratorMetadata')
PKG_NOT_VITEST = ('scripts', 'eslintConfig', 'eslintIgnore', 'prettier', 'lint-staged', 'husky')
SCRIPTS_RUN = ('test', 'test:app', 'pretest', 'posttest', 'pretest:app', 'posttest:app')
def jsonc(text):
    out, i, n, ins = [], 0, len(text), False
    while i < n:
        ch = text[i]
        if ins:
            out.append(ch)
            if ch == '\\': out.append(text[i + 1:i + 2]); i += 1
            elif ch == '"': ins = False
        elif ch == '"': ins = True; out.append(ch)
        elif text.startswith('//', i):
            while i < n and text[i] != '\n': i += 1
            continue
        elif text.startswith('/*', i):
            j = text.find('*/', i + 2)
            if j < 0: raise ValueError('unterminated comment')
            i = j + 2; continue
        else: out.append(ch)
        i += 1
    return json.loads(re.sub(r',(\s*[}\]])', r'\1', ''.join(out)))
def ts_view(text):
    j = jsonc(text); co = j.get('compilerOptions') or {}
    return (j.get('extends'), j.get('references'), {k: co[k] for k in ESB if k in co})
def pkg_view(text):
    j = json.loads(text)
    return {k: v for k, v in j.items() if k not in PKG_NOT_VITEST}, {k: v for k, v in (j.get('scripts') or {}).items() if k in SCRIPTS_RUN}
def base_text(rel):
    try: return open(os.path.join(BASE, rel), encoding='utf8', errors='surrogateescape').read()
    except (FileNotFoundError, IsADirectoryError, NotADirectoryError): return None
def classify(dtext, cmd):
    """-> (cfg {rel: text|None}, inert [(rel, why)], rest {rel: text|None}); Decline = the real command cold."""
    cfg, inert, rest = {}, [], {}
    pnpm_script = bool(re.search(r'\bpnpm (?:run )?test(?::app)?\b', cmd))
    for p, c in sorted(dtext.items()):
        if EXEMPT.search(p): rest[p] = c; continue        # tool caches every session writes; testd ignores them
        old = base_text(p)
        if DEPS.search(p): raise Decline('dependency state changed (%s): no warm process without an install' % p)
        if LINT_ONLY.search(p): inert.append((p, 'lint/format/vcs config: vitest does not read it')); continue
        if TSCONF.search(p):
            try:
                if c is not None and old is not None and ts_view(c) == ts_view(old):
                    inert.append((p, 'tsconfig edit outside what vite/esbuild reads (extends, references, %s)' % ','.join(ESB[:4]) + ',..')); continue
            except Exception: pass
            cfg[p] = c; continue
        if PKG.search(p):
            try:
                if c is not None and old is not None:
                    (nv, ns), (ov, os_) = pkg_view(c), pkg_view(old)
                    if nv == ov:
                        if p == 'package.json' and pnpm_script and ns != os_: raise Decline('package.json script run by this command changed')
                        inert.append((p, 'package.json: only scripts/lint keys changed, none run by this command')); continue
            except Decline: raise
            except Exception: pass
            if p == 'package.json' and pnpm_script: raise Decline('root package.json changed under a pnpm script command')
            cfg[p] = c; continue
        if VCFG.search(p): cfg[p] = c; continue
        if ROOT_DOT.match(p): raise Decline('unknown root dotfile %s' % p)
        rest[p] = c
    return cfg, inert, rest

# ---------------- the real command, cold (first call of a hash) ----------------
def cold_start(dtext, cmd, cwd):
    U = os.path.join(RUN, 'cold-' + uuid.uuid4().hex[:10])
    subprocess.check_call(SUDO + ['mkdir', '-p', U + '/up', U + '/wk']); subprocess.check_call(SUDO + ['chmod', '777', U])
    cf, out = U + '/case.json', U + '/out.json'
    json.dump(dict(cmd=cmd, cwd=cwd, env={'CI': 'true'}, delta=dtext), open(cf, 'w'))
    p = subprocess.Popen(SUDO + ['unshare', '-m', 'python3', os.path.join(HERE, 'coldns.py'), cf, out, U, BASE], start_new_session=True,
                         stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.PIPE)
    return dict(p=p, U=U, out=out, t0=time.time())
def cold_wait(h):
    err = h['p'].communicate()[1]
    try:
        r = json.load(open(h['out']))
    except Exception: raise Decline('cold run in the handler failed: %s' % (err or b'')[-300:].decode('utf8', 'replace'))
    finally: subprocess.run(SUDO + ['rm', '-rf', h['U']])
    return r

# ---------------- config processes ----------------
INST, BAD, ILOCK = collections.OrderedDict(), collections.OrderedDict(), threading.Lock()
STATS = collections.Counter(); SEQ = [0]
def http(url, body=None, timeout=900):
    rq = urllib.request.Request(url, data=None if body is None else json.dumps(body).encode(), headers={'Authorization': 'Bearer ' + TOKEN, 'content-type': 'application/json'})
    try:
        r = urllib.request.urlopen(rq, timeout=timeout); return r.status, json.loads(r.read())
    except urllib.error.HTTPError as e:
        try: return e.code, json.loads(e.read())
        except Exception: return e.code, {'error': 'http %d' % e.code}
def free_port(p):
    import socket
    for q in list(range(p, p + 40)):
        s = socket.socket()
        try: s.bind(('127.0.0.1', q)); return q
        except OSError: continue
        finally: s.close()
    raise Decline('no free port for a config process')
class Inst:
    def __init__(self, h, cfg):
        SEQ[0] += 1
        self.h, self.cfg, self.state, self.ev, self.last, self.calls, self.busy = h, cfg, 'starting', threading.Event(), time.time(), 0, 0
        self.wport, self.tport = free_port(7730 + SEQ[0] % 20), free_port(7760 + SEQ[0] % 20)
        self.procs, self.err, self.cert, self.certifying, self.t0, self.start_ms = [], None, None, False, time.time(), None
        self.mnt, self.U = os.path.join(MNT, h), os.path.join(RUN, 'inst-' + h)
    def info(self): return dict(state=self.state, cert=self.cert, calls=self.calls, start_ms=self.start_ms, err=self.err, files=sorted(self.cfg), worker=self.wport,
                                idle_s=round(time.time() - self.last))
def kill_inst(inst):
    for p in inst.procs:
        try: os.killpg(p.pid, signal.SIGKILL)
        except Exception: subprocess.run(SUDO + ['pkill', '-9', '-g', str(p.pid)])
    time.sleep(0.3)
    subprocess.run(SUDO + ['umount', '-l', inst.mnt], capture_output=True); subprocess.run(SUDO + ['rm', '-rf', inst.U, inst.mnt], capture_output=True)
def boot(inst):
    try:
        st = os.stat(BASE + '/package.json'); own = '%d:%d' % (st.st_uid, st.st_gid)
        subprocess.run(SUDO + ['umount', '-l', inst.mnt], capture_output=True); subprocess.run(SUDO + ['rm', '-rf', inst.U], capture_output=True)
        subprocess.check_call(SUDO + ['mkdir', '-p', inst.U + '/up', inst.U + '/wk', inst.mnt, inst.U + '/log'])
        subprocess.check_call(SUDO + ['chown', own, inst.U + '/up', inst.U + '/log']); os.chmod(inst.U + '/up', os.stat(BASE).st_mode & 0o7777)
        subprocess.check_call(SUDO + ['mount', '-t', 'overlay', 'overlay', '-o', 'lowerdir=%s,upperdir=%s/up,workdir=%s/wk' % (BASE, inst.U, inst.U), inst.mnt])
        files = inst.U + '/log/cfg.json'
        with open(files, 'w') as fo: json.dump(inst.cfg, fo)
        os.chmod(files, 0o644)
        wr = ("import json,os,sys\nm=sys.argv[1]\nfor p,c in json.load(open(sys.argv[2])).items():\n f=os.path.join(m,p)\n"
              " if c is None:\n  os.path.lexists(f) and os.remove(f)\n else:\n  os.makedirs(os.path.dirname(f),exist_ok=True); open(f,'wb').write(c.encode('utf8','surrogateescape'))\n")
        subprocess.check_call(AS_USER + ['python3', '-c', wr, inst.mnt, files])
        logw = open(inst.U + '/log/vtworker.log', 'wb')
        cmd = 'cd %s && exec env REPO=%s PORT=%d VT_WORKERS=%d VT_LAZY=1 CI=true node %s/vtworker.mjs' % (inst.mnt, inst.mnt, inst.wport, FORKS, HERE)
        pw = subprocess.Popen(AS_USER + ['bash', '-lc', cmd], stdin=subprocess.DEVNULL, stdout=logw, stderr=subprocess.STDOUT, start_new_session=True); inst.procs.append(pw)
        end = time.time() + 240
        while True:
            if pw.poll() is not None: raise RuntimeError('vitest did not start from this config: ' + open(logw.name, 'rb').read()[-400:].decode('utf8', 'replace'))
            try:
                hj = json.loads(urllib.request.urlopen('http://127.0.0.1:%d/' % inst.wport, timeout=3).read())
                if hj.get('ready'):
                    if hj.get('repo') != inst.mnt or not hj.get('lazy'): raise RuntimeError('port %d answers for another checkout: %s' % (inst.wport, hj.get('repo')))
                    break
            except RuntimeError: raise
            except Exception: pass
            if time.time() > end: raise RuntimeError('vtworker start timeout')
            time.sleep(0.2)
        logt = open(inst.U + '/log/testd.log', 'wb')
        env = 'BASE_REPO=%s COLD_BASE=/nonexistent COVMAP=%s TOKEN_FILE=%s WORKERS=%d PORT=%d BIND=127.0.0.1 CFG_INSTANCE=1' % (inst.mnt, COVMAP, TOKEN_FILE, inst.wport, inst.tport)
        pt = subprocess.Popen(AS_USER + ['bash', '-lc', 'exec env %s python3 %s/testd.py' % (env, HERE)], stdin=subprocess.DEVNULL, stdout=logt, stderr=subprocess.STDOUT, start_new_session=True); inst.procs.append(pt)
        end = time.time() + 60
        while True:
            if pt.poll() is not None: raise RuntimeError('instance testd died: ' + open(logt.name, 'rb').read()[-400:].decode('utf8', 'replace'))
            try:
                if http('http://127.0.0.1:%d/' % inst.tport, timeout=3)[1].get('ok'): break
            except Exception: pass
            if time.time() > end: raise RuntimeError('instance testd start timeout')
            time.sleep(0.2)
        time.sleep(0.3)
        if pw.poll() is not None or pt.poll() is not None: raise RuntimeError('config process died right after start: ' + open(logt.name, 'rb').read()[-300:].decode('utf8', 'replace'))
        inst.start_ms = round((time.time() - inst.t0) * 1000); inst.state = 'ready'
    except Exception as e:
        inst.err = repr(e)[:600]; inst.state = 'failed'
        with ILOCK:
            INST.pop(inst.h, None); BAD[inst.h] = 'start failed: ' + inst.err[:300]
        kill_inst(inst)
    finally: inst.ev.set()
def get_inst(h, cfg):
    with ILOCK:
        inst = INST.get(h)
        if inst is not None: INST.move_to_end(h); inst.last = time.time(); return inst, False
        while len(INST) >= MAX:
            victim = next((i for i in INST.values() if i.busy == 0 and i.state != 'starting' and not i.certifying), None)
            if victim is None: raise Decline('all %d config processes are busy or starting' % MAX)
            INST.pop(victim.h); STATS['evicted'] += 1; threading.Thread(target=kill_inst, args=(victim,), daemon=True).start()
        inst = INST[h] = Inst(h, cfg); STATS['started'] += 1
    threading.Thread(target=boot, args=(inst,), daemon=True).start()
    return inst, True
def call_inst(inst, body):
    inst.busy += 1
    try: return http('http://127.0.0.1:%d/run' % inst.tport, body)
    finally: inst.busy -= 1; inst.last = time.time()
def sig(r): return (r.get('exit'), frame.normalize('vt', r.get('stdout') or ''), frame.normalize('vt', r.get('stderr') or ''))
def certify(inst, body, box, done):
    """the new process answers the first request too; only if that equals the cold answer does it ever serve this hash"""
    try:
        inst.ev.wait(300)
        if inst.state != 'ready': return
        done.wait(900); rc = box.get('cold')   # the cold run answers the caller: it finishes alone, THEN the process runs the same request
        t = time.time(); code, ri = call_inst(inst, body); ims = round((time.time() - t) * 1000)
        if code == 422:   # this command shape is not served warm at all: stay uncertified, the next first call tries again
            inst.cert = None; inst.err = 'first request declined by the config process: %s' % str(ri)[:200]; return
        if code != 200 or rc is None: raise RuntimeError('instance http %s %s' % (code, str(ri)[:200]))
        eq = sig(ri) == sig(rc)
        inst.cert = dict(equal=eq, cmd=body['cmd'], instance_ms=ims, cold_ms=rc.get('ms'), ready_after_ms=round((time.time() - inst.t0) * 1000))
        if not eq:
            with ILOCK:
                INST.pop(inst.h, None); BAD[inst.h] = 'config process answer != cold answer on the first call (%s)' % body['cmd']
                while len(BAD) > 200: BAD.popitem(last=False)
            STATS['cert_failed'] += 1; kill_inst(inst)
        else: STATS['certified'] += 1
    except Exception as e:
        inst.err = repr(e)[:400]
    finally: inst.certifying = False

BLOBS = {}
def blob(url, s):
    if s in BLOBS: return BLOBS[s]
    rq = urllib.request.Request(url.rstrip('/') + '/' + s, headers={'Authorization': 'Bearer ' + TOKEN})
    b = urllib.request.urlopen(rq, timeout=60).read()
    if hashlib.sha256(b).hexdigest() != s: raise ValueError('blob sha mismatch ' + s)
    if len(BLOBS) > 20000: BLOBS.clear()
    BLOBS[s] = b.decode('utf8', 'surrogateescape'); return BLOBS[s]
def handle(req):
    t0 = time.time()
    if req.get('tool', 'test') != 'test': raise Decline('tool %s' % req.get('tool'))
    cmd, cwd = req.get('cmd') or ('pnpm test:app ' + ' '.join(req.get('argv') or [])), req.get('cwd') or '.'
    if cwd not in ('.', './', ''): raise Decline('cwd %s' % cwd)
    if 'delta_text' in req: raw = dict(req['delta_text'])
    else: raw = {p: (None if s is None else blob(req['blob_url'], s)) for p, s in (req.get('delta') or {}).items()}
    dtext = {}
    for p, c in raw.items():
        if p.startswith('./'): p = p[2:]
        if p.startswith('/') or '..' in p.split('/'): raise Decline('path %s' % p)
        if c != base_text(p): dtext[p] = c
    cfg, inert, rest = classify(dtext, cmd)
    print(time.strftime('%H:%M:%S'), 'run', json.dumps(dict(session=req.get('session'), cmd=cmd[:80], sent=sorted(raw)[:30], differs=sorted(dtext)[:30], cfg=sorted(cfg), inert=[p for p, _ in inert])), flush=True)
    extra = dict(config_files=sorted(cfg), config_inert=[p for p, _ in inert], config_inert_why=sorted({w for _, w in inert}))
    def out(r, how, **kw):
        d = dict(r.get('detail') or {}); d.update(extra); d.update(kw)
        return dict(exit=r['exit'], stdout=r['stdout'], stderr=r['stderr'], ms=round((time.time() - t0) * 1000, 1), how=how, detail=d)
    if not cfg:
        STATS['base'] += 1
        code, r = http(BASE_TESTD.rstrip('/') + '/run', dict(tool='test', cmd=cmd, cwd=cwd, delta_text=rest))
        if code != 200: raise Decline('base testd: %s' % str(r)[:300])
        return out(r, r.get('how', 'warm-proc'), config_hash='base', config_call='warm')
    h = hashlib.sha256(json.dumps(sorted((p, 'DEL' if c is None else sha(c)) for p, c in cfg.items())).encode()).hexdigest()[:12]
    extra['config_hash'] = h
    if h in BAD: STATS['bad_hash'] += 1; raise Decline('config hash %s: %s' % (h, BAD[h]))
    inst, new = get_inst(h, cfg)
    inst.calls += 1
    body = dict(tool='test', cmd=cmd, cwd=cwd, delta_text={**cfg, **rest})
    if inst.state == 'ready' and inst.cert and inst.cert.get('equal'):
        code, r = call_inst(inst, body)
        if code != 200: STATS['inst_declined'] += 1; raise Decline('config process %s: %s' % (h, str(r)[:300]))
        STATS['warm'] += 1
        return out(r, 'warm-proc', config_call='warm', config_process=dict(calls=inst.calls, start_ms=inst.start_ms, certified_on=inst.cert.get('cmd')))
    # first call of this hash (or its process is still starting / being certified): the real command cold answers
    c = cold_start(dtext, cmd, cwd); box, done = {}, threading.Event()
    with ILOCK:
        do_cert = inst.cert is None and not inst.certifying and inst.state in ('starting', 'ready')
        if do_cert: inst.certifying = True
    if do_cert: threading.Thread(target=certify, args=(inst, body, box, done), daemon=True).start()
    try: rc = cold_wait(c); box['cold'] = rc
    finally: done.set()
    STATS['first' if new else 'cold_while_starting'] += 1
    return out(rc, 'cold', config_call='first (start-up)' if new else 'cold (config process starting)', cold_ms=rc.get('ms'))

class H(BaseHTTPRequestHandler):
    def log_message(self, *a): pass
    def reply(self, code, obj):
        b = json.dumps(obj).encode(); self.send_response(code); self.send_header('content-type', 'application/json')
        self.send_header('content-length', str(len(b))); self.end_headers(); self.wfile.write(b)
    def auth(self):
        if self.headers.get('Authorization') != 'Bearer ' + TOKEN: self.reply(401, {'error': 'bearer required'}); return False
        return True
    def do_GET(self):
        if not self.auth(): return
        with ILOCK: self.reply(200, dict(ok=True, max=MAX, instances={h: i.info() for h, i in INST.items()}, bad=dict(BAD), stats=STATS, base_testd=BASE_TESTD))
    def do_POST(self):
        if not self.auth(): return
        try:
            req = json.loads(self.rfile.read(int(self.headers.get('content-length') or 0)) or b'{}')
            if self.path.startswith('/drop'):   # oracle/tests: forget every config process
                with ILOCK: vs = list(INST.values()); INST.clear(); BAD.clear()
                for v in vs: kill_inst(v)
                self.reply(200, {'dropped': len(vs)}); return
            self.reply(200, handle(req))
        except Decline as e:
            STATS['declined'] += 1; self.reply(422, {'error': 'declined: %s' % e})
        except Exception as e:
            import traceback; STATS['errors'] += 1; self.reply(500, {'error': repr(e), 'trace': traceback.format_exc()[-2000:]})
if __name__ == '__main__':
    subprocess.run(SUDO + ['mkdir', '-p', RUN, MNT]); subprocess.run(SUDO + ['chmod', '777', RUN])
    # a restart must not leave processes of an older cfgd behind (they would hold ports with another hash's config)
    for pat in (HERE + '/vtworker.mjs', HERE + '/testd.py'): subprocess.run(['pkill', '-9', '-f', pat])
    for l in open('/proc/mounts').read().split('\n'):
        if l.startswith('overlay ' + MNT + '/'): subprocess.run(['umount', '-l', l.split()[1]])
    srv = ThreadingHTTPServer((os.environ.get('BIND', '127.0.0.1'), PORT), H); srv.daemon_threads = True
    print('cfgd on', PORT, 'base', BASE, 'max', MAX, flush=True); srv.serve_forever()
