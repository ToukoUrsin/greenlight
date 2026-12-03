#!/usr/bin/env python3
"""keel-spec: branch prediction for tool calls. A transparent HTTP proxy in front of a keeld URL.

  SPEC_UPSTREAM=http://127.0.0.1:8780 SPEC_PORT=8781 KEEL_TOKEN_FILE=... python3 keelspec.py

- Everything is forwarded unchanged (Exec API, blobs, stats, handlers, ...). Paths under /nospec/ are forwarded with NO
  speculation at all (the control arm of the A/B run goes through the same proxy).
- POST /write {"session","delta","event"?}: the workspace of a session changed (or the session started). No keeld call.
- After every write and every tool call the predictor (specmodel.py, model.json learned from recorded sessions) names the tool
  invocations the agent is likely to ask for next in this state. Those with p >= SPEC_THETA are run NOW as ordinary /exec calls in
  shadow sessions "<session>-spec<lane>" with the same delta (keeld_patch.py: low priority, own slots, cancellable).
- A real /exec is parsed into tool invocations ("segments": npx vitest run ..., pnpm test:typecheck, ...). A segment that has a
  speculative result for exactly this state (delta hash) is replaced, inside the agent's own command text, by a stub that prints
  the same bytes and exits with the same code; the rest of the command (| tail -40, > /tmp/x.log, echo $?) runs for real in the
  real session. A speculation still running is joined (wait for it) instead of starting the tool again.
- State change (delta hash differs): every speculation of the old state is cancelled (POST /cancel on the shadow session).
- Soundness guard: a real command that may have written to the workspace (heredoc, rm, sed -i, node -e, ...) taints the
  session; nothing is served or speculated until a fingerprint of the real workspace (git status + diff + untracked hashes)
  equals the fingerprint of base+delta in a fresh shadow session.
GET /spec/stats, GET /spec/log (one JSON line per speculation and per served call)."""
import base64, gzip, hashlib, http.client, http.server, json, os, socketserver, sys, threading, time, urllib.parse

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import specmodel as M

UP = urllib.parse.urlparse(os.environ.get('SPEC_UPSTREAM', 'http://127.0.0.1:8780'))
PORT = int(os.environ.get('SPEC_PORT', '8781'))
TOKEN = open(os.environ.get('KEEL_TOKEN_FILE', os.path.join(os.path.dirname(HERE), '.keel-token'))).read().strip()
THETA = float(os.environ.get('SPEC_THETA', '0.4'))
LANES = int(os.environ.get('SPEC_LANES', '2'))
MAX_RUN = int(os.environ.get('SPEC_MAX_RUN', '2'))          # speculative runs at once on the keeld behind us
MAX_HEAVY = int(os.environ.get('SPEC_MAX_HEAVY', '1'))      # of which whole-suite test runs
EV_R = float(os.environ['SPEC_EV_R']) if os.environ.get('SPEC_EV_R') else None     # CPU-s one wait-second is worth; replaces SPEC_THETA
PROMOTE = os.environ.get('SPEC_PROMOTE', '1') != '0'
CANCEL_ON_MISS = os.environ.get('SPEC_CANCEL_ON_MISS', '1') != '0'
MODEL = json.load(open(os.environ.get('SPEC_MODEL', os.path.join(HERE, 'model.json'))))
LOG = open(os.environ.get('SPEC_LOG', os.path.join(HERE, 'spec-log.jsonl')), 'a')
LOG_LOCK = threading.Lock()
# -- v5: cost overrides, load gate
def _kv(name):
    return {k: float(v) for k, v in (x.split('=') for x in os.environ.get(name, '').split(',') if '=' in x)}
