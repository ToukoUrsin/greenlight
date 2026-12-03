#!/usr/bin/env python3
"""testd: keel tool handler for tool "test" (README Tool handler API). Answers vitest commands for base+delta by running
only the test files the delta can affect, on a pool of warm vitest worker processes (vtworker.mjs), reusing certified
base results (and fleet-memo'd results) for every other file, and rendering one full-run report with Vitest's reporter.

Selection (sound first; any doubt -> run more):
  coverage      changed hunk lines of a covered source file -> test files whose v8 coverage executed one of those base lines
                (insertions: the lines on both sides of the insertion point)
  import-export hunk mentions import/export/require            -> every test that loaded the file (coverage) or imports it (vite graph)
  structure     hunk changes bracket/quote/comment structure    -> same importer fallback
  module-scope  hunk touches an unindented (module-scope) line  -> same importer fallback
  no-statement  touched line has no coverage statement          -> same importer fallback
  no-coverage   source file with no coverage data / deleted      -> importer fallback
  test-file     a test file itself                              -> that file (+ importers)
  snapshot      __snapshots__/X.snap                            -> its owning test file
  full          config, setupTests.ts, package.json, anything outside packages/ and excalidraw-app/, node_modules,
                non-code assets                                  -> all test files
  decline       stylesheets (.scss/.css), unsupported argv/pipes, no matching files -> HTTP 422, keeld runs it cold
Memo (fleet-wide, all sessions): key = (test file, sha of the delta restricted to the files it loaded); when any
fallback rule fired the key is the whole delta. Results with unhandled errors are never memo'd.
POST /run {tool, argv, cmd, cwd, delta:{path:sha|null}, blob_url}; GET /health (stats). Bearer required."""
import json, os, re, sys, shlex, hashlib, difflib, threading, time, subprocess, urllib.request, queue, collections
from http.server import ThreadingHTTPServer, BaseHTTPRequestHandler
HERE = os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0, HERE)
import frame
BASE = os.environ.get('BASE_REPO', os.path.expanduser('~/excalidraw'))
CANON = os.environ.get('CANON_ROOT', '/home/user/excalidraw')
PORT = int(os.environ.get('PORT', '7090'))
TOKEN = open(os.environ.get('TOKEN_FILE', os.path.join(HERE, '.keel-token'))).read().strip()
WPORTS = [int(p) for p in os.environ.get('WORKERS', '7711,7712').split(',')]
CB = os.environ.get('COLD_BASE', os.path.expanduser('~/base'))
BT, DL = chr(96), '$' + '{'
# cfgtest: CFG_INSTANCE=1 = this testd serves ONE config hash: BASE_REPO is an overlay of base + the config files of that hash,
# its single vtworker was created from those files (VT_LAZY: no suite run at start). HAVE = test files whose result under this
# config (no source delta that reaches them) the worker holds; anything else in the command's scope is run on demand.
CFG_INSTANCE = os.environ.get('CFG_INSTANCE') == '1'
HAVE, HLOCK, TL = set(), threading.Lock(), threading.local()

C = json.load(open(os.environ.get('COVMAP', os.path.join(HERE, 'covmap.json'))))
EXEC = {tf: {s: frozenset(l) for s, l in m.items()} for tf, m in C['exec'].items()}
STMTS = {s: frozenset(l) for s, l in C['stmts'].items()}
TESTS = sorted(EXEC)
LOADERS = collections.defaultdict(set)
for tf, m in EXEC.items():
    for s in m: LOADERS[s].add(tf)
del C

