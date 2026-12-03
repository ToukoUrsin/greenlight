#!/usr/bin/env python3
"""cfgtc/serve.py: typecheck handler that serves a session whose state CHANGES tsc's configuration warm, with the NEW settings.
Tool handler API (docs/contracts.md): POST /run {"tool":"typecheck","cmd","cwd","argv","delta":{path: sha|null},"blob_url"}.
keeld sends the session's WHOLE state as delta. Bearer token on every route except GET /health.

config hash = sha256 of the session's config-class files that differ from base (every tsconfig*.json / jsconfig*.json /
package.json) + the 'test:typecheck' script and extra tsc flags. Per hash:
  base hash   -> BASE_URL (today's warm tsc handler, unchanged; it never sees a changed config: only config files whose bytes
                 equal base are stripped from the delta, a differing one makes a new hash)
  new hash    -> start a tsc driver (cfgtc/tsc_driver.js) in an overlay of base + the config files (LRU, CFG_MAX per machine),
                 and answer THIS call by a race in an overlay of base + the whole session state: the real command cold,
                 tsgo with a config built from the session's ACTUAL tsconfig (when native/rule.py says its output is safe and the
                 config change is one tsgo reads like tsc), and the driver once it is ready. First valid answer wins, the cold
                 command is killed when another wins. So the first call is never slower than cold (plus a few ms).
  same hash   -> the warm driver answers (session's non-config edits applied on top and restored after, as warm/serve.py does).
  anything the reload cannot do (dependency files, a script that is not 'tsc [checker flags]', config parse errors, a driver
  that dies) -> the real command cold (how=cold, detail.fallback=<why>).
detail: config_hash, start = base | first | warming | warm | fallback, served_by = base | driver | tsgo | cold."""
import hashlib, http.server, json, os, queue, re, shlex, shutil, signal, socketserver, subprocess, sys, tempfile, threading, time, urllib.request
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import shellcmd, rule
HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.environ.get('KEEL_REPO') or ('/var/keel/base' if os.path.isdir('/var/keel/base') else '/home/user/excalidraw')
SHOWN = os.environ.get('KEEL_SHOWN_REPO', '/home/user/excalidraw')   # path the real command runs at (absolute paths in output)
HOME = os.environ.get('CFGTC_HOME', '/home/user/cfgtc-run')
TSGO = os.environ.get('TSGO', '/home/user/tsgo/node_modules/.bin/tsgo')
PORT = int(os.environ.get('PORT', '7096'))
BASE_URL = os.environ.get('BASE_URL', 'http://127.0.0.1:7081/run')
CFG_MAX = int(os.environ.get('CFG_MAX', '3'))
DPORTS = list(range(int(os.environ.get('DRIVER_PORT0', '7730')), int(os.environ.get('DRIVER_PORT0', '7730')) + 20))
NO_TSGO = os.environ.get('NO_TSGO') == '1'
HEDGE_S = float(os.environ.get('HEDGE_S', '1.0'))
WS = os.environ.get('KEEL_WS', '/home/user/excalidraw')   # the real command runs AT this path (pnpm 11 checks its workspace state there)
PRIME_FILE = os.environ.get('CFG_PRIME_FILE', 'packages/math/src/range.ts')
TOKEN = (os.environ.get('KEEL_TOKEN') or open(os.environ.get('KEEL_TOKEN_FILE', os.path.expanduser('~/.keel-token'))).read()).strip()
BLOBS = HOME + '/blobs'
for d in (HOME, BLOBS, HOME + '/cfg', HOME + '/race'): os.makedirs(d, exist_ok=True)
LOCK = threading.Lock()
STATS = {'calls': 0, 'by_start': {}, 'by_served': {}, 'fallback': {}, 'declined': {}, 'drivers_started': 0, 'evicted': 0}
def bump(k, v):
    with LOCK: STATS[k][v] = STATS[k].get(v, 0) + 1