MODEL.setdefault('dur_cls', {}).update(_kv('SPEC_DUR_MS'))     # tool durations on THIS computer (warm handlers), e.g. test-whole=6000,typecheck=300
GATE = os.environ.get('SPEC_GATE', '1') != '0'                 # speculate only when idle cores cover the tool's need
NEED = {'test-whole': 6.7, 'test-files': 3.0, 'typecheck': 1.0, 'lint': 1.0, 'format': 0.5}
NEED.update(_kv('SPEC_NEED'))
TEST_EXCL = os.environ.get('SPEC_TEST_EXCL', '1') != '0'       # no speculative test run of any kind beside a real, unserved test call
LATE_S = float(os.environ.get('SPEC_LATE_S', '1.0'))
# Fail closed on coloured results (default on). The agent's tools never write to a terminal, so a result with ANSI escapes is not what the
# tool prints into the agent's pipe: warm's testd (12:32 pack) renders colours, a cold run in a pipe does not, and
# 'vitest run 2>&1 | grep -E "Tests  "' then loses its Tests line (2 wrong outputs in the wave-3 A/B, which ran with SPEC_NO_ANSI=0).
NO_ANSI = os.environ.get('SPEC_NO_ANSI', '1') != '0'
NCPU = os.cpu_count() or 1
IDLE = [float(NCPU)]
RESERVED, RES_LOCK = [], threading.Lock()                      # (time, cores) of speculations started in the last second (not in IDLE yet)
OBS = {}                                                       # class -> run_ms of finished speculations here (replaces the trace prior after 3)


def _sampler():
    def rd():
        v = [int(x) for x in open('/proc/stat').readline().split()[1:]]
        return sum(v), v[3] + v[4]
    t0, i0 = rd()
    while True:
        time.sleep(0.5)
        try:
            t1, i1 = rd()
            if t1 > t0: IDLE[0] = NCPU * (i1 - i0) / (t1 - t0)
            t0, i0 = t1, i1
        except Exception: pass


def gate_take(need):
    """True (and the cores are reserved for 1 s) when the machine has that many idle cores right now"""
    now = time.time()
    with RES_LOCK:
        RESERVED[:] = [(t, c) for t, c in RESERVED if now - t < 1.0]
        if IDLE[0] - sum(c for _, c in RESERVED) < need: return False
        RESERVED.append((now, need)); return True
RUN_SEM, HEAVY_SEM = threading.BoundedSemaphore(MAX_RUN), threading.BoundedSemaphore(MAX_HEAVY)
FP_CMD = ('{ git status --porcelain=v1 -uall; git diff HEAD; git ls-files -o --exclude-standard -z | xargs -0 -r sha256sum; } 2>&1 | sha256sum')
STATS = dict(execs=0, execs_with_segments=0, segments=0, segments_servable=0, served=0, served_done=0, served_join=0, join_wait_ms=0.0,
             issued=0, spec_done=0, spec_cancelled=0, spec_error=0, spec_unused_done=0, spec_cpu_s=0.0, spec_cpu_s_used=0.0, spec_cpu_s_unused=0.0,
             queued_dropped=0, cancelled_on_miss=0, gate_skips=0, ansi_refused=0, state_changes=0, writes=0, taints=0, fp_checks=0, fp_equal=0, tainted_skips=0, too_big=0, saved_ms_est=0.0)
ST_LOCK = threading.Lock()
REAL_WHOLE = [0]      # real whole-suite test calls in flight (not served from speculation)


def bump(**kw):
    with ST_LOCK:
        for k, v in kw.items(): STATS[k] = STATS.get(k, 0) + v


def log(row):
    row['t'] = round(time.time(), 3)
    with LOG_LOCK:
        LOG.write(json.dumps(row) + '\n'); LOG.flush()


def upstream(method, path, body=None, headers=None, timeout=1900):
    c = http.client.HTTPConnection(UP.hostname, UP.port or 80, timeout=timeout)
    h = {'Authorization': 'Bearer ' + TOKEN}
    if headers: h.update(headers)
    if body is not None and 'Content-Type' not in h: h['Content-Type'] = 'application/json'
    c.request(method, path, body=body, headers=h)
    r = c.getresponse()
    data = r.read(); c.close()
    return r.status, r.getheader('Content-Type') or 'application/json', data


def up_exec(session, cmd, delta, cwd='.', timeout_s=900):
    st, _, data = upstream('POST', '/exec', json.dumps(dict(session=session, cmd=cmd, cwd=cwd, delta=delta, timeout_s=timeout_s)).encode())
    if st != 200: raise RuntimeError('upstream %d: %s' % (st, data[:200]))
    return json.loads(data)


class Spec:
    def __init__(self, key, state, p, trigger):
        self.key, self.state, self.p, self.trigger = key, state, p, trigger
        self.status = 'queued'      # queued | running | done | cancelled | error
        self.ev = threading.Event()
        self.res = None
        self.t_issue = time.time(); self.t_start = self.t_done = None
        self.used = 0; self.lane = None; self.cancel = False; self.joined = False