TEST_RE = re.compile(r'\.(test|spec)\.(ts|tsx|js|jsx|mts|mjs|cts|cjs)$')
CODE_EXT = ('.ts', '.tsx', '.js', '.jsx', '.mjs', '.cjs', '.mts', '.cts')
IMPORT_RE = re.compile(r'\b(import|export|require)\b')
STRUCT = ['{', '}', '(', ')', '[', ']', BT, '"', "'", '/*', '*/', '//', DL]
STYLE_EXT = ('.scss', '.css', '.sass', '.less')
IGNORE_RE = re.compile(r'^(node_modules/\.vite/|node_modules/\.cache/|node_modules/\.pnpm-workspace-state[^/]*\.json$|node_modules/\.modules\.yaml$|\.eslintcache$|coverage/)')
CONFIG_RE = re.compile(r'^(package\.json|pnpm-lock\.yaml|pnpm-workspace\.yaml|tsconfig.*\.json|jsconfig\.json|setupTests\.\w+|\.env.*|\.npmrc|\.babelrc.*|.*\.config\.\w+|.*rc\.(js|cjs|mjs|json)|vitest\.workspace\.\w+)$')
# config the warm workers loaded at start (vite/vitest config, setup files, tsconfig, package manifests, env): a delta touching one
# would restart Vite under the worker (red-team B1: workers then answered from stale base results) -> decline, keeld runs it cold
DECLINE_CFG = re.compile(r'^(package\.json|pnpm-lock\.yaml|pnpm-workspace\.yaml|tsconfig.*\.json|jsconfig\.json|setupTests\.\w+|vite(st)?\.(config|workspace)\.\w+|vitest\.setup\.\w+|\.env.*|\.npmrc|\.babelrc.*|babel\.config\.\w+|postcss\.config\.\w+|\.browserslistrc|\.modules\.yaml)$')
ESBUILD = next(iter(sorted(__import__('glob').glob(os.path.join(BASE, 'node_modules/.pnpm/esbuild@*/node_modules/esbuild')))), None)
PARSE_JS = os.path.join(HERE, 'parsecheck.cjs')
PARSED = {}
def syntax_errors(files):
    """{rel: text} -> set of rels esbuild cannot parse (red-team B2: a syntax error on a line no test executed broke every importer
    cold, while coverage selection ran 0 files). Cached per content sha."""
    todo = {p: c for p, c in files.items() if (p, sha(c)) not in PARSED}
    if todo:
        if not ESBUILD: raise Decline('no esbuild for the syntax check')
        r = subprocess.run(['node', PARSE_JS, ESBUILD], input=json.dumps(todo).encode('utf8', 'surrogateescape'), capture_output=True, timeout=60)
        if r.returncode != 0: raise Decline('syntax check failed: %s' % r.stderr[-200:])
        bad = set(json.loads(r.stdout))
        for p, c in todo.items(): PARSED[(p, sha(c))] = p in bad
    return {p for p, c in files.items() if PARSED[(p, sha(c))]}
CLOSERS = ('}', '};', '});', ')', ');', ']', '];', '})', '}))', '}));')

def base_text(rel):
    p = os.path.join(BASE, rel)
    try: return open(p, encoding='utf8', errors='surrogateescape').read()
    except (FileNotFoundError, IsADirectoryError, NotADirectoryError): return None

class Decline(Exception): pass
def sha(s): return hashlib.sha256(s.encode('utf8', 'surrogateescape')).hexdigest()

# ---------------- workers ----------------
class Sched:
    """Worker pool with shortest-selection-first hand-out: a waiting request with the fewest estimated files to run gets the
    next free worker; anyone who has waited WAIT_CAP s goes first in arrival order (no starvation). A waiter whose caller
    hung up is dropped (alive() false) instead of running for nobody. get_nowait() (split's second worker) only takes a
    worker nobody is waiting for."""
    def __init__(self): self.cv = threading.Condition(); self.free = []; self.wait = []
    def put(self, port):
        with self.cv: self.free.append(port); self.cv.notify_all()
    def qsize(self): return len(self.free)
    def waiting(self): return len(self.wait)
    def _first(self):
        now = time.time()
        return min(self.wait, key=lambda w: (0, w[0]) if now - w[0] > WAIT_CAP else (1, w[1], w[0]))
    def get(self, est=0, alive=None):
        me = [time.time(), est]
        with self.cv:
            self.wait.append(me)
            try:
                while True:
                    if self.free and self._first() is me: return self.free.pop(0)
                    self.cv.wait(1.0)
                    if alive and not alive(): raise Decline('caller disconnected while queued')
            finally:
                self.wait.remove(me); self.cv.notify_all()
    def get_nowait(self):
        with self.cv:
            if self.free and not self.wait: return self.free.pop(0)
            raise queue.Empty
WAIT_CAP = float(os.environ.get('WAIT_CAP', '60'))
class Slots:
    """Load rule: Vitest forks running at once on this machine <= cores (test verdicts change when forks outnumber cores:
    timeouts, races). A /run of n files on a worker with maxWorkers F holds min(n, F) slots; render-only runs hold none."""
    def __init__(self, cap): self.cv = threading.Condition(); self.cap = cap; self.used = 0; self.peak = 0
    def acquire(self, n):
        with self.cv:
            while self.used + n > self.cap: self.cv.wait()
            self.used += n; self.peak = max(self.peak, self.used)
    def release(self, n):
        with self.cv: self.used -= n; self.cv.notify_all()
CORES = int(os.environ.get('CORES') or os.cpu_count() or 4)
SLOTS = Slots(CORES)
def wrun(port, body):
    n = min(len(body.get('files') or []), int(WINFO.get(port, {}).get('maxWorkers') or 4), CORES)
    if n: SLOTS.acquire(n)
    try: return wcall(port, '/run', body)
    finally:
        if n: SLOTS.release(n)