TSC_RUNNERS = [(['pnpm', 'test:typecheck'], 'pnpm-script'), (['pnpm', 'run', 'test:typecheck'], 'pnpm-script'), (['npx', 'tsc'], 'bare'),
               (['pnpm', 'tsc'], 'bare'), (['pnpm', 'exec', 'tsc'], 'bare'), (['node_modules/.bin/tsc'], 'bare'), (['./node_modules/.bin/tsc'], 'bare'),
               (['yarn', 'tsc'], 'bare'), (['npx', '--no-install', 'tsc'], 'bare')]
# what warm/serve.py (the base handler) accepts
BASE_OK_ARGS = [[], ['--noEmit'], ['-p', 'tsconfig.json'], ['--project', 'tsconfig.json'], ['--noEmit', '-p', 'tsconfig.json'], ['-p', 'tsconfig.json', '--noEmit'],
                ['-p', '.'], ['--noEmit', '-p', '.'], ['-p', '.', '--noEmit']]
NOOP_ARGS = [[], ['-p', 'tsconfig.json'], ['--project', 'tsconfig.json'], ['-p', '.'], ['--project', '.']]
# tsc command-line flags that only change what the checker reports (allowed in a changed 'test:typecheck' script / user args)
CHECK_FLAGS = {'noEmit', 'noUnusedLocals', 'noUnusedParameters', 'noImplicitReturns', 'noImplicitAny', 'strict', 'strictNullChecks',
               'noFallthroughCasesInSwitch', 'skipLibCheck', 'noImplicitOverride', 'exactOptionalPropertyTypes', 'noUncheckedIndexedAccess',
               'noPropertyAccessFromIndexSignature', 'allowUnreachableCode', 'allowUnusedLabels', 'strictFunctionTypes', 'strictBindCallApply',
               'strictPropertyInitialization', 'useUnknownInCatchVariables', 'alwaysStrict', 'noImplicitThis'}
CFG_NAME = re.compile(r'^(tsconfig[^/]*\.json|jsconfig[^/]*\.json|package\.json)$', re.I)
# dependency state: the reload cannot rebuild node_modules -> real command
HARD = re.compile(r'(^|/)(node_modules/|pnpm-lock\.yaml$|pnpm-workspace\.yaml$|\.npmrc$|\.yarnrc[^/]*$|\.pnpmfile\.c?js$|yarn\.lock$|package-lock\.json$)')
# tool-written, present in every session (same exemption as keeld's guard)
EXEMPT = re.compile(r'(?:^|/)node_modules/\.pnpm-workspace-state[^/]*\.json$|(?:^|/)node_modules/\.vite(?:/.*)?$')
SHELL_META = set('&|;<>$()\\\n' + chr(96))

def blob(sha, url):
    p = os.path.join(BLOBS, sha)
    if os.path.exists(p): return open(p, 'rb').read()
    data = urllib.request.urlopen(urllib.request.Request(url.rstrip('/') + '/' + sha, headers={'Authorization': 'Bearer ' + TOKEN}), timeout=60).read()
    if hashlib.sha256(data).hexdigest() != sha: raise ValueError('blob hash mismatch ' + sha)
    open(p + '.t', 'wb').write(data); os.replace(p + '.t', p); return data

def base_bytes(rel):
    p = os.path.join(REPO, rel)
    return open(p, 'rb').read() if os.path.isfile(p) else None

def mount(d):
    for s in ('u', 'w', 'm'): os.makedirs(os.path.join(d, s), exist_ok=True)
    subprocess.run(['sudo', 'mount', '-t', 'overlay', 'overlay', '-o', 'lowerdir=%s,upperdir=%s/u,workdir=%s/w' % (REPO, d, d), d + '/m'], check=True)
    return d + '/m'
def unmount(d):
    subprocess.run(['sudo', 'umount', '-l', d + '/m'], capture_output=True)
    subprocess.run(['sudo', 'rm', '-rf', d], capture_output=True)
def write_files(root, files):
    for rel, data in files.items():
        p = os.path.join(root, rel)
        if data is None:
            if os.path.lexists(p): os.unlink(p)
        else:
            os.makedirs(os.path.dirname(p), exist_ok=True)
            if os.path.lexists(p): os.unlink(p)
            open(p, 'wb').write(data)

