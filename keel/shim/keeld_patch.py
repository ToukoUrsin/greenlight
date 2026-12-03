#!/usr/bin/env python3
"""shim/keeld_patch.py <keeld.py in> <keeld.py out>: tool drop-in shims for keeld (env switch KEEL_SHIMS=1; off = old behaviour).
Small anchored edits (each anchor must occur exactly once, else exit 1 and nothing is written). Touched functions:
  run_cmd (bind the shims + the per-call token file, no whole-suite slots for the shell line), route.cold (a shim call never
  starts a nested local run), _do_exec_locked (line patterns off: route / pipe_try / lint_try / state memo), _exec_run (how +
  detail.shim, no shadow trace / memo entry of a line a shim answered, mode=cold runs without shims), H.do_POST (/shim, per-call
  token instead of the bearer), __main__ (/run/keel-call). New: one block of shim_* functions before '# ---- exec ----'."""
import sys
src = open(sys.argv[1]).read()
if 'KEEL_SHIMS' in src: sys.exit('already patched: ' + sys.argv[1])
def sub(old, new, where='replace'):
    global src
    if src.count(old) != 1: sys.exit('anchor found %d times, need 1: %r' % (src.count(old), old[:90]))
    src = src.replace(old, {'replace': new, 'before': new + old, 'after': old + new}[where])