FREE = Sched()
INFL = {}   # memo key -> Event while some request is running that unit (in-flight dedupe)
WINFO = {}
def wcall(port, path, body, timeout=900):
    if port is None and path == '/importers':   # estimate-only selection (before a worker is taken): coverage loaders
        return {'tests': sorted(set().union(*[LOADERS.get(f, set()) for f in body['files']]) if body['files'] else set()), 'unknown': []}
    rq = urllib.request.Request('http://127.0.0.1:%d%s' % (port, path), data=json.dumps(body).encode(), headers={'content-type': 'application/json'})
    return json.loads(urllib.request.urlopen(rq, timeout=timeout).read())

# ---------------- selection ----------------
def select(delta, port):
    """delta: {rel: text|None} (only paths that differ from base). -> (to_run set, full, reasons, coverage_only)"""
    run, full, reasons, cov_only = set(), False, [], True
    def fallback(p, rule):
        nonlocal cov_only
        cov_only = False
        imp = wcall(port, '/importers', {'files': [p]})
        ts = set(imp['tests']) | LOADERS.get(p, set())
        run.update(ts); reasons.append((p, rule, len(ts)))
    bad = syntax_errors({p: c for p, c in delta.items() if c is not None and p.endswith(CODE_EXT) and not TEST_RE.search(p)})
    for p, new in sorted(delta.items()):
        old = base_text(p)
        if p in bad: fallback(p, 'syntax-error'); continue
        in_tree = p.startswith(('packages/', 'excalidraw-app/'))
        if IGNORE_RE.match(p):   # tool caches in the session upper (vitest results cache, eslint cache): not read for results
            reasons.append((p, 'ignored-cache', 0)); continue
        if '/' not in p and not TEST_RE.search(p):
            if p.endswith(CODE_EXT) and not CONFIG_RE.match(p):
                fallback(p, 'root-code-file'); continue
            if not CONFIG_RE.match(p):   # e.g. notes.md, out.txt at the repo root: nothing loads them unless an edited file does
                cov_only = False; reasons.append((p, 'inert-root-file', 0)); continue
        if not in_tree or '/node_modules/' in '/' + p:
            full = True; cov_only = False; reasons.append((p, 'full:outside-tree-or-config', len(TESTS))); continue
        if p.endswith(STYLE_EXT):   # vite compiles styles in the main process; not covered -> run everything
            full = True; cov_only = False; reasons.append((p, 'full:stylesheet', len(TESTS))); continue
        if '/__snapshots__/' in p and p.endswith('.snap'):
            owner = os.path.join(os.path.dirname(os.path.dirname(p)), os.path.basename(p)[:-5])
            cov_only = False
            if owner in EXEC or os.path.exists(os.path.join(BASE, owner)) or delta.get(owner):
                run.add(owner); reasons.append((p, 'snapshot', 1))
            else: full = True; reasons.append((p, 'full:orphan-snapshot', len(TESTS)))
            continue
        if TEST_RE.search(p):
            if new is not None: run.add(p)
            imp = wcall(port, '/importers', {'files': [p]}); run.update(t for t in imp['tests'] if t != p)
            reasons.append((p, 'test-file', 1 + len(imp['tests']))); continue
        if not p.endswith(CODE_EXT):
            full = True; cov_only = False; reasons.append((p, 'full:non-code-asset', len(TESTS))); continue
        if old is None:
            # new source file: no base test loads it; another changed file must import it (import-export rule catches that)
            # unless it can shadow an existing module (red-team B4: range.js next to range.ts; vite resolves .js/.mjs first) or is a
            # directory index: then everything that imports a same-stem sibling (or the directory) may now load the new file
            d, b = os.path.split(p); stem = b.rsplit('.', 1)[0]
            sib = [os.path.join(d, f) for f in (os.listdir(os.path.join(BASE, d)) if os.path.isdir(os.path.join(BASE, d)) else [])
                   if f.rsplit('.', 1)[0] == stem and f != b]
            if stem == 'index' and d:
                pd = os.path.join(BASE, os.path.dirname(d))
                sib += [os.path.join(os.path.dirname(d), f) for f in (os.listdir(pd) if os.path.isdir(pd) else [])
                        if f.rsplit('.', 1)[0] == os.path.basename(d) and os.path.isfile(os.path.join(pd, f))]
            if sib or stem == 'index':
                for q in sib or [d]: fallback(q, 'new-file-shadows')
                continue
            cov_only = False; reasons.append((p, 'new-source-file', 0)); continue
        if new is None: fallback(p, 'deleted-file'); continue
        if CFG_INSTANCE: fallback(p, 'config-hash:importers'); continue
        if p not in STMTS: fallback(p, 'no-coverage'); continue
        ol, nl = old.split('\n'), new.split('\n')
        sm = difflib.SequenceMatcher(None, ol, nl, autojunk=False)
        hit_rules = set(); touched = set()
        for tag, i1, i2, j1, j2 in sm.get_opcodes():
            if tag == 'equal': continue
            o, n = ol[i1:i2], nl[j1:j2]
            if IMPORT_RE.search('\n'.join(o + n)): hit_rules.add('import-export'); continue
            if any('\n'.join(o).count(t) != '\n'.join(n).count(t) for t in STRUCT): hit_rules.add('structure'); continue
            if any(l and not l[0].isspace() and l.strip() not in CLOSERS for l in o + n): hit_rules.add('module-scope'); continue
            lines = set(range(i1 + 1, i2 + 1)) if i2 > i1 else {i1, i1 + 1}
            if any(0 < l <= len(ol) and l not in STMTS[p] for l in lines): hit_rules.add('no-statement'); continue
            touched |= lines
        if hit_rules: fallback(p, '+'.join(sorted(hit_rules)))
        if touched:
            ts = {tf for tf in LOADERS.get(p, ()) if EXEC[tf][p] & touched}
            run.update(ts); reasons.append((p, 'coverage', len(ts)))
    if full: run = set(TESTS) | {p for p, v in delta.items() if TEST_RE.search(p) and v is not None}
    return run, full, reasons, cov_only