BASE_SCRIPT = json.loads(base_bytes('package.json'))['scripts'].get('test:typecheck')
BASE_TSCONFIG = json.loads(base_bytes('tsconfig.json'))

def tsc_flags(tokens):
    """-> list of tsc argv (checker flags only) or raise Decline"""
    out, i = [], 0
    while i < len(tokens):
        t = tokens[i]
        if tokens[i:i + 2] in (['-p', 'tsconfig.json'], ['--project', 'tsconfig.json'], ['-p', '.'], ['--project', '.']): i += 2; continue
        m = re.fullmatch(r'--([A-Za-z]+)', t)
        if not m or m.group(1) not in CHECK_FLAGS: raise shellcmd.Decline('tsc flag not handled: %s' % t)
        out.append(t); i += 1
        if i < len(tokens) and tokens[i] in ('true', 'false'): out.append(tokens[i]); i += 1
    return out

# ---- per-config-hash drivers (LRU) ----
class Entry:
    def __init__(s, h):
        s.h, s.ready, s.failed, s.port, s.proc, s.dir, s.busy, s.last, s.warmup_ms, s.t0 = h, False, None, None, None, None, 0, time.time(), None, time.time()
        s.prime_ms = None
DRIVERS = {}
def free_port():
    used = {e.port for e in DRIVERS.values()}
    return next(p for p in DPORTS if p not in used)
def evict_locked(keep):
    while len(DRIVERS) > CFG_MAX:
        idle = [e for e in DRIVERS.values() if e.busy == 0 and e.h != keep]
        if not idle: return
        e = min(idle, key=lambda x: x.last); DRIVERS.pop(e.h); STATS['evicted'] += 1
        threading.Thread(target=kill_entry, args=(e,), daemon=True).start()
def kill_entry(e):
    try:
        if e.proc: os.killpg(e.proc.pid, signal.SIGKILL); e.proc.wait(timeout=10)
    except Exception: pass
    if e.dir: unmount(e.dir)
def start_driver(e, cfg_files, extra):
    try:
        e.dir = tempfile.mkdtemp(prefix='h-%s-' % e.h[:8], dir=HOME + '/cfg'); m = mount(e.dir)
        write_files(m, cfg_files)
        e.nonce = '%s-%s' % (e.h, os.urandom(6).hex())   # the health answer must come from THIS driver, not a leftover on the port
        env = dict(os.environ, REPO=m, PORT=str(e.port), CFGTC_ID=e.nonce, WARM_SEED_FRESH=os.environ.get('CFG_SEED_FRESH', '1'))
        if extra: env['TSC_EXTRA_ARGS'] = json.dumps(extra)
        log = open(e.dir + '/driver.log', 'w')
        # nice 19: the driver's start-up (~35 s CPU) must not slow the cold run racing for this same call
        e.proc = subprocess.Popen(['nice', '-n', os.environ.get('CFG_DRIVER_NICE', '19'), 'node', '--max-old-space-size=4096', HERE + '/tsc_driver.js'], env=env, stdout=log, stderr=log, stdin=subprocess.DEVNULL, start_new_session=True)
        with LOCK: STATS['drivers_started'] += 1
        while True:
            if e.proc.poll() is not None: raise RuntimeError('driver exited %s: %s' % (e.proc.returncode, open(e.dir + '/driver.log').read()[-300:]))
            try: hv = json.loads(urllib.request.urlopen('http://127.0.0.1:%d/health' % e.port, timeout=2).read())
            except Exception: time.sleep(0.2); continue
            if hv.get('id') != e.nonce: raise RuntimeError('port %d answered by another process' % e.port)
            if hv.get('cfg_errors'): raise RuntimeError('tsconfig has %d parse errors' % hv['cfg_errors'])
            # prime: the first edit after start-up re-checks far more than later ones (9.3 s vs 0.06 s for the same body edit,
            # measured 13:57); pay it here with a comment-only edit, restored, before the driver serves anyone
            pf = os.path.join(m, PRIME_FILE)
            if os.path.isfile(pf):
                tp = time.time(); txt = open(pf, encoding='utf-8').read()
                urllib.request.urlopen(urllib.request.Request('http://127.0.0.1:%d/check' % e.port, data=json.dumps({'delta': {PRIME_FILE: txt + '\n// keel prime\n'}, 'restore': True}).encode()), timeout=600).read()
                urllib.request.urlopen('http://127.0.0.1:%d/health' % e.port, timeout=600).read()   # queued behind the restore
                e.prime_ms = int((time.time() - tp) * 1000)
            subprocess.run(['sudo', 'renice', '-n', '0', '-p', str(e.proc.pid)], capture_output=True)   # warm answers at normal priority
            e.warmup_ms = int((time.time() - e.t0) * 1000); e.ready = True; return
    except Exception as ex:
        e.failed = str(ex)[:300]
        try:
            if e.proc: os.killpg(e.proc.pid, signal.SIGKILL)
        except Exception: pass