BLOCK = r'''# ---------------- tool shims (shim/): the agent's shell line runs for real, only the tool binaries are drop-ins ----------------
# KEEL_SHIMS=1: every run binds ROOT/shims/* over node_modules/.bin/{vitest,tsc} (map.json, written by shim/install.py) and a
# per-call token file over /run/keel-call. The drop-in POSTs {tool, argv, cwd, merged, env} to /shim with that token; keeld
# rescans the session (the workspace as of NOW, with files the line wrote before it reached the tool) and asks the same warm
# handlers route() uses. 422 / error / timeout -> the drop-in runs the original pnpm launcher (the real tool) in the call.
SHIMS_ON = os.environ.get('KEEL_SHIMS') == '1'
SHIM_DIR = os.path.join(ROOT, 'shims'); SHIM_CALLFILE = '/run/keel-call'
SHIMCALLS, SHIM_LOCK, _SHIM_MAP = {}, threading.Lock(), dict(sig=None, v=[])
def shim_binds():
    p = os.path.join(SHIM_DIR, 'map.json')
    try:
        st = os.stat(p); sig = (st.st_mtime_ns, st.st_size)
        if _SHIM_MAP['sig'] != sig: _SHIM_MAP.update(sig=sig, v=[(a, b) for a, b in json.load(open(p))])
    except Exception: return []
    return _SHIM_MAP['v']
def shim_open(sess, rdir, binds, background):
    """-> the call's record (token, hits) after adding its binds, or None when this run uses the real tools"""
    if not SHIMS_ON or background or getattr(QW, 'guard', None) or getattr(QW, 'noshim', False) or getattr(cur_call(), 'noshim', False): return None
    sb = [(a, b) for a, b in shim_binds() if os.path.isfile(os.path.join(sess.merged, b)) and not os.path.islink(os.path.join(sess.merged, b))]
    if not sb or not os.path.exists(SHIM_CALLFILE): return None
    tok = uuid.uuid4().hex + uuid.uuid4().hex
    cf = os.path.join(rdir, 'call')
    with open(cf, 'w') as f: f.write('%s\nhttp://127.0.0.1:%d/shim\n' % (tok, PORT))
    os.chmod(cf, 0o644)
    binds.append((cf, SHIM_CALLFILE))
    binds.extend((a, WS + '/' + b) for a, b in sb)
    rec = dict(tok=tok, sess=sess, rdir=rdir, hits=[], lock=threading.Lock(), held=None, closed=False)
    with SHIM_LOCK: SHIMCALLS[tok] = rec
    return rec
def _shim_release(held):
    for k, w in held:
        if k == 'h': HEAVY_SEM.release()
        else: TEST_W.release(w)
    del held[:]
def shim_close(rec):
    if rec is None: return
    with SHIM_LOCK:
        SHIMCALLS.pop(rec['tok'], None); rec['closed'] = True
        if rec['held']: _shim_release(rec['held'])
def shim_admit(rec, tool, argv):
    """a declined vitest runs for real inside the call: it takes the slots a cold test line takes (whole suite: a heavy slot +
    every test worker; named files: one worker each), once per call, given back when the call ends"""
    if tool != 'vitest': return
    with SHIM_LOCK:
        if rec['held'] is not None or rec['closed']: return
        rec['held'] = []
    line = 'vitest ' + ' '.join(argv); got = []
    try:
        if is_heavy(line):
            while not HEAVY_SEM.acquire(timeout=1.0): check_cancel()
            got.append(('h', 0))
        got.append(('t', TEST_W.acquire(test_weight(line))))
    finally:
        with SHIM_LOCK:
            if rec['closed']: _shim_release(got)
            else: rec['held'].extend(got)
def shim_serve(hd, body):
    rec = SHIMCALLS.get(hd.get('X-Keel-Call') or '')
    if rec is None: return 404, 'unknown call'
    tool = hd.get('X-Keel-Tool') or ''; n = int(hd.get('X-Keel-Argc') or 0)
    parts = body.split(b'\0'); argv = [x.decode('utf8', 'replace') for x in parts[:n]]
    cwd = hd.get('X-Keel-Cwd') or ''; merged = hd.get('X-Keel-Merged') == '1'
    sess = rec['sess']; t0 = now_ms()
    hit = dict(tool=tool, argv=argv[:16], merged=merged)
    def done(code, text, **kw):
        hit.update(kw); hit['ms'] = round(now_ms() - t0, 1)
        with SHIM_LOCK: rec['hits'].append(hit)
        return code, text
    def decline(why):
        count('router', 'shim-%s:real' % tool)
        try: shim_admit(rec, tool, argv)
        except Cancelled: pass
        return done(422, why, how='real', why=str(why)[:200])
    if len(parts) < n + 1: return decline('argv')
    if os.path.normpath(cwd) != WS: return decline('cwd ' + cwd)
    if hd.get('X-Keel-Env'): return decline('environment changes the tool output: ' + hd.get('X-Keel-Env'))
    with rec['lock']:
        sess.scan()
        g = config_guard(sess, None)
        dpaths = sorted(rel for rel, v in sess.manifest.items() if v != 'd' and not GUARD_EXEMPT_RE.search(rel) and not rel.startswith('.git/'))
    hit['delta_n'] = len(dpaths); hit['delta'] = dpaths[:8]
    if g: return decline('config guard: ' + g)
    ci = hd.get('X-Keel-Ci') or ''
    if ci not in ('', '=true', '=1'): return decline('CI value')
    if tool == 'tsc':
        if argv not in ([], ['--noEmit']): return decline('tsc argv')
        line = 'pnpm test:typecheck'
    elif tool == 'vitest':
        line = ('CI=true ' if ci else '') + 'npx vitest' + ''.join(' ' + shq(a) for a in argv) + (' 2>&1' if merged else '')
    else: return decline('tool')
    res, why = route(dict(session=sess.sid, cmd=line, cwd='.'), sess, 600)
    if res is None: return decline(why or 'no handler')
    out, err, x = res.get('stdout') or '', res.get('stderr') or '', int(res['exit'])
    if tool == 'tsc':   # the handler answers 'pnpm test:typecheck': drop pnpm's frame, the real pnpm around the drop-in prints it
        out = _unframe_pnpm(out, x); err = err[len('$ tsc\n'):] if err.startswith('$ tsc\n') else err
        if out.startswith('$ tsc\n'): out = out[len('$ tsc\n'):]
    p = os.path.join(rec['rdir'], 'shim-' + uuid.uuid4().hex[:10])
    for suf, txt in (('.out', out), ('.err', err)):
        with open(p + suf, 'wb') as f: f.write(txt.encode('utf8', 'replace'))
        os.chmod(p + suf, 0o644)
    d = res.get('detail') or {}
    count('router', 'shim-%s:ok' % tool)
    return done(200, '%d %s\n' % (x, p), how=res.get('how'), exit=x, handler=d.get('handler'), handler_ms=round(d.get('handler_ms') or 0, 1),
                info={k: v for k, v in d.items() if k not in ('handler', 'handler_ms') and isinstance(v, (int, float, str, bool))})
def shim_http(h):
    if (h.headers.get('X-Keel-Call') or '') not in SHIMCALLS:      # no body is read for an unknown token
        h.close_connection = True; h.send_response(404); h.send_header('Content-Length', '0'); h.end_headers(); return
    body = h.body()
    c = CUR.call = Call(); c.noshim = True
    threading.Thread(target=watch_client, args=(h.connection, c), daemon=True).start()
    try: code, text = shim_serve(h.headers, body)
    except Cancelled:
        h.close_connection = True; return
    except Exception as ex:
        import traceback; traceback.print_exc(); code, text = 500, repr(ex)
    finally: c.done = True; CUR.call = None
    b = text.encode()
    h.send_response(code); h.send_header('Content-Type', 'text/plain'); h.send_header('Content-Length', str(len(b))); h.end_headers(); h.wfile.write(b)
def shim_how(r, detail, how):
    hits = r.get('shim') or []
    if not hits: return how
    detail['shim'] = hits
    served = [x for x in hits if x.get('how') != 'real']
    return served[-1]['how'] if served else how

'''
sub("# ---------------- exec ----------------\n", BLOCK, 'before')

# run_cmd: binds + token; the shell line itself is no whole-suite run (the tool behind the drop-in is warm, or admitted in shim_admit)
sub("    hide = hide_script([cmd] + list((extra_env or {}).values()), rdir, keep_root=any(a_ == SHIM for a_, _ in binds))\n",
    "    shimrec = shim_open(sess, rdir, binds, background)\n", 'before')
