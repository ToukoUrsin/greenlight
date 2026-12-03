#!/usr/bin/env python3
"""memo_patch.py IN OUT: keel-trace under memo/keeld.py, as a program (memo/ is not edited). Wave 3 = four changes:
 1. tracer: run mode 'keel' (request "mode":"keel", or KEEL_TRACER=keel for mode auto => the miss itself is traced inline,
    no background re-run); parse_trace accepts keel-trace JSONL; at most 60 traces at once (keel-trace has 64 slots).
 2. /tmp is session state instead of 'uncacheable: tmp-io': Node's compile caches in /tmp are ignored like ~/.cache
    (KEEL_TMP_CACHES regex); tmp files a run creates and deletes are internal; tmp files it
    reads are read-set entries valued inside the session's private /tmp; tmp files it leaves behind are stored (e['tmpw'])
    and replayed on a hit. Entries with tmp state carry the read ['e','/.keel/session-tmp','v1'], which only a patched
    keeld satisfies, so an unpatched reader (front, old keeld) misses instead of answering from the host's /tmp.
 3. hit path: check_entry looks only at (reads whose recorded value differs from base) + (session-changed paths that the
    entry read) + (reads outside the workspace, once per 'outside generation'), not at every read. Old loop kept as
    check_entry_old; request "check":"old"|"both" (both = run the two and fail loudly on any disagreement).
 4. (KEEL_HASHCACHE=file) hash through keel-hash's stat cache. Off by default: measured slower.
Store format (memo.jsonl) is unchanged except the optional 'tmpw' field. Every edit is an exact-string replacement that must
match once, so a changed keeld.py fails loudly instead of half-patching."""
import sys
src = open(sys.argv[1]).read()
def sub(a, b):
    global src
    assert src.count(a) == 1, 'anchor not found exactly once: %r' % a[:70]
    src = src.replace(a, b)
# ---- 1. tracer
sub("    if mode == 'plain':\n        inner = [",
    "    if mode == 'keel':\n        inner = [KEEL_TRACE_BIN, '-u', 'user', '--out', tr, '--', 'env', '-i'] + envargs + ['bash', '-c', cmd]\n    elif mode == 'plain':\n        inner = [")
sub("def _run(argv, rdir, tr, mode, timeout_s, t0, holder=None):\n",
    "def _run(argv, rdir, tr, mode, timeout_s, t0, holder=None):\n"
    "    if mode == 'plain': EXT_GEN[0] += 1          # an untraced run may have changed files outside the workspace\n"
    "    if mode != 'keel': return _run0(argv, rdir, tr, mode, timeout_s, t0, holder)\n"
    "    with KT_SEM: return _run0(argv, rdir, tr, mode, timeout_s, t0, holder)\n"
    "def _run0(argv, rdir, tr, mode, timeout_s, t0, holder=None):\n")