def driver_check(e, delta_text):
    with LOCK: e.busy += 1; e.last = time.time()
    try:
        r = json.loads(urllib.request.urlopen(urllib.request.Request('http://127.0.0.1:%d/check' % e.port, data=json.dumps({'delta': delta_text, 'restore': True}).encode()), timeout=900).read())
        if 'exit' not in r: raise RuntimeError('driver: ' + str(r)[:200])
        return r
    finally:
        with LOCK: e.busy -= 1; e.last = time.time()

# ---- framing (as warm/serve.py; the script text comes from the session's package.json) ----
def frame(exit_, diag, pc, script):
    if pc['kind'] == 'pnpm-script':
        pre = '$ ' + script + ''.join(' ' + a for a in pc['args']) + '\n'
        post_ = ('[ELIFECYCLE] Command failed with exit code %d.\n' % exit_) if exit_ else ''
        so, se, mt = diag + post_, pre, pre + diag + post_
    else:
        so, se, mt = diag, '', diag
    return shellcmd.finish(so, se, mt, exit_, pc)

# ---- tsgo with the session's tsconfig ----
TSGO_SAFE_OPTS = CHECK_FLAGS - {'noEmit'}
# Diagnostic codes native's oracle has seen tsc and tsgo print (865 states, native/results/oracle-*.jsonl; rule.py covers the ones
# that differed by shape). A changed config makes NEW codes appear (noUnusedLocals: TS6133, where tsgo puts the column of an unused
# import at the name and tsc at the declaration start: (1,8) vs (1,1), found by this oracle 14:02) -> any other code: tsc decides.
TSGO_VALIDATED_CODES = set('TS1005 TS1109 TS1128 TS1136 TS1160 TS1434 TS18048 TS2305 TS2362 TS2363 TS2365 TS2367 TS2389 TS2391 TS2420 TS2454 '
    'TS2488 TS2531 TS2554 TS2663 TS2678 TS7015 TS7053 TS18046 TS18047 TS2304 TS2307 TS2322 TS2339 TS2344 TS2345 TS2352 TS2353 TS2493 '
    'TS2551 TS2552 TS2559 TS2561 TS2578 TS2724 TS2741 TS2769 TS7006 TS7031'.split())