sub("    heavy = is_heavy(cmd)\n    light = not heavy and is_light(cmd)\n",
    "    heavy = is_heavy(cmd) and shimrec is None\n    light = not heavy and is_light(cmd)\n")
sub("    tw = test_weight(cmd)\n    got = []\n", "    tw = test_weight(cmd) if shimrec is None else 0\n    got = []\n")
sub("        check_cancel()\n    except BaseException:\n        if 'r' in got: RUN_SEM.release()\n",
    "        check_cancel()\n    except BaseException:\n        shim_close(shimrec)\n        if 'r' in got: RUN_SEM.release()\n")
sub("    try:\n        return _run(argv, rdir, tr, mode, timeout_s, t0, holder)\n    finally:\n",
    "    try:\n        r_ = _run(argv, rdir, tr, mode, timeout_s, t0, holder)\n        if shimrec is not None: r_['shim'] = list(shimrec['hits'])\n        return r_\n    finally:\n        shim_close(shimrec)\n")

# route: the hedge of a shim call never starts a nested local run (the drop-in runs the real tool itself, inside the call)
sub("            try: q.put(('cold', run_cmd(sess, req['cmd'], req.get('cwd', '.') or '.', 'plain', timeout_s, holder=holder)))\n",
    "            if getattr(call_, 'noshim', False):\n                q.put(('cold_err', RuntimeError('shim call: the real tool runs inside the call'))); return\n", 'before')

# route: .git/* is not tool input (git status / git diff rewrite .git/index once an edited file is back at its committed content;
# measured 14:35: testd then ran its FULL selection and the tsc handlers went cold, 'gated: outside-include:.git/index')
sub("        if v == 'd' or GUARD_EXEMPT_RE.search(rel): continue\n",
    "        if v == 'd' or GUARD_EXEMPT_RE.search(rel) or (SHIMS_ON and (rel == '.git' or rel.startswith('.git/'))): continue\n")

# _do_exec_locked: with shims the line-level patterns are off, so a call is never answered twice
sub("        if mode == 'auto':\n            res, why = route(rreq, sess, timeout_s)\n",
    "        if mode == 'auto' and not SHIMS_ON:\n            res, why = route(rreq, sess, timeout_s)\n")
sub("        if mode == 'auto' and not os.environ.get('KEEL_NO_PIPE'):\n",
    "        if mode == 'auto' and not SHIMS_ON and not os.environ.get('KEEL_NO_PIPE'):\n")
sub("        if mode == 'auto':\n            res, why = lint_try(sess, req, timeout_s, t0)\n",
    "        if mode == 'auto' and not SHIMS_ON:\n            res, why = lint_try(sess, req, timeout_s, t0)\n")
sub("        if mode == 'auto' and is_heavy(cmd) and not detail.get('clock') and not os.environ.get('KEEL_NO_STATEMEMO'):\n",
    "        if mode == 'auto' and not SHIMS_ON and is_heavy(cmd) and not detail.get('clock') and not os.environ.get('KEEL_NO_STATEMEMO'):\n")

# _exec_run: mode=cold = the real tools; a line a shim answered is not shadow-traced or stored; how = the handler's how
sub("        run_mode = {'auto': os.environ.get('KEEL_TRACER', 'async'), 'cold': 'plain'}.get(mode, mode)\n",
    "        QW.noshim = mode == 'cold'\n", 'after')
sub("            r = run_cmd(sess, cmd, cwd, 'plain', timeout_s)\n            threading.Thread(target=shadow_trace, args=(sid, cmd, cwd, r, timeout_s), daemon=True).start()\n            detail['trace'] = 'async'\n",
    "            r = run_cmd(sess, cmd, cwd, 'plain', timeout_s)\n            if r.get('shim'):\n                shutil.rmtree(os.path.join(ROOT, 'sessions', sid), ignore_errors=True); detail['trace'] = 'skipped: a tool shim was called'\n"
    "            else:\n                threading.Thread(target=shadow_trace, args=(sid, cmd, cwd, r, timeout_s), daemon=True).start()\n                detail['trace'] = 'async'\n")
sub("        if r['trace']:\n            e, reasons = build_entry(sess, pre, cmd, cwd, r)\n",
    "        if r['trace'] and not r.get('shim'):\n            e, reasons = build_entry(sess, pre, cmd, cwd, r)\n")
sub("        how = 'cold' if run_mode == 'plain' else 'traced'\n", "        how = shim_how(r, detail, how)\n", 'after')

# HTTP: /shim is authenticated by the per-call token (the bearer never enters the agent's namespace)
sub("    def do_POST(self):\n        if not self.auth(): return\n",
    "    def do_POST(self):\n        if self.path.startswith('/shim'): return shim_http(self)\n        if not self.auth(): return\n")
sub("    os.makedirs(STAGE, exist_ok=True)\n",
    "    if SHIMS_ON:\n        open(SHIM_CALLFILE, 'a').close(); os.chmod(SHIM_CALLFILE, 0o644)\n", 'after')
open(sys.argv[2], 'w').write(src)
print('patched: %s -> %s' % (sys.argv[1], sys.argv[2]))