# ---------------- command parsing ----------------
RUNNERS = [(['pnpm', 'test'], 'pnpm-test'), (['pnpm', 'run', 'test'], 'pnpm-test'), (['pnpm', 'test:app'], 'pnpm-script'), (['pnpm', 'run', 'test:app'], 'pnpm-script'), (['npx', 'vitest'], 'bare'),
           (['pnpm', 'vitest'], 'bare'), (['pnpm', 'exec', 'vitest'], 'bare'), (['node_modules/.bin/vitest'], 'bare'),
           (['./node_modules/.bin/vitest'], 'bare')]
SAFE = {'tail', 'head', 'grep', 'egrep', 'sed', 'sort', 'uniq', 'wc', 'cut', 'cat', 'tr'}
def parse_cmd(cmd):
    """-> dict(kind, script_args, filters, merged, pipe, or_true) or Decline. Shape:
    [timeout N] <runner> [run|--run|--watch=false|<file filter>]... [2>&1] [| safe-filter ...]... [|| true]"""
    try:
        lx = shlex.shlex(cmd, posix=True, punctuation_chars='|&;<>'); lx.whitespace_split = True
        toks = list(lx)
    except ValueError as e: raise Decline('cmd parse: %s' % e)
    OPS = {'|', '||', '&&', ';', '&', '>', '>>', '<', '>&', '<&', '&>', ';;'}
    if len(toks) > 2 and toks[0] == 'cd' and toks[2] == '&&' and os.path.normpath(toks[1]) in ('.', CANON, BASE): toks = toks[3:]
    i = 0; head = []
    while i < len(toks) and toks[i] not in OPS: head.append(toks[i]); i += 1
    rest = toks[i:]; merged = False
    if head and head[-1] == '2' and rest[:2] == ['>&', '1']: head = head[:-1]; rest = rest[2:]; merged = True
    ci = False; color = False
    while head and re.fullmatch(r'CI=(?:true|1)|FORCE_COLOR=\w*', head[0]):
        if head[0].startswith('FORCE_COLOR'): color = head[0] not in ('FORCE_COLOR=', 'FORCE_COLOR=0')
        head = head[1:]; ci = True
    if head[:1] == ['timeout']:
        if len(head) < 2 or not re.fullmatch(r'\d+[smh]?', head[1]): raise Decline('timeout form')
        head = head[2:]
    runner = None
    for pre, kind in sorted(RUNNERS, key=lambda x: -len(x[0])):
        if head[:len(pre)] == pre: runner = (pre, kind); break
    if not runner: raise Decline('runner not supported: %s' % ' '.join(head[:3]))
    args = head[len(runner[0]):]
    filters, mode_ok, pattern, reporter, nocolor = [], ci, None, 'default', False
    k = 0
    if '--' in args:
        # 'pnpm test -- --run x': vitest receives '-- --run x' and ignores everything after '--' (cold ran the FULL suite);
        # the run is one-shot because the environment has CI=true (workers + cold references run with CI=true)
        dd = args.index('--'); after = args[dd + 1:]
        if any(not re.fullmatch(r'--run|--watch=false|[\w./@+-]+', a) for a in after): raise Decline('args after --')
        args_scan = args[:dd]; mode_ok = True
    else: args_scan = args
    while k < len(args_scan):
        a = args_scan[k]; nxt = args_scan[k + 1] if k + 1 < len(args_scan) else None
        if a in ('--watch=false', '--run') or (a == 'run' and k == 0 and runner[1] == 'bare'): mode_ok = True
        elif a in ('-t', '--testNamePattern') or a.startswith('--testNamePattern='):
            if pattern is not None: raise Decline('two name patterns')
            if '=' in a: pattern = a.split('=', 1)[1]
            else:
                if nxt is None: raise Decline('-t without value')
                pattern = nxt; k += 1
            try: re.compile(pattern)
            except re.error: raise Decline('pattern not a python-compatible regex')
        elif re.fullmatch(r'--reporter=(default|verbose|dot)', a): reporter = a.split('=', 1)[1]
        elif a == '--reporter' and nxt in ('default', 'verbose', 'dot'): reporter = nxt; k += 1
        elif a == '--no-color': nocolor = True   # workers render with colors (process-wide); strip them per request
        elif a.startswith('-') or ':' in a or '*' in a: raise Decline('unsupported arg %s' % a)
        else: filters.append(a)
        k += 1
    # no run flag: vitest only watches with a TTY and no CI (watch = !CI && stdin.isTTY); keeld calls have no TTY -> one-shot run
    segs, cur = [], []
    for t in rest:
        if t == '|': segs.append(cur); cur = []
        elif t == '||': segs.append(cur); cur = ['||']
        elif t in OPS: raise Decline('pipeline op %s' % t)
        else: cur.append(t)
    segs.append(cur)
    if segs[0]: raise Decline('tokens after runner args: %s' % segs[0][:3])
    pipes, or_true = [], False
    for s in segs[1:]:
        if s[:1] == ['||']:
            if s[1:] != ['true']: raise Decline('|| other than true')
            or_true = True; continue
        if or_true: raise Decline('pipe after ||')
        if not s or s[0] not in SAFE: raise Decline('pipe cmd not allowed: %s' % (s[:1],))
        if s[0] == 'sed' and any(x.startswith('-i') or x.startswith('--in-place') for x in s): raise Decline('sed -i')
        if any('$(' in x or BT in x for x in s): raise Decline('substitution')
        pipes.append(s)
    pipe = ' | '.join(shlex.join(s) for s in pipes)
    return dict(kind=runner[1], script_args=args, filters=filters, merged=merged, pipe=pipe, or_true=or_true, pattern=pattern, reporter=reporter, nocolor=nocolor, color=color)