def tsgo_config(cfg_files):
    """-> (json text of .keel-tsgo.json built from the session's tsconfig.json, None) or (None, why not)"""
    if NO_TSGO or not os.path.exists(TSGO): return None, 'tsgo off'
    if set(cfg_files) != {'tsconfig.json'} or cfg_files['tsconfig.json'] is None: return None, 'config files other than tsconfig.json: %s' % sorted(cfg_files)[:3]
    try: c = json.loads(cfg_files['tsconfig.json'])
    except Exception: return None, 'tsconfig not plain JSON'
    if not isinstance(c, dict) or not isinstance(c.get('compilerOptions'), dict): return None, 'no compilerOptions'
    b = BASE_TSCONFIG
    if set(c) - {'include', 'exclude', 'files'} != set(b) - {'include', 'exclude', 'files'}: return None, 'top-level keys changed'
    for k in c:
        if k not in ('compilerOptions', 'include', 'exclude', 'files') and c[k] != b[k]: return None, 'top-level %s changed' % k
    co, bo = c['compilerOptions'], b['compilerOptions']
    for k in bo:
        if k not in co: return None, 'option %s removed (tsgo defaults differ)' % k
    for k, v in co.items():
        if bo.get(k) == v: continue
        if k in TSGO_SAFE_OPTS and isinstance(v, bool): continue
        if k == 'types' and isinstance(v, list) and all(isinstance(x, str) for x in v): continue
        return None, 'option %s changed' % k
    for k in ('include', 'exclude', 'files'):
        if k in c and not (isinstance(c[k], list) and all(isinstance(x, str) for x in c[k])): return None, '%s not a list' % k
    co = dict(co)
    if 'baseUrl' in co:   # TS 7 removed baseUrl (TS5102); '"paths": {"*": ["./*"]}' is its documented replacement (native/serve.py)
        if co.pop('baseUrl') not in ('.', './'): return None, 'baseUrl other than .'
        if 'paths' in co: return None, 'baseUrl with paths'
        co['paths'] = {'*': ['./*']}
    c = dict(c); c['compilerOptions'] = co
    return json.dumps(c, indent=1), None

RUN_ENV = None
def run_env():
    """the user's login environment, same keys keeld keeps (memo/keeld.py run_env)"""
    global RUN_ENV
    if RUN_ENV is None:
        out = subprocess.run(['sudo', 'runuser', '-u', 'user', '--', 'bash', '-lc', 'env -0'], capture_output=True).stdout
        env = dict(x.split('=', 1) for x in out.decode().split('\0') if '=' in x)
        keep = ('PATH', 'HOME', 'USER', 'LOGNAME', 'LANG', 'LC_ALL', 'NVM_DIR', 'NVM_BIN', 'NVM_INC', 'NODE_PATH', 'PNPM_HOME', 'COREPACK_HOME', 'SHELL', 'TERM', 'CI', 'TZ')
        RUN_ENV = {k: env[k] for k in keep if k in env}
    return RUN_ENV
def ws_argv(merged, cmd):
    """the real command as keeld runs it cold: private mount namespace, the overlay bind-mounted AT the workspace path, as user"""
    import pwd
    pw = pwd.getpwnam('user'); script = 'mount --bind "$1" "$2" && cd "$2" && shift 2 && exec "$@"'
    return (['sudo', 'unshare', '-m', '--propagation', 'private', '--', 'sh', '-c', script, 'sh', merged, WS, 'setpriv', '--reuid=%d' % pw.pw_uid,
             '--regid=%d' % pw.pw_gid, '--init-groups', 'env', '-i'] + ['%s=%s' % kv for kv in run_env().items()] + ['bash', '-c', cmd])
def killp(p):
    try: subprocess.run(['sudo', 'kill', '-9', '--', '-%d' % p.pid], capture_output=True, timeout=10)
    except Exception: pass
def run_proc(argv, cwd, env, holder, key):
    t = time.time()
    p = subprocess.Popen(argv, cwd=cwd, env=env, stdout=subprocess.PIPE, stderr=subprocess.PIPE, stdin=subprocess.DEVNULL, start_new_session=True)
    holder[key] = p
    so, se = p.communicate(timeout=900)
    fix = lambda b: b.decode('utf-8', 'replace').replace(cwd.rstrip('/') + '/', SHOWN.rstrip('/') + '/')
    return p.returncode, fix(so), fix(se), int((time.time() - t) * 1000)

class _Dead:
    ready = False; failed = 'fallback'