sub("# outputs are compared after workload/normalize.py", '''import bisect
import keeltrace as _kt, keelhash as _kh
KEEL_TRACE_BIN = os.environ.get('KEEL_TRACE_BIN', '/usr/local/bin/keel-trace-bin')   # not under /home/user: keeld hides those dirs from commands
KT_SEM = threading.BoundedSemaphore(60)
_parse_strace = parse_trace
def parse_trace(path, cwd0):
    with open(path, 'rb') as f: first = f.read(1)
    return _kt.parse_keel_trace(path) if first == b'{' else _parse_strace(path, cwd0)
_HC = _kh.HashCache(os.environ['KEEL_HASHCACHE']) if os.environ.get('KEEL_HASHCACHE') else None

# ---- session-private /tmp as state
TMP_SENTINEL = '/.keel/session-tmp'
# content-addressed compile caches: results do not depend on them (same rule as memo's IGNORE_PREFIX for ~/.cache)
TMP_CACHE_RE = re.compile(os.environ.get('KEEL_TMP_CACHES', '^/tmp/(node-compile-cache|v8-compile-cache-[0-9]+)(/|$)'))
def _is_tmp(p): return p.startswith('/tmp') and (len(p) == 4 or p[4] == '/')
def _tmp_snapshot(sess):
    """path -> value before the run ('d', 'L<target>', 'f<sha>' for files up to 4 MB, None = not valued)"""
    names = {}
    for dp, dns, fns in os.walk(sess.tmp):
        for n in dns + fns:
            real = os.path.join(dp, n); p = '/tmp' + real[len(sess.tmp):]; v = None
            if not TMP_CACHE_RE.match(p):
                try:
                    st = os.lstat(real)
                    if S.S_ISDIR(st.st_mode): v = 'd'
                    elif S.S_ISLNK(st.st_mode): v = 'L' + os.readlink(real)
                    elif S.S_ISREG(st.st_mode) and st.st_size <= (4 << 20): v = 'f' + file_sha(real)
                except OSError: pass
            names[p] = v
        if len(names) > 20000: return None
    return names
def _tmp_classify(sess, tmp_ev, reasons):
    """-> (reads [[kind, path, pre-run value]], survivors [[path, value]]) for the run's /tmp events"""
    pre = sess.__dict__.pop('pretmp', None)
    if not tmp_ev: return [], []
    if pre is None: reasons.add('tmp-io'); return [], []        # no pre-run listing (async shadow re-run): old rule
    written, order, reads = set(), [], {}
    for op, p, kind in tmp_ev:
        if op == 'w':
            if p not in written: written.add(p); order.append(p)
        elif p not in written:
            reads.setdefault((kind, p), None)
    rl = []
    for (kind, p) in reads:
        if kind == 'D':
            if p == '/tmp' or p in pre:
                if any(os.path.dirname(w) == p for w in written): reasons.add('tmp-list-after-write:' + p); continue
                v = 'D' + sha('\\0'.join(sorted(os.path.basename(q) for q in pre if os.path.dirname(q) == p)).encode())
            else: v = '-'
        elif p == '/tmp': continue
        elif p not in pre: v = '-'
        elif p in written:                                        # read, then changed by this run: the pre-run value
            v = pre[p]
            if v is None or (kind == 'e' and v.startswith('L')): reasons.add('tmp-read-then-write:' + p); continue
        else: v = observe(sess.tmp + p[4:], kind)
        rl.append([kind, p, v])
    for p in order:                                               # a write also depends on what was there before (append, O_EXCL)
        if ('e', p) in reads or ('l', p) in reads: continue
        v = pre[p] if p in pre else '-'
        if v is None: reasons.add('tmp-overwrite:' + p); continue
        rl.append(['l', p, v])
    wl = []
    for p in order:
        real = sess.tmp + p[4:]
        v = observe(real, 'l')
        if v == '-':
            if p in pre: wl.append([p, '-'])
            continue                                              # created and deleted by this run: internal
        if v.startswith('f'):
            if os.path.getsize(real) > (32 << 20): reasons.add('tmp-big:' + p); continue
            with open(real, 'rb') as f: put_blob(f.read())
        elif v[0] not in 'dL': reasons.add('tmp-odd:' + p); continue
        wl.append([p, v])
    if rl or wl: rl.insert(0, ['e', TMP_SENTINEL, 'v1'])
    return rl, wl
def _tmp_replay(sess, tmpw):
    for p, v in sorted(tmpw, key=lambda x: (x[1] == '-', len(x[0]))):
        real = sess.tmp + p[4:]
        if v == '-':
            if os.path.isdir(real) and not os.path.islink(real): shutil.rmtree(real, ignore_errors=True)
            elif os.path.lexists(real): os.remove(real)
            continue
        os.makedirs(os.path.dirname(real), exist_ok=True)
        if v == 'd': os.makedirs(real, exist_ok=True)
        else:
            if os.path.lexists(real) and not os.path.isdir(real): os.remove(real)
            if v.startswith('L'): os.symlink(v[1:], real)
            else:
                with open(real, 'wb') as f: f.write(get_blob(v[1:]))
        os.lchown(real, RUN_UID, RUN_GID)

# outputs are compared after workload/normalize.py''')
sub("        if S.S_ISREG(st.st_mode): return 'f' + file_sha(real)",
    "        if S.S_ISREG(st.st_mode): return 'f' + (_HC.file_sha(real, st) if _HC else file_sha(real))")
# ---- 2. /tmp
sub("    def value(self, path, kind):\n        rel = ws_rel(path)\n",
    "    def value(self, path, kind):\n        if path.startswith('/tmp') and (len(path) == 4 or path[4] == '/'): return observe(self.tmp + path[4:], kind)\n"
    "        if path == '/.keel/session-tmp': return 'v1'\n        rel = ws_rel(path)\n")
sub("    reads, writes, written = {}, [], set()\n    for op, p, kind in ev:\n        if p is None: continue\n"
    "        if p.startswith('/tmp/') and not p.startswith('/tmp/keel-'):\n            reasons.add('tmp-io'); continue\n",
    "    reads, writes, written = {}, [], set()\n    tmp_ev = []\n    if flags: EXT_GEN[0] += 1\n    for op, p, kind in ev:\n        if p is None: continue\n"
    "        if _is_tmp(p) and not p.startswith('/tmp/keel-'):\n            if (p != '/tmp' or kind == 'D') and not TMP_CACHE_RE.match(p): tmp_ev.append((op, p, kind))\n            continue\n")