def match_filters(filters, universe):
    if not filters: return None
    out = set()
    for tf in universe:
        t = tf.lower()
        for f in filters:
            fl = os.path.normpath(f).lower()
            if fl.startswith('./'): fl = fl[2:]
            if fl in t or f.lower() in t: out.add(tf); break
    return out

# ---------------- memo ----------------
MEMO, MLOCK = {}, threading.Lock()
STATS = collections.Counter(); TIMES = []
def memo_key(tf, delta_sha, cov_only, restrict):
    if not cov_only: return (tf, 'ALL', delta_sha)
    deps = set(EXEC.get(tf, {})) | {tf}
    sub = sorted((p, s) for p, s in restrict.items() if p in deps)
    return (tf, 'DEP', sha(json.dumps(sub)))

# ---------------- blobs ----------------
BLOBS, BLOCK = {}, threading.Lock()
def blob(url, s):
    if s in BLOBS: return BLOBS[s]
    rq = urllib.request.Request(url.rstrip('/') + '/' + s, headers={'Authorization': 'Bearer ' + TOKEN})
    b = urllib.request.urlopen(rq, timeout=60).read()
    if hashlib.sha256(b).hexdigest() != s: raise ValueError('blob sha mismatch ' + s)
    t = b.decode('utf8', 'surrogateescape')
    with BLOCK: BLOBS[s] = t
    return t

# ---------------- run ----------------
def rebase(e, repo):
    """A memo entry made on another worker's checkout carries its absolute paths (error stacks, snapshot filepath, console
    origins): rewrite them to this worker's checkout, else the reporter prints '../vt1/...' frames and drops the snapshot summary."""
    src = e.get('repo')
    if not src or src == repo: return {k: v for k, v in e.items() if k != 'repo'}
    sub = lambda s: s.replace(src + '/', repo + '/')
    return {'file': sub(e['file']), 'snap': json.loads(sub(json.dumps(e['snap']))) if e['snap'] else e['snap'],
            'logs': json.loads(sub(json.dumps(e['logs'])))}