def race(q_cmd, files, pc, script, e, tsgo_cfg, delta_text, hedge_s=None):
    """first valid answer of: the real command cold, tsgo (session config, rule-safe), the hash's driver once ready.
    hedge_s (driver already warm): the driver alone first; cold + tsgo start only if it has not answered after hedge_s."""
    out = queue.Queue(); holder = {}; info = {}; d = None
    def drv():
        while not e.ready and not e.failed and 'done' not in holder: time.sleep(0.1)
        if e.ready and 'done' not in holder:
            try:
                r = driver_check(e, delta_text); so, se, ex = frame(r['exit'], r['stdout'].replace(e.dir + '/m/', SHOWN.rstrip('/') + '/'), pc, script)
                out.put(('driver', dict(exit=ex, stdout=so, stderr=se), r.get('ms')))
            except Exception as x: out.put(('driver_no', str(x)[:200], 0))
    try:
        threading.Thread(target=drv, daemon=True).start()
        if hedge_s is not None:
            try:
                kind, v, ms = out.get(timeout=hedge_s)
                if kind == 'driver':
                    info['served_by'] = 'driver'; info['driver_ms'] = ms; return v, info
                info['driver_error'] = v
            except queue.Empty: info['hedged_after_s'] = hedge_s
        d = tempfile.mkdtemp(prefix='r-', dir=HOME + '/race'); m = mount(d)
        write_files(m, files)
        env = dict(os.environ); env.pop('PORT', None)
        def cold():
            try: ex, so, se, ms = run_proc(ws_argv(m, q_cmd), m, env, holder, 'cold'); out.put(('cold', dict(exit=ex, stdout=so, stderr=se), ms))
            except Exception as x: out.put(('cold_err', str(x), 0))
        def tsgo():
            try:
                open(m + '/.keel-tsgo.json', 'w').write(tsgo_cfg)
                ge, go, gse, gms = run_proc([TSGO, '-p', '.keel-tsgo.json'], m, env, holder, 'tsgo')
                go = go + gse; why = rule.why_unsafe(ge, go); info['tsgo_ms'] = gms
                if why is None:
                    new = sorted({d['code'] for d in rule.diagnostics(go)} - TSGO_VALIDATED_CODES)
                    if new: why = 'code-unvalidated-' + new[0]
                if why: info['tsgo_unsafe'] = why; out.put(('tsgo_no', why, gms)); return
                so, se, ex = frame(rule.tsc_exit(ge), go, pc, script); out.put(('tsgo', dict(exit=ex, stdout=so, stderr=se), gms))
            except Exception as x: out.put(('tsgo_no', str(x)[:200], 0))
        threading.Thread(target=cold, daemon=True).start()
        if tsgo_cfg: threading.Thread(target=tsgo, daemon=True).start()
        while True:
            kind, v, ms = out.get(timeout=1000)
            if kind in ('cold', 'tsgo', 'driver'):
                holder['done'] = True
                info['served_by'] = kind; info[kind + '_ms'] = ms
                if kind != 'cold':
                    p = holder.get('cold')
                    if p is not None:
                        killp(p)
                    info['cold_killed'] = True
                return v, info
            if kind == 'cold_err': raise RuntimeError('cold run failed: ' + v)
            if kind == 'driver_no': info['driver_error'] = v
    finally:
        holder['done'] = True
        def clean():
            for k in ('cold', 'tsgo'):
                p = holder.get(k)
                if p is not None:
                    killp(p)
                    try: p.wait(timeout=30)
                    except Exception: pass
            if d: unmount(d)
        threading.Thread(target=clean, daemon=True).start()