class Sess:
    def __init__(self, sid):
        self.sid = sid
        self.lock = threading.RLock()
        self.delta, self.state = None, None
        self.hist = M.Hist()
        self.specs = {}
        self.tainted = False
        self.taint_seq = 0
        self.lanes = [threading.Lock() for _ in range(LANES)]
        self.seen_exec = False

    # -- speculation
    def cancel_all(self, why):
        for sp in self.specs.values():
            if sp.status in ('queued', 'running'):
                was = sp.status
                sp.cancel = True; sp.status = 'cancelled'
                bump(spec_cancelled=1)
                if was == 'running' and sp.lane is not None:
                    threading.Thread(target=self._cancel_up, args=(sp.lane,), daemon=True).start()
                log(dict(kind='cancel', session=self.sid, key=sp.key, was=was, why=why, ran_ms=round((time.time() - sp.t_start) * 1000) if sp.t_start else 0))
            elif sp.status == 'done' and not sp.used:
                bump(spec_unused_done=1, spec_cpu_s_unused=(sp.res.get('detail') or {}).get('cpu_s', 0) or 0)
                log(dict(kind='unused', session=self.sid, key=sp.key, p=sp.p, cpu_s=(sp.res.get('detail') or {}).get('cpu_s'), ms=sp.res.get('ms')))
        self.specs = {}

    def cancel_one(self, sp, why):
        was = sp.status
        sp.cancel = True; sp.status = 'cancelled'; self.specs.pop(sp.key, None)
        bump(spec_cancelled=1, cancelled_on_miss=1)
        if was == 'running' and sp.lane is not None:
            threading.Thread(target=self._cancel_up, args=(sp.lane,), daemon=True).start()
        log(dict(kind='cancel', session=self.sid, key=sp.key, was=was, why=why, ran_ms=round((time.time() - sp.t_start) * 1000) if sp.t_start else 0))

    def _cancel_up(self, lane):
        try: upstream('POST', '/cancel', json.dumps(dict(session='%s-spec%d' % (self.sid, lane))).encode(), timeout=20)
        except Exception: pass

    def _promote_up(self, lane):
        try: upstream('POST', '/promote', json.dumps(dict(session='%s-spec%d' % (self.sid, lane))).encode(), timeout=20)
        except Exception: pass

    def set_state(self, delta, why):
        st = M.state_hash(delta)
        if st == self.state: return False
        first = self.state is None
        self.cancel_all(why)
        self.delta, self.state = dict(delta), st
        if not first:
            self.hist.on_state_change(); bump(state_changes=1)
        return True

    def speculate(self, trigger):
        with self.lock:
            if self.tainted or self.state is None: return
            preds = M.predict(MODEL, self.hist, trigger, issued=set(self.specs))
            for p, key in preds:
                if EV_R is not None:       # cost-aware: speculate only where the expected wait saved is worth the expected wasted CPU
                    if p < M.ev_threshold(MODEL, self.hist.ctx(trigger), key, EV_R): continue
                elif p < THETA: break
                sp = Spec(key, self.state, p, trigger)
                self.specs[key] = sp
                bump(issued=1)
                threading.Thread(target=self._run_spec, args=(sp, dict(self.delta)), daemon=True).start()

    def _run_spec(self, sp, delta):
        heavy = is_excl(sp.key)
        text, variant = sp.key.rsplit('|', 1)
        cmd, unfr = M.spec_cmd(sp.key), None
        if text == 'npx tsc':
            # keeld serves 'pnpm test:typecheck' from its warm paths and returns pnpm's frame; ask in that form and take the frame off
            # here (keeld's own unframing of 'npx tsc 2>&1' leaves '$ tsc' in stdout: seen in the first A/B round)
            cmd, unfr = 'pnpm test:typecheck' + (' 2>&1' if variant == 'm' else ''), '$ tsc\n'
        lane = None
        try:
            # lane first (a shadow session runs one command at a time), then the global slots
            while lane is None and not sp.cancel:
                for i, l in enumerate(self.lanes):
                    if l.acquire(blocking=False): lane = i; break
                else: time.sleep(0.05)
            while heavy and REAL_WHOLE[0] > 0 and not sp.cancel: time.sleep(0.2)     # never start a suite beside a real one
            if sp.cancel: return
            if GATE and not gate_take(NEED.get(M.cls(sp.key), 1.0)):
                # load gate: the cores this tool needs are not idle now. Drop it (not queue): the prediction may be asked again later.
                with self.lock:
                    sp.cancel = True; sp.status = 'cancelled'
                    if self.specs.get(sp.key) is sp: self.specs.pop(sp.key, None)
                bump(gate_skips=1)
                log(dict(kind='gate', session=self.sid, key=sp.key, p=round(sp.p, 3), idle=round(IDLE[0], 2), need=NEED.get(M.cls(sp.key), 1.0)))
                return
            if heavy: HEAVY_SEM.acquire()
            RUN_SEM.acquire()
            try:
                with self.lock:
                    if sp.cancel: return
                    sp.status = 'running'; sp.lane = lane; sp.t_start = time.time()
                res = up_exec('%s-spec%d' % (self.sid, lane), cmd, delta)
                if unfr and res.get('exit', 255) < 128:
                    out, err, code = res.get('stdout') or '', res.get('stderr') or '', res.get('exit') or 0
                    tail = '[ELIFECYCLE] Command failed with exit code %d.\n' % code
                    if code and out.endswith(tail): out = out[:-len(tail)]
                    elif code: res['exit'] = 255      # frame not as expected: do not serve
                    if variant == 'm' and out.startswith(unfr): out = out[len(unfr):]
                    elif variant == 'u' and err.startswith(unfr): err = err[len(unfr):]
                    else: res['exit'] = 255
                    res['stdout'], res['stderr'] = out, err
                with self.lock:
                    sp.t_done = time.time()
                    d = res.get('detail') or {}
                    if sp.cancel or res.get('exit', 255) >= 128:
                        if not sp.cancel: sp.status = 'error'; bump(spec_error=1)
                    else:
                        sp.res = res; sp.status = 'done'
                        bump(spec_done=1, spec_cpu_s=d.get('cpu_s', 0) or 0)
                        o = OBS.setdefault(M.cls(sp.key), []); o.append((sp.t_done - sp.t_start) * 1000); del o[:-20]
                        if len(o) >= 3: MODEL['dur_cls'][M.cls(sp.key)] = sorted(o)[len(o) // 2]
                log(dict(kind='spec', session=self.sid, key=sp.key, p=round(sp.p, 3), trigger=sp.trigger, status=sp.status, cancelled=sp.cancel,
                         queue_ms=round((sp.t_start - sp.t_issue) * 1000), run_ms=round((sp.t_done - sp.t_start) * 1000), how=res.get('how'), exit=res.get('exit'),
                         cpu_s=d.get('cpu_s'), out_bytes=len(res.get('stdout') or '')))
            finally:
                RUN_SEM.release()
                if heavy: HEAVY_SEM.release()
        except Exception as ex:
            with self.lock:
                if not sp.cancel: sp.status = 'error'; bump(spec_error=1)
            log(dict(kind='spec', session=self.sid, key=sp.key, status='error' if not sp.cancel else 'cancelled', error=str(ex)[:200],
                     run_ms=round((time.time() - sp.t_start) * 1000) if sp.t_start else 0))
        finally:
            if lane is not None: self.lanes[lane].release()
            sp.ev.set()

    # -- taint / fingerprint
    def taint_and_check(self, then_trigger=None):
        with self.lock:
            self.tainted = True; self.taint_seq += 1; seq = self.taint_seq
            delta, state = dict(self.delta or {}), self.state
        bump(taints=1)
        def run():
            try:
                a = up_exec(self.sid, FP_CMD, delta, timeout_s=120)
                b = up_exec(self.sid + '-fp', FP_CMD, delta, timeout_s=120)
                eq = a.get('exit') == 0 and a.get('stdout') == b.get('stdout')
            except Exception as ex:
                eq = False
            bump(fp_checks=1, fp_equal=int(eq))
            with self.lock:
                if seq != self.taint_seq or state != self.state: return      # something newer happened: its own check decides
                log(dict(kind='fp', session=self.sid, equal=eq))
                if eq: self.tainted = False
                else: self.cancel_all('workspace differs from delta')
            if eq and then_trigger: self.speculate(then_trigger)
        threading.Thread(target=run, daemon=True).start()


SESS, SESS_LOCK = {}, threading.Lock()
def sess(sid):
    with SESS_LOCK:
        s = SESS.get(sid)
        if s is None: s = SESS[sid] = Sess(sid)
        return s


def is_whole(key):
    """a whole-suite test run (uses every core): one at a time machine-wide, and the only kind cancelled when the agent runs another form"""
    return M.tool_of_seg(key) == 'test' and not __import__('re').search(r'\.(test|spec)\.|/|packages|excalidraw-app', key.rsplit('|', 1)[0])


def is_excl(key):
    """speculations that must not run beside a real test call: every test run (v5, SPEC_TEST_EXCL=1) or whole suites only (v4)"""
    return M.tool_of_seg(key) == 'test' if TEST_EXCL else is_whole(key)


def stub(res, merged, frame=None):
    out, err, code = (res.get('stdout') or '').encode(), (res.get('stderr') or '').encode(), int(res.get('exit') or 0)
    if frame:      # the agent typed the pnpm script: put pnpm's frame around the tool's bytes (specmodel.unframe)
        tail = ('[ELIFECYCLE] Command failed with exit code %d.\n' % code).encode() if code else b''
        if merged: out = frame.encode() + out + tail
        else: err = frame.encode() + err; out = out + tail
    z = lambda b: base64.b64encode(gzip.compress(b, 6)).decode()
    if not err:
        return "sh -c 'printf %%s \"$0\" | base64 -d | gunzip; exit %d' %s" % (code, z(out))
    return "sh -c 'printf %%s \"$1\" | base64 -d | gunzip >&2; printf %%s \"$0\" | base64 -d | gunzip; exit %d' %s %s" % (code, z(out), z(err))


def on_write(req):
    S = sess(req['session'])
    delta = req.get('delta') or {}
    bump(writes=1)
    with S.lock:
        first = S.state is None
        changed = S.set_state(delta, 'write')
        tainted = S.tainted
    trig = 'start' if (first and req.get('event', 'start') == 'start') else 'write'
    if changed:
        if tainted: S.taint_and_check(trig)
        else: S.speculate(trig)
    return dict(ok=True, state=S.state, changed=changed, trigger=trig)


def on_exec(req):
    t0 = time.time()
    S = sess(req['session'])
    cmd, cwd, delta = req['cmd'], req.get('cwd') or '.', req.get('delta') or {}
    with S.lock:
        first = S.state is None
        S.set_state(delta, 'exec-delta')
        segs, heavy = M.segments(cmd, cwd)
        tainted = S.tainted
        picks = []
        if segs and not tainted:
            for s in segs:
                if not s['servable']: continue
                sp = S.specs.get(s['key'])
                if sp is None and s['merged']:      # an unmerged result with empty stderr is the merged result
                    alt = S.specs.get(s['key'][:-2] + '|u')
                    if alt is not None and alt.status == 'done' and not alt.res.get('stderr'): sp = alt
                if sp is None: continue
                if sp.status == 'queued':
                    sp.cancel = True; sp.status = 'cancelled'; S.specs.pop(sp.key, None); bump(queued_dropped=1)
                    log(dict(kind='cancel', session=S.sid, key=sp.key, was='queued', why='real call arrived first'))
                    continue
                if sp.status in ('running', 'done'): picks.append((s, sp, sp.status)); sp.joined = True
                if sp.status == 'running' and sp.lane is not None and PROMOTE:    # the agent now waits for it: normal priority
                    threading.Thread(target=S._promote_up, args=(sp.lane,), daemon=True).start()
        elif segs and tainted: bump(tainted_skips=1)
        picked = {sp.key for _, sp, _ in picks}
        whole_miss = CANCEL_ON_MISS and heavy and (any(is_excl(s['key']) and s['key'] not in picked for s in segs) or (not segs and M.tool_of_seg(cmd) == 'test'))
    call_done = threading.Event()
    if whole_miss:
        # the agent runs the whole suite in a form we did not speculate. If that call is still going after 3 s (not a typo that
        # failed at once), a speculated whole-suite run beside it has lost: kill it, the CPU goes to the real call.
        # Machine-wide (v4): two whole suites side by side on one machine make wall-clock test timeouts fire (round r1 served a
        # speculated suite with 8 load-induced failures). So a real whole-suite run evicts every speculated one that nobody waits for,
        # and no new whole-suite speculation starts while a real one is in flight.
        def late_cancel():
            if call_done.wait(LATE_S): return
            for S2 in list(SESS.values()):
                with S2.lock:
                    for sp in list(S2.specs.values()):
                        if (S2 is not S or sp.key not in picked) and sp.status in ('queued', 'running') and is_excl(sp.key) and not sp.joined:
                            S2.cancel_one(sp, 'a real test call is running')
        threading.Thread(target=late_cancel, daemon=True).start()
        with ST_LOCK: REAL_WHOLE[0] += 1
    bump(execs=1, execs_with_segments=int(bool(segs)), segments=len(segs), segments_servable=sum(1 for s in segs if s['servable']))
    served, join_ms = [], 0.0
    for s, sp, was in picks:
        tj = time.time()
        sp.ev.wait(float(req.get('timeout_s', 600)) + 60)
        w = (time.time() - tj) * 1000
        if sp.status != 'done' or sp.res is None: continue
        if NO_ANSI and ('\x1b[' in (sp.res.get('stdout') or '') or '\x1b[' in (sp.res.get('stderr') or '')):
            bump(ansi_refused=1); continue
        if s['key'].endswith('|u') and sp.res.get('stderr') and ('2>&1' in cmd[s['end']:] or '&>' in cmd[s['end']:] or '|&' in cmd[s['end']:]): continue
        join_ms += w
        served.append((s, sp, was, w))
    newcmd = cmd
    if served:
        for s, sp, was, w in sorted(served, key=lambda x: -x[0]['start']):
            newcmd = newcmd[:s['start']] + stub(sp.res, s['merged'], s.get('frame')) + newcmd[s['end']:]
        if len(newcmd) > 120000:
            bump(too_big=1); served, newcmd = [], cmd
    body = dict(req, cmd=newcmd)
    try: st, ctype, data = upstream('POST', '/exec', json.dumps(body).encode())
    finally:
        call_done.set()
        if whole_miss:
            with ST_LOCK: REAL_WHOLE[0] -= 1
    if st == 200 and served:
        res = json.loads(data)
        d = res.setdefault('detail', {})
        saved = 0.0
        for s, sp, was, w in served:
            sp.used += 1
            run_ms = (sp.res.get('detail') or {}).get('run_ms') or sp.res.get('ms') or 0
            saved += max(0.0, run_ms - w)
            if sp.used == 1: bump(spec_cpu_s_used=(sp.res.get('detail') or {}).get('cpu_s', 0) or 0)
        d['spec'] = dict(served=[dict(key=s['key'], was=was, join_wait_ms=round(w, 1), p=round(sp.p, 3), trigger=sp.trigger,
                                      lead_ms=round((t0 - sp.t_issue) * 1000), spec_run_ms=round((sp.t_done - sp.t_start) * 1000) if sp.t_done else None,
                                      spec_how=sp.res.get('how')) for s, sp, was, w in served],
                         join_wait_ms=round(join_ms, 1), outer_ms=res.get('ms'), outer_how=res.get('how'), saved_ms_est=round(saved, 1))
        res['ms'] = round((time.time() - t0) * 1000, 2)       # tool-wait as the agent sees it: join wait + the outer command
        res['how'] = 'spec-join' if any(was == 'running' for _, _, was, _ in served) else 'spec'
        bump(served=len(served), served_done=sum(1 for x in served if x[2] == 'done'), served_join=sum(1 for x in served if x[2] == 'running'),
             join_wait_ms=join_ms, saved_ms_est=saved)
        log(dict(kind='served', session=S.sid, cmd=cmd[:200], ms=res['ms'], **d['spec']))
        data = json.dumps(res).encode()
    # after the call: history, taint check, next predictions
    if st == 200:
        with S.lock:
            S.hist.on_exec(segs)
        rest = M.SEG_RE.sub(lambda mm: mm.group(0)[:mm.start('seg') - mm.start(0)] + 'true', cmd)
        trig = M.trigger_of('exec', segs) if segs else ('start' if first else None)
        if M.may_write(rest) or any(not s['servable'] and s['why'] in ('arg', 'write-before') for s in segs): S.taint_and_check(trig)
        elif trig: S.speculate(trig)
    return st, ctype, data


class H(http.server.BaseHTTPRequestHandler):
    protocol_version = 'HTTP/1.1'
    disable_nagle_algorithm = True
    def log_message(self, *a): pass
    def reply(self, code, data, ctype='application/json'):
        if not isinstance(data, (bytes, bytearray)): data = json.dumps(data).encode()
        self.send_response(code); self.send_header('Content-Type', ctype); self.send_header('Content-Length', str(len(data)))
        self.send_header('Access-Control-Allow-Origin', '*'); self.end_headers(); self.wfile.write(data)
    def auth(self):
        if self.headers.get('Authorization', '') == 'Bearer ' + TOKEN or ('token=' + TOKEN) in self.path: return True
        self.reply(401, {'error': 'unauthorized'}); return False
    def body(self):
        n = int(self.headers.get('Content-Length', 0) or 0)
        return self.rfile.read(n) if n else b''
    def fwd(self, method, path, body=None):
        h = {k: v for k, v in self.headers.items() if k.lower() in ('content-type',)}
        try: st, ctype, data = upstream(method, path, body, h)
        except Exception as ex: return self.reply(502, {'error': 'upstream: ' + repr(ex)})
        self.reply(st, data, ctype)
    def do_OPTIONS(self):
        self.send_response(204); self.send_header('Access-Control-Allow-Origin', '*')
        self.send_header('Access-Control-Allow-Headers', 'Authorization, Content-Type'); self.send_header('Content-Length', '0'); self.end_headers()
    def do_GET(self):
        if self.path.startswith('/health'): return self.reply(200, {'ok': True, 'spec': True, 'theta': THETA, 'ev_r': EV_R, 'gate': GATE, 'v': 5})
        if not self.auth(): return
        if self.path.startswith('/spec/stats'):
            with ST_LOCK: s = dict(STATS)
            s.update(theta=THETA, lanes=LANES, max_run=MAX_RUN, sessions=len(SESS), tainted_now=sum(1 for x in SESS.values() if x.tainted),
                     ev_r=EV_R, gate=GATE, no_ansi=NO_ANSI, idle_cores=round(IDLE[0], 2), need=NEED, dur_cls=MODEL.get('dur_cls'), real_tests_now=REAL_WHOLE[0],
                     running_now=sum(1 for x in list(SESS.values()) for sp in list(x.specs.values()) if sp.status in ('queued', 'running')))
            return self.reply(200, s)
        if self.path.startswith('/spec/log'):
            return self.reply(200, open(LOG.name, 'rb').read(), 'application/x-ndjson')
        p = self.path[len('/nospec'):] if self.path.startswith('/nospec/') else self.path
        self.fwd('GET', p)
    def do_PUT(self):
        if not self.auth(): return
        p = self.path[len('/nospec'):] if self.path.startswith('/nospec/') else self.path
        self.fwd('PUT', p, self.body())
    def do_POST(self):
        if not self.auth(): return
        raw = self.body()
        nospec = self.path.startswith('/nospec/')
        p = self.path[len('/nospec'):] if nospec else self.path
        try:
            if p.startswith('/write'):
                return self.reply(200, {'ok': True, 'spec': False} if nospec else on_write(json.loads(raw)))
            if p.startswith('/exec') and not nospec:
                st, ctype, data = on_exec(json.loads(raw))
                return self.reply(st, data, ctype)
        except Exception as ex:
            import traceback; traceback.print_exc()
            return self.reply(500, {'error': 'keel-spec: ' + repr(ex)})
        self.fwd('POST', p, raw)


class Srv(socketserver.ThreadingMixIn, http.server.HTTPServer):
    daemon_threads = True
    request_queue_size = 1024
    address_family = __import__('socket').AF_INET6
    allow_reuse_address = True


if __name__ == '__main__':
    print('keel-spec on :%d -> %s theta=%.2f lanes=%d model: %d traces' % (PORT, UP.geturl(), THETA, LANES, MODEL.get('n_traces', 0)), flush=True)
    threading.Thread(target=_sampler, daemon=True).start()
    Srv(('::', PORT), H).serve_forever()