SPLIT_MIN = int(os.environ.get('SPLIT_MIN', '8'))
ANSI_RE = re.compile(r'\x1b\[[0-9;]*m')
PAT_MAX = int(os.environ.get('PAT_MAX', '40'))
def split_run(port, other, delta, todo, inject, onl, ex):
    """Many files to run and a second worker idle: each worker runs half (in parallel, own forks), then the first worker
    renders the whole report with the other half injected like memo entries (paths rebased). Any unhandled error in either
    half -> rerun everything on one worker (the report must carry the errors exactly as a single run prints them)."""
    try:
        mine, theirs = todo[0::2], todo[1::2]
        box = {}
        th = threading.Thread(target=lambda: box.update(b=wrun(other, {'delta': delta, 'files': theirs, 'inject': {}, 'only': onl, **ex})))
        th.start()
        ra = wrun(port, {'delta': delta, 'files': mine, 'inject': {}, 'only': onl, **ex})
        th.join(); rb = box.get('b') or {'error': 'split: no result'}
    finally:
        FREE.put(other)
    if 'error' in ra or 'error' in rb or ra.get('unhandled_errors') or rb.get('unhandled_errors') or \
            any(v is None for v in list((ra.get('results') or {}).values()) + list((rb.get('results') or {}).values())):
        r = wrun(port, {'delta': delta, 'files': todo, 'inject': inject, 'only': onl, **ex}); r['split'] = 'fallback'; return r
    res = dict(ra['results'])
    for tf, v in rb['results'].items():
        res[tf] = rebase({'file': v['file'], 'snap': v['snap'], 'logs': v.get('logs') or [], 'repo': WINFO[other]['repo']}, WINFO[port]['repo'])
    inj = dict(inject); inj.update({tf: {'file': v['file'], 'snap': v['snap'], 'logs': v.get('logs') or []} for tf, v in res.items()})
    r = wrun(port, {'delta': delta, 'files': [], 'inject': inj, 'only': onl, **ex})
    r['results'] = res; r['unhandled_errors'] = 0; r['split'] = [len(mine), len(theirs), other]
    return r

def plan(delta, restrict, pc, port):
    """-> (files to show fresh-or-memo results for, memo key per file, full, reasons, coverage_only, only, universe)"""
    run, full, reasons, cov_only = select(delta, port)
    universe = set(TESTS) | {p for p, v in delta.items() if TEST_RE.search(p) and v is not None}
    universe -= {p for p, v in delta.items() if v is None}
    only = match_filters(pc['filters'], universe)
    if only is not None and not only: raise Decline('no test files match filters')
    if only is not None: run &= only
    run &= universe
    pat = pc['pattern']
    if pat is not None:
        # -t: every file the CLI would run gets a fresh run under the pattern (base results were made without it);
        # memo per (file, pattern, loaded contents) still applies
        run = set(only if only is not None else universe)
        if len(run) > PAT_MAX: raise Decline('-t over %d files (%d)' % (PAT_MAX, len(run)))
    TL.fill = set()
    if CFG_INSTANCE:
        scope = set(only) if only is not None else set(universe)
        with HLOCK: TL.fill = scope - HAVE - run
        run = run | TL.fill
    dkey = sha(json.dumps(sorted(restrict.items())))
    keys = {}
    for tf in run:
        k = memo_key(tf, dkey, cov_only, restrict)
        keys[tf] = (k[0], 'PAT', pat, k[1], k[2]) if pat is not None else k
    return run, keys, full, reasons, cov_only, only, universe