def run(q):
    t0 = time.time()
    if q.get('tool') != 'typecheck': return 400, {'error': 'tool typecheck only'}
    if (q.get('cwd') or '.') not in ('.', './', ''): bump('declined', 'cwd'); return 422, {'error': 'declined: cwd'}
    cmd = q.get('cmd') or 'pnpm test:typecheck'
    try: pc = shellcmd.parse(cmd, TSC_RUNNERS)
    except shellcmd.Decline as ex: bump('declined', 'cmd'); return 422, {'error': 'declined: %s' % ex}
    delta = {os.path.normpath(k[2:] if k.startswith('./') else k): v for k, v in (q.get('delta') or {}).items()}
    for rel in delta:
        if rel.startswith('..') or os.path.isabs(rel): return 400, {'error': 'bad path ' + rel}
    files = {rel: (None if sha is None else blob(sha, q['blob_url'])) for rel, sha in delta.items()}
    with LOCK: STATS['calls'] += 1
    # the config part of the session state: config-class files whose bytes differ from base
    cfg = {rel: data for rel, data in files.items() if CFG_NAME.match(os.path.basename(rel)) and data != base_bytes(rel)}
    hard = [rel for rel in files if HARD.search(rel) and not EXEMPT.search(rel)]
    detail = {}
    def done(v, start, info):
        ms = int((time.time() - t0) * 1000); bump('by_start', start); bump('by_served', info.get('served_by', '?'))
        d = dict(detail); d.update(info); d['start'] = start; d['ms_total'] = ms
        how = {'cold': 'cold', 'tsgo': 'native', 'driver': 'warm-proc', 'base': 'warm-proc'}.get(info.get('served_by'), 'cold')
        return 200, {'exit': v['exit'], 'stdout': v['stdout'], 'stderr': v['stderr'], 'ms': ms, 'how': how, 'detail': d}
    def fallback(why, chash='?'):
        detail['config_hash'] = chash; detail['fallback'] = why; bump('fallback', why.split(':')[0][:40])
        v, info = race(cmd, files, None, None, _Dead(), None, None); return done(v, 'fallback', info)
    if hard: return fallback('dependency file: %s' % hard[0])
    # the script 'pnpm test:typecheck' runs, from the session's package.json
    script = BASE_SCRIPT
    if pc['kind'] == 'pnpm-script':
        pj = files['package.json'] if 'package.json' in files else base_bytes('package.json')
        try: script = json.loads(pj)['scripts']['test:typecheck']
        except Exception: return fallback('package.json unreadable or no test:typecheck script')
        if not isinstance(script, str): return fallback('script not a string')
    try:
        if any(c in SHELL_META for c in script): raise shellcmd.Decline('script is not plain tsc: %r' % script)
        st = shlex.split(script)
        if st[:1] != ['tsc']: raise shellcmd.Decline('script is not plain tsc: %r' % script)
        extra = tsc_flags(st[1:]) + tsc_flags(pc['args'])
    except (shellcmd.Decline, ValueError) as ex: return fallback(str(ex))
    is_base = not cfg and (pc['kind'] != 'pnpm-script' or script == BASE_SCRIPT) and pc['args'] in BASE_OK_ARGS
    hsrc = json.dumps({'cfg': sorted((r, None if b is None else hashlib.sha256(b).hexdigest()) for r, b in cfg.items()), 'extra': extra})
    chash = 'base' if is_base else hashlib.sha256(hsrc.encode()).hexdigest()[:16]
    detail['config_hash'] = chash
    rest = {rel: data for rel, data in files.items() if rel not in cfg}
    if is_base:
        # today's warm handler: only config-class files with base bytes (no-ops) are dropped; nothing config-changed reaches it
        body = dict(q); body['delta'] = {rel: sha for rel, sha in delta.items() if not CFG_NAME.match(os.path.basename(rel))}
        try:
            r = json.loads(urllib.request.urlopen(urllib.request.Request(BASE_URL, data=json.dumps(body).encode(), headers={'Authorization': 'Bearer ' + TOKEN, 'content-type': 'application/json'}), timeout=900).read())
            if 'exit' not in r: raise RuntimeError(str(r)[:200])
            detail['base_detail'] = r.get('detail'); return done(r, 'base', {'served_by': 'base'})
        except Exception as ex:
            return fallback('base handler: %s' % str(ex)[:150], chash)
    delta_text = {}
    for rel, data in rest.items():
        if data is None: delta_text[rel] = None
        else:
            try: delta_text[rel] = data.decode('utf-8')
            except UnicodeDecodeError: return fallback('non-utf8 file %s' % rel, chash)
    with LOCK:
        e = DRIVERS.get(chash); start = 'warm'
        if e is None:
            e = DRIVERS[chash] = Entry(chash); e.port = free_port(); start = 'first'; evict_locked(chash)
        elif not e.ready: start = 'warming'
        e.last = time.time()
    if e.failed:
        return fallback('reload failed: ' + e.failed, chash)
    tcfg, why = tsgo_config(cfg)
    if tcfg and pc['args'] not in NOOP_ARGS: tcfg, why = None, 'tsc args'
    if tcfg and extra: tcfg, why = None, 'extra tsc flags'
    if tcfg and pc['kind'] == 'pnpm-script' and script != BASE_SCRIPT: tcfg, why = None, 'script changed'
    detail['tsgo_eligible'] = tcfg is not None
    if why: detail['tsgo_skip'] = why
    # warm driver: answers alone unless it takes longer than HEDGE_S (an API edit re-checks importers), then cold + tsgo join
    try: v, info = race(cmd, files, pc, script, e, tcfg, delta_text, hedge_s=HEDGE_S if start == 'warm' else None)
    finally:
        # the driver for a new hash starts AFTER this call is answered: its ~40 s start-up (GC threads, memory bandwidth; nice
        # did not help: 28.9 s vs 10-14 s, 14:15) must not slow the cold run that answers the first call
        if start == 'first': threading.Thread(target=start_driver, args=(e, cfg, extra), daemon=True).start()
    if start == 'warm': info['driver_warmup_ms'] = e.warmup_ms
    if info.get('driver_error') and start == 'warm': e.failed = 'driver call: ' + info['driver_error']
    info['driver_state'] = 'ready' if e.ready else ('failed: ' + e.failed if e.failed else 'warming')
    return done(v, start, info)