sub("            if ws_rel(p) is None: reasons.add('write-outside-workspace:' + p); continue\n",
    "            if ws_rel(p) is None: reasons.add('write-outside-workspace:' + p); EXT_GEN[0] += 1; continue\n")
sub("    # pids or time in output -> output not reproducible\n",
    "    tmp_reads, tmp_writes = _tmp_classify(sess, tmp_ev, reasons)\n    # pids or time in output -> output not reproducible\n")
sub("    rl = [[k, p, pre_value(p, k)] for (k, p) in reads]\n",
    "    rl = tmp_reads + [[k, p, pre_value(p, k)] for (k, p) in reads]\n")
sub("    return e, []\n\nPARSE_POOL = None", "    if tmp_writes: e['tmpw'] = tmp_writes\n    return e, []\n\nPARSE_POOL = None")
sub("        pre = dict(sess.manifest)\n        if run_mode == 'async' and is_heavy(cmd)",
    "        pre = dict(sess.manifest)\n        if run_mode != 'async': sess.pretmp = _tmp_snapshot(sess)\n        if run_mode == 'async' and is_heavy(cmd)")
sub("                    for rel, v in e['writes']: sess.write_path(rel, v)\n                    if e['writes']: sess.scan()\n",
    "                    for rel, v in e['writes']: sess.write_path(rel, v)\n                    if e['writes']: sess.scan()\n"
    "                    _tmp_replay(sess, e.get('tmpw') or [])\n")
sub("    hs += [v[1:] for _, v in ws if isinstance(v, str) and v.startswith('f')]\n",
    "    hs += [v[1:] for _, v in ws if isinstance(v, str) and v.startswith('f')]\n"
    "    hs += [v[1:] for _, v in (e.get('tmpw') or []) if v.startswith('f')]\n")
# ---- 3. hit path
sub("# ---------------- async tracing: answer the miss", '''# ---- hit path in O(changed paths)
EXT_GEN = [1]          # bumped whenever something may have changed outside the workspaces (untraced run, traced outside write)
_IX, _EXT_OK = {}, {}
check_entry_old = check_entry
def _entry_index(e):
    ix = _IX.get(e['id'])
    if ix is None:
        ws, ext, tmp, nb = {}, [], [], []
        for k, p, v in e['reads']:
            if _is_tmp(p) or p == TMP_SENTINEL: tmp.append((k, p, v)); continue
            rel = ws_rel(p)
            if rel is None: ext.append((k, p, v)); continue
            ws.setdefault(rel, []).append((k, p, v))
            if base_value(rel, k) != v: nb.append((k, p, v))
        ix = _IX[e['id']] = dict(ws=ws, ext=ext, tmp=tmp, nb=nb, rels=sorted(ws), ext_ok=0)
    return ix
def check_entry(sess, e):
    ix = _entry_index(e)
    for k, p, v in ix['tmp']:
        if sess.value(p, k) != v: return p
    g = EXT_GEN[0]
    if ix['ext_ok'] != g:
        ok = _EXT_OK
        for r in ix['ext']:
            if ok.get(r) != g:
                if ext_value(r[1], r[0]) != r[2]: return r[1]
                ok[r] = g
        ix['ext_ok'] = g
    for k, p, v in ix['nb']:                       # recorded value differs from base: the session must have the same change
        if sess.value(p, k) != v: return p
    ws, man = ix['ws'], sess.manifest
    if len(man) > len(ws):
        for rel, lst in ws.items():
            if sess.hidden(rel):
                for k, p, v in lst:
                    if sess.value(p, k) != v: return p
        return None
    rels, dirty = ix['rels'], sess.dirty
    for m in man:                                  # session-changed paths that this entry read
        lst = ws.get(m)
        if lst:
            for k, p, v in lst:
                if sess.value(p, k) != v: return p
        if m in dirty:                             # whiteout / opaque or new dir / replaced file: everything below is hidden
            pre = m + '/'; i = bisect.bisect_left(rels, pre)
            while i < len(rels) and rels[i].startswith(pre):
                if rels[i] not in man:
                    for k, p, v in ws[rels[i]]:
                        if sess.value(p, k) != v: return p
                i += 1
    return None
# ---------------- async tracing: answer the miss''')
sub("                bad = check_entry(sess, e)\n",
    "                ck = req.get('check') or os.environ.get('KEEL_CHECK', 'new')\n"
    "                bad = check_entry_old(sess, e) if ck == 'old' else check_entry(sess, e)\n"
    "                if ck == 'both':\n"
    "                    bad0 = check_entry_old(sess, e)\n"
    "                    if (bad is None) != (bad0 is None): raise RuntimeError('check mismatch: new=%r old=%r entry=%s' % (bad, bad0, e['id']))\n")
open(sys.argv[2], 'w').write(src)
print('patched ->', sys.argv[2])