def handle(req):
    t0 = time.time()
    if req.get('tool', 'test') != 'test': raise Decline('tool %s' % req.get('tool'))
    if (req.get('cwd') or '.') not in ('.', './', ''): raise Decline('cwd %s' % req.get('cwd'))
    cmd = req.get('cmd') or ('pnpm test:app ' + ' '.join(req.get('argv') or []))
    pc = parse_cmd(cmd)
    # Claude Code's Bash has no TTY -> vitest prints plain; colour only when asked (FORCE_COLOR prefix/env, or 'color' in the request)
    if not (pc.get('color') or req.get('color') or (req.get('env') or {}).get('FORCE_COLOR') not in (None, '', '0')): pc['nocolor'] = True
    if not CERT.get('ok'): raise Decline('base not certified: %s' % CERT)
    delta, restrict = {}, {}
    if 'delta_text' in req:   # verify harness: contents inline
        items = [(p, c, None if c is None else sha(c)) for p, c in req['delta_text'].items()]
    else:
        items = [(p, None if s is None else blob(req['blob_url'], s), s) for p, s in (req.get('delta') or {}).items()]
    for p, c, s in items:
        if p.startswith('/') or '..' in p.split('/'): raise Decline('path %s' % p)
        if IGNORE_RE.match(p): continue   # tool state a cold run leaves (vite results cache, pnpm workspace state): not test input
        if c != base_text(p):
            if DECLINE_CFG.match(os.path.basename(p)) or '/node_modules/' in '/' + p: raise Decline('config/dependency file in delta: %s' % p)
            delta[p] = c; restrict[p] = s if s is not None else 'DEL'
    t_blob = time.time()
    no_memo = req.get('no_memo')
    # estimate (coverage loaders stand in for worker importers): declines before queueing, and orders the queue
    e_run, e_keys, *_ = plan(delta, restrict, pc, None)
    with MLOCK: est = sum(1 for tf in e_run if no_memo or e_keys[tf] not in MEMO)
    port = FREE.get(est, req.get('_alive'))
    t_got = time.time()
    mine = []
    try:
        run, keys, full, reasons, cov_only, only, universe = plan(delta, restrict, pc, port)
        pat = pc['pattern']
        t_sel = time.time()
        inject, todo, waits = {}, [], []
        with MLOCK:
            for tf in sorted(run):
                k = keys[tf]
                if k in MEMO and not no_memo: inject[tf] = rebase(MEMO[k], WINFO[port]['repo'])
                elif k in INFL and not no_memo: waits.append((tf, k, INFL[k]))
                else:
                    todo.append(tf)
                    if not no_memo and k not in INFL: INFL[k] = threading.Event(); mine.append(k)
        for tf, k, ev in waits:   # same unit already running for another request: wait for its result instead of rerunning
            ev.wait(600)
            with MLOCK:
                if k in MEMO: inject[tf] = rebase(MEMO[k], WINFO[port]['repo'])
                else: todo.append(tf)
        todo.sort()
        t_wait = time.time()
        onl = sorted(only) if only is not None else None
        ex = {'pattern': pat, 'reporter': pc['reporter']}
        split = None
        if len(todo) >= SPLIT_MIN:
            try: split = FREE.get_nowait()
            except queue.Empty: split = None
        if split is None:
            r = wrun(port, {'delta': delta, 'files': todo, 'inject': inject, 'only': onl, **ex})
        else:
            r = split_run(port, split, delta, todo, inject, onl, ex)
        if 'error' in r: raise RuntimeError(r['error'])
        if r.get('unhandled_errors', 0) == 0:
            with MLOCK:
                for tf, v in (r.get('results') or {}).items():
                    if v: MEMO[keys[tf]] = {'file': v['file'], 'snap': v['snap'], 'logs': v.get('logs') or [], 'repo': WINFO[port]['repo']}
        if CFG_INSTANCE and pat is None and r.get('unhandled_errors', 0) == 0:
            cand = {tf: v for tf, v in (r.get('results') or {}).items() if v and tf in TL.fill}
            plain = all(c is not None and p.endswith(CODE_EXT) and p.startswith(('packages/', 'excalidraw-app/')) and base_text(p) is not None and not TEST_RE.search(p) for p, c in delta.items())
            aff = set()
            if delta and plain and cand:
                aff = set(wcall(port, '/importers', {'files': sorted(delta)})['tests']).union(*[LOADERS.get(p, set()) for p in delta])
            ad = {tf: {'file': v['file'], 'snap': v['snap'], 'logs': v.get('logs') or []} for tf, v in cand.items()
                  if not delta or (plain and tf not in aff and not v.get('fail'))}
            if ad:
                wcall(port, '/adopt', {'inject': ad})
                with HLOCK: HAVE.update(ad)
            r['adopted'] = len(ad)
    finally:
        FREE.put(port)
        with MLOCK:
            for k in mine: INFL.pop(k).set()
    t_run = time.time()
    wrepo = WINFO[port]['repo']
    fix = lambda s: s.replace(wrepo, CANON)
    body_out, body_err, body_all = fix(r['stdout']), fix(r['stderr']), fix(r['merged'])
    if pc['nocolor']: body_out, body_err, body_all = (ANSI_RE.sub('', x) for x in (body_out, body_err, body_all))
    exit_ = r['exit']
    if pc['kind'] in ('pnpm-script', 'pnpm-test'):
        sa = ' '.join(pc['script_args'])
        pre = '$ vitest ' + sa + '\n'
        post = ('[ELIFECYCLE] Command failed with exit code %d.\n' % exit_) if exit_ else ''
        if pc['kind'] == 'pnpm-test':   # 'pnpm test' -> 'pnpm test:app' -> vitest: two frames (checked against cold p01/p02)
            pre = ('$ pnpm test:app ' + sa).rstrip() + '\n' + ('$ vitest ' + sa).rstrip() + '\n'
            if exit_: post += '[ELIFECYCLE] Test failed. See above for more details.\n'
        so, se, merged = body_out + post, pre + body_err, pre + body_all + post
    else:
        so, se, merged = body_out, body_err, body_all
    if pc['merged']: so, se = merged, ''
    if pc['pipe']:
        p = subprocess.run(['bash', '-c', pc['pipe']], input=so.encode('utf8', 'surrogateescape'), capture_output=True, cwd='/tmp')
        so = p.stdout.decode('utf8', 'surrogateescape'); se = se + p.stderr.decode('utf8', 'surrogateescape'); exit_ = p.returncode
    if pc['or_true']: exit_ = 0
    ms = (time.time() - t0) * 1000
    STATS['calls'] += 1; STATS['ran_files'] += len(todo); STATS['memo_files'] += len(inject); STATS['full' if full else 'selective'] += 1
    TIMES.append(ms)
    return dict(exit=exit_, stdout=so, stderr=se, ms=round(ms, 1), how='warm-proc',
                detail=dict(selected=len(run), ran=len(todo), memo=len(inject), base_reused=len(universe if only is None else only) - len(run),
                            full=full, coverage_only=cov_only, rules=reasons[:20], ran_files=todo[:30], filters=pc['filters'],
                            worker=port, blob_ms=round((t_blob - t0) * 1000, 1), select_ms=round((t_sel - t_blob) * 1000, 1),
                            worker_ms=round((t_run - t_wait) * 1000, 1), queue_ms=round((t_got - t_blob) * 1000, 1), inflight_wait_ms=round((t_wait - t_sel) * 1000, 1), est=est, inflight_units=len(waits), wdetail=r.get('detail'), split=r.get('split'), **(dict(cfg_instance=True, hash_base_files=len(HAVE), adopted=r.get('adopted', 0), on_demand=len(TL.fill)) if CFG_INSTANCE else {})))