class H(http.server.BaseHTTPRequestHandler):
    def _send(self, code, obj):
        b = json.dumps(obj).encode(); self.send_response(code); self.send_header('content-type', 'application/json')
        self.send_header('content-length', str(len(b))); self.end_headers(); self.wfile.write(b)
    def _auth(self): return self.headers.get('Authorization') == 'Bearer ' + TOKEN
    def do_GET(self):
        if self.path == '/health': return self._send(200, {'ok': True, 'drivers': len(DRIVERS)})
        if not self._auth(): return self._send(401, {'error': 'bad token'})
        if self.path == '/stats':
            with LOCK:
                s = dict(STATS); s['drivers'] = {h: {'ready': e.ready, 'failed': e.failed, 'port': e.port, 'warmup_ms': e.warmup_ms, 'prime_ms': e.prime_ms, 'idle_s': int(time.time() - e.last)} for h, e in DRIVERS.items()}
            return self._send(200, s)
        if self.path.startswith('/blob/'):
            p = os.path.join(BLOBS, os.path.basename(self.path))
            if os.path.exists(p):
                b = open(p, 'rb').read(); self.send_response(200); self.send_header('content-length', str(len(b))); self.end_headers(); self.wfile.write(b); return
            return self._send(404, {})
        self._send(404, {})
    def do_PUT(self):
        if not self._auth(): return self._send(401, {'error': 'bad token'})
        if not self.path.startswith('/blob/'): return self._send(404, {})
        data = self.rfile.read(int(self.headers.get('content-length') or 0)); sha = os.path.basename(self.path)
        if hashlib.sha256(data).hexdigest() != sha: return self._send(400, {'error': 'hash mismatch'})
        open(os.path.join(BLOBS, sha), 'wb').write(data); self._send(200, {'ok': True})
    def do_POST(self):
        if not self._auth(): return self._send(401, {'error': 'bad token'})
        if self.path != '/run': return self._send(404, {})
        try: self._send(*run(json.loads(self.rfile.read(int(self.headers.get('content-length') or 0)) or b'{}')))
        except Exception as ex: self._send(500, {'error': repr(ex)})
    def log_message(self, *a): pass
class S(socketserver.ThreadingMixIn, http.server.HTTPServer):
    daemon_threads = True; address_family = __import__('socket').AF_INET6
    def server_bind(self):
        self.socket.setsockopt(__import__('socket').IPPROTO_IPV6, __import__('socket').IPV6_V6ONLY, 0); super().server_bind()
if __name__ == '__main__':
    print('cfgtc typecheck handler :%d repo=%s base=%s cfg_max=%d tsgo=%s' % (PORT, REPO, BASE_URL, CFG_MAX, os.path.exists(TSGO)), flush=True)
    S(('::', PORT), H).serve_forever()