# ---------------- certification: each worker's base render == the cold full base run (after normalize) ----------------
CERT = {}
def certify():
    global TESTS
    if CFG_INSTANCE:
        for port in WPORTS:
            h = json.loads(urllib.request.urlopen('http://127.0.0.1:%d/' % port, timeout=30).read()); WINFO[port] = h
            TESTS = sorted(h['tests']); FREE.put(port)
        CERT.update(ok=True, mode='config-instance', serving=list(WPORTS), at=time.strftime('%H:%M:%S')); return
    co, ce = open(CB + '.out').read(), open(CB + '.err').read()
    det = {}
    for port in WPORTS:
        h = json.loads(urllib.request.urlopen('http://127.0.0.1:%d/' % port, timeout=30).read()); WINFO[port] = h
        r = wcall(port, '/render', {})
        out = r['stdout'].replace(h['repo'], CANON); err = r['stderr'].replace(h['repo'], CANON)
        so, se = frame.pnpm_frame('vt', out, r['exit'])
        a = frame.normalize('vt', so) == frame.normalize('vt', co.replace(BASE, CANON))
        b = frame.normalize('vt', se + err) == frame.normalize('vt', ce.replace(BASE, CANON))
        det[port] = dict(stdout_eq=a, stderr_eq=b, exit=r['exit'])
        if a and b: FREE.put(port)   # a worker whose base run differs from the cold base run never serves (restart it)
    ok = any(d['stdout_eq'] and d['stderr_eq'] for d in det.values())
    CERT.update(ok=ok, workers=det, serving=[p for p, d in det.items() if d['stdout_eq'] and d['stderr_eq']], at=time.strftime('%H:%M:%S'))

class H(BaseHTTPRequestHandler):
    def log_message(self, *a): pass
    def reply(self, code, obj):
        b = json.dumps(obj).encode(); self.send_response(code); self.send_header('content-type', 'application/json')
        self.send_header('content-length', str(len(b))); self.end_headers(); self.wfile.write(b)
    def alive(self):
        """caller still connected? (readable socket with no data = EOF = hung up)"""
        import select as _sel, socket as _so
        try:
            r, _, _ = _sel.select([self.connection], [], [], 0)
            return not r or bool(self.connection.recv(1, _so.MSG_PEEK))
        except OSError: return False
    def auth(self):
        if self.headers.get('Authorization') != 'Bearer ' + TOKEN: self.reply(401, {'error': 'bearer required'}); return False
        return True
    def do_GET(self):
        if not self.auth(): return
        t = sorted(TIMES)
        q = lambda f: round(t[min(len(t) - 1, int(f * len(t)))], 1) if t else None
        self.reply(200, dict(ok=CERT.get('ok'), cert=CERT, stats=STATS, memo_entries=len(MEMO), p50_ms=q(.5), p95_ms=q(.95), free_workers=FREE.qsize(), waiting=FREE.waiting(), inflight_units=len(INFL), forks_now=SLOTS.used, forks_max=CORES, forks_peak=SLOTS.peak, tests=len(TESTS)))
    def do_POST(self):
        if not self.auth(): return
        try:
            req = json.loads(self.rfile.read(int(self.headers.get('content-length') or 0)) or b'{}')
            req['_alive'] = self.alive
            self.reply(200, handle(req))
        except Decline as e:
            STATS['declined'] += 1; self.reply(422, {'error': 'declined: %s' % e})
        except Exception as e:
            import traceback; STATS['errors'] += 1; self.reply(500, {'error': repr(e), 'trace': traceback.format_exc()[-2000:]})

if __name__ == '__main__':
    certify()
    print('testd cert', json.dumps(CERT), flush=True)
    import socket
    BIND = os.environ.get('BIND', '::')   # keeld machines: BIND=127.0.0.1 (handler reached only through keeld)
    class S6(ThreadingHTTPServer): address_family = socket.AF_INET6 if ':' in BIND else socket.AF_INET
    srv = S6((BIND, PORT), H); srv.daemon_threads = True
    srv.serve_forever()
