#!/usr/bin/env python3
"""keel rewrite handler: serves the README "Tool handler API" for tool "lint" with shadow mode.

  POST /run {"tool":"lint","argv":[],"delta":{"path":"sha"|null},"blob_url":"http://…/blob/"}
       -> {"exit","stdout","stderr","ms","how":"native"|"cold","detail":{…}}
  GET  /stats     shadow counters (agree / disagree / streak / promoted), fast-path counters
  POST /mode {"mode":"shadow"|"promoted"|"real"}   manual override (also resets the streak)
  PUT/GET /blob/<sha>   small content store so the handler can be driven without keeld
  All routes need  Authorization: Bearer <token>  (env KEEL_TOKEN or ~/rw/.keel-token).
  delta = the session's WHOLE state against the base commit (every changed path), not only this call's change.

Shadow mode: every call runs the real command (pnpm test:code) AND keel-lint in the same workspace, serves the
real answer, records agree/disagree (stdout, stderr and exit code, byte for byte). After PROMOTE_AFTER
consecutive agreements the rewrite is promoted and served (how = "native"); every AUDIT_EVERY-th promoted call
is still double-run (after the native answer has been sent: the audit does not delay the caller), and a single
disagreement demotes it back to shadow. New file content is linted by a warm ESLint per slot (eslintd.cjs).

Workspaces: K hard-link copies of the base checkout; a call takes one, applies its delta, runs inside a private
mount namespace where the copy is bind-mounted at /home/user/excalidraw (pnpm's .bin shims hard-code that path),
then puts the base files back.
"""
import hashlib, http.server, json, os, queue, shutil, socket, subprocess, sys, threading, time, urllib.request

REPO = os.environ.get("KEEL_REPO", "/home/user/excalidraw")   # where the workspace must appear (pnpm shims hard-code it)
BASE = os.environ.get("KEEL_BASE", REPO)                      # pristine base checkout the slots are hard-linked from
HOME = os.environ.get("KEEL_RW_HOME", "/home/user/rw")
BIN = os.environ.get("KEEL_LINT", HOME + "/target/release/keel-lint")
MANIFEST = os.environ.get("KEEL_MANIFEST", HOME + "/manifest.json")
CERTS = os.environ.get("KEEL_CERTS", HOME + "/serve-certs")
PORT = int(os.environ.get("PORT", "8790"))
K = int(os.environ.get("KEEL_SLOTS", "3"))
PROMOTE_AFTER = int(os.environ.get("PROMOTE_AFTER", "20"))
AUDIT_EVERY = int(os.environ.get("AUDIT_EVERY", "25"))
ASYNC_AUDIT = os.environ.get("ASYNC_AUDIT", "1") != "0"      # promoted-mode audits run after the answer is sent
ESLINTD_JS = os.environ.get("KEEL_ESLINTD_JS", HOME + "/eslintd.cjs")   # warm ESLint per slot ("" = off)
TOKEN = os.environ.get("KEEL_TOKEN") or open(HOME + "/.keel-token").read().strip()
STATE_FILE = HOME + "/serve-state.json"
BLOBS = HOME + "/blobs"
LINT_ARGV = ["--max-warnings=0", "--ext", ".js,.ts,.tsx", "."]
PNPM_ECHO = "$ eslint --max-warnings=0 --ext .js,.ts,.tsx .\n"
PATH = os.environ["PATH"]

lock = threading.Lock()
state = {"mode": "shadow", "streak": 0, "agree": 0, "disagree": 0, "promotions": 0, "demotions": 0, "calls": 0,
         "served_native": 0, "served_real": 0, "audits": 0, "native_ms_sum": 0, "real_ms_sum": 0,
         "files_fast": 0, "files_fallback": 0, "full_fallbacks": 0, "by_lint_mode": {}, "recent": []}
if os.path.exists(STATE_FILE):
    try: state.update(json.load(open(STATE_FILE)))
    except Exception: pass
elif os.environ.get("KEEL_INITIAL_MODE") in ("shadow", "promoted", "real"):
    # a machine that starts from evidence gathered elsewhere (oracle + another machine's shadow run) may start promoted
    state["mode"] = os.environ["KEEL_INITIAL_MODE"]; state["initial_mode"] = state["mode"]
slots = queue.Queue()

def save_state():
    tmp = STATE_FILE + ".tmp"
    json.dump(state, open(tmp, "w")); os.replace(tmp, STATE_FILE)

def ns_run(slot, argv, env_extra=None, timeout=900):
    """Run argv with cwd REPO inside a mount namespace where the slot copy is bind-mounted at REPO."""
    env = {"PATH": PATH, "HOME": "/home/user", "CI": os.environ.get("CI", "true")}
    env.update(env_extra or {})
    envs = ["%s=%s" % kv for kv in env.items()]
    inner = ["sudo", "-u", "user", "env", "-i"] + envs + ["sh", "-c", 'cd "$0" && exec "$@"', REPO] + argv
    cmd = ["sudo", "unshare", "-m", "sh", "-c", 'mount --bind "$0" "$1" && shift && exec "$@"', slot, REPO] + inner
    t = time.time()
    p = subprocess.run(cmd, capture_output=True, timeout=timeout)
    return p.stdout, p.stderr, p.returncode, int((time.time() - t) * 1000)

daemons = {}
def start_daemon(slot, i):
    """One warm ESLint per slot, living in its own mount namespace that shows the slot at REPO (eslintd.cjs)."""
    sock = "/tmp/rw-eslintd-%d-%d.sock" % (PORT, i)
    if os.path.exists(sock): os.unlink(sock)
    inner = ["sudo", "-u", "user", "env", "-i", "PATH=" + PATH, "HOME=/home/user", "sh", "-c", 'cd "$0" && exec "$@"', REPO, "node", ESLINTD_JS, sock]
    subprocess.Popen(["sudo", "unshare", "-m", "sh", "-c", 'mount --bind "$0" "$1" && shift && exec "$@"', slot, REPO] + inner,
                     stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, stdin=subprocess.DEVNULL, start_new_session=True)
    daemons[slot] = sock

def get_blob(sha, blob_url):
    p = os.path.join(BLOBS, sha)
    if os.path.exists(p): return open(p, "rb").read()
    req = urllib.request.Request(blob_url.rstrip("/") + "/" + sha, headers={"Authorization": "Bearer " + TOKEN})
    data = urllib.request.urlopen(req, timeout=30).read()
    if hashlib.sha256(data).hexdigest() != sha: raise ValueError("blob hash mismatch " + sha)
    os.makedirs(BLOBS, exist_ok=True)
    open(p + ".tmp%d" % threading.get_ident(), "wb").write(data); os.replace(p + ".tmp%d" % threading.get_ident(), p)
    return data

def apply_delta(slot, delta, blob_url):
    for rel, sha in delta.items():
        rel = os.path.normpath(rel)
        if rel.startswith("..") or os.path.isabs(rel): raise ValueError("bad path " + rel)
        data = get_blob(sha, blob_url) if sha else None
        p = os.path.join(slot, rel)
        if os.path.lexists(p): os.unlink(p)          # break the hard link, never write through it
        if data is not None:
            os.makedirs(os.path.dirname(p), exist_ok=True)
            open(p, "wb").write(data)

def revert_delta(slot, delta):
    for rel in delta:
        rel = os.path.normpath(rel)
        p = os.path.join(slot, rel); src = os.path.join(BASE, rel)
        if os.path.lexists(p): os.unlink(p)
        if os.path.exists(src): os.link(src, p)
        else:
            d = os.path.dirname(p)   # drop directories the delta created
            while d != slot and os.path.isdir(d) and not os.listdir(d) and not os.path.exists(os.path.join(BASE, os.path.relpath(d, slot))):
                os.rmdir(d); d = os.path.dirname(d)

def run_real(slot, extra):
    o, e, c, ms = ns_run(slot, ["pnpm", "test:code"] + extra)
    # corepack prints a one-off download notice on a fresh machine; it is not part of the tool's answer
    e = b"".join(l for l in e.splitlines(True) if not l.startswith(b"! Corepack is about to download"))
    return o, e, c, ms

def run_native(slot):
    statsf = "/tmp/keel-lint-stats.%d.json" % threading.get_ident()
    env = {"KEEL_MANIFEST": MANIFEST, "KEEL_CERTS": CERTS, "KEEL_STATS": statsf, "KEEL_ROOT": REPO}
    sock = daemons.get(slot)
    if sock and os.path.exists(sock): env["KEEL_ESLINTD"] = sock
    if os.path.exists(statsf): os.unlink(statsf)
    o, e, c, ms = ns_run(slot, [BIN, "eslint"] + LINT_ARGV, env)
    try: st = json.load(open(statsf))
    except Exception: st = {}
    # what pnpm adds around the script (pnpm 11, no TTY): the echoed command on stderr, ELIFECYCLE on stdout
    e = PNPM_ECHO.encode() + e
    if c != 0: o = o + ("[ELIFECYCLE] Command failed with exit code %d.\n" % c).encode()
    return o, e, c, ms, st

def record_pair(mode, n, delta, extra, real, nat, detail):
    """Both answers exist for one call: count agree / disagree, promote or demote. Caller holds the lock."""
    agree = (real[0], real[1], real[2]) == (nat[0], nat[1], nat[2])
    detail["agree"] = agree; detail["real_ms"] = real[3]; detail["native_ms"] = nat[3]
    state["real_ms_sum"] += real[3]
    if mode == "promoted": state["audits"] += 1
    if agree:
        state["agree"] += 1; state["streak"] += 1
        if state["mode"] == "shadow" and state["streak"] >= PROMOTE_AFTER:
            state["mode"] = "promoted"; state["promotions"] += 1
    else:
        state["disagree"] += 1; state["streak"] = 0
        if state["mode"] == "promoted": state["mode"] = "shadow"; state["demotions"] += 1
        d = os.path.join(HOME, "serve-disagree", "%d-%d" % (int(time.time()), n)); os.makedirs(d, exist_ok=True)
        json.dump({"delta": delta, "argv": extra, "lint": nat[4]}, open(d + "/call.json", "w"))
        for name, data in (("real.out", real[0]), ("real.err", real[1]), ("native.out", nat[0]), ("native.err", nat[1])):
            open(os.path.join(d, name), "wb").write(data)
    return agree

def audit_later(slot, delta, extra, nat, n):
    """Promoted-mode audit off the request path: the caller already has the native answer; the real command runs
    afterwards in the same workspace slot, and a disagreement demotes the rewrite for every later call."""
    try:
        real = run_real(slot, extra)
        with lock:
            d = {}
            record_pair("promoted", n, delta, extra, real, nat, d)
            state["async_audits"] = state.get("async_audits", 0) + 1
            state["recent"] = (state["recent"] + [{"n": n, "how": "audit", "agree": d["agree"], "ms": real[3], "lint_mode": nat[4].get("mode"), "exit": real[2]}])[-30:]
            save_state()
    finally:
        try: revert_delta(slot, delta)
        finally: slots.put(slot)

def handle_run(body):
    tool = body.get("tool"); extra = body.get("argv") or []; delta = body.get("delta") or {}; blob_url = body.get("blob_url") or ""
    if tool != "lint": return 400, {"error": "this handler serves tool 'lint' only"}
    slot = slots.get()
    t0 = time.time(); release = True
    try:
        apply_delta(slot, delta, blob_url)
        with lock:
            state["calls"] += 1; n = state["calls"]; mode = state["mode"]
        certified_argv = (extra == [])
        audit = certified_argv and mode == "promoted" and AUDIT_EVERY > 0 and n % AUDIT_EVERY == 0
        want_native = certified_argv and mode in ("shadow", "promoted")
        want_real = (not certified_argv) or mode in ("shadow", "real") or (audit and not ASYNC_AUDIT)
        real = nat = None
        if want_real: real = run_real(slot, extra)
        if want_native: nat = run_native(slot)
        detail = {"shadow_mode": mode}
        with lock:
            if nat:
                st = nat[4]; detail["lint"] = st
                lm = st.get("mode", "?"); state["by_lint_mode"][lm] = state["by_lint_mode"].get(lm, 0) + 1
                if lm == "full": state["full_fallbacks"] += 1; state["files_fallback"] += 772
                else:
                    state["files_fallback"] += st.get("fallback_files", 0); state["files_fast"] += st.get("targets", 0) - st.get("fallback_files", 0)
                state["native_ms_sum"] += nat[3]
            if real and nat: record_pair(mode, n, delta, extra, real, nat, detail)
            elif real: state["real_ms_sum"] += real[3]
            serve_native = nat is not None and (mode == "promoted") and not (real and not detail.get("agree", True))
            chosen = nat if serve_native else real
            # a call the rewrite handed to the full real command is reported as cold, not native
            how = "native" if (serve_native and nat[4].get("mode") != "full") else "cold"
            state["served_native" if serve_native else "served_real"] += 1
            detail["streak"] = state["streak"]; detail["mode_after"] = state["mode"]
            state["recent"] = (state["recent"] + [{"n": n, "how": how, "agree": detail.get("agree"), "ms": int((time.time() - t0) * 1000), "lint_mode": (nat[4].get("mode") if nat else None), "exit": chosen[2]}])[-30:]
            save_state()
        if audit and ASYNC_AUDIT and nat is not None and real is None:
            release = False; detail["audit"] = "async"
            threading.Thread(target=audit_later, args=(slot, delta, extra, nat, n), daemon=True).start()
        return 200, {"exit": chosen[2], "stdout": chosen[0].decode("utf8", "replace"), "stderr": chosen[1].decode("utf8", "replace"),
                     "ms": int((time.time() - t0) * 1000), "how": how, "detail": detail}
    finally:
        if release:
            try: revert_delta(slot, delta)
            finally: slots.put(slot)

class H(http.server.BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"
    def log_message(self, *a): pass
    def _send(self, code, obj, raw=None):
        data = raw if raw is not None else json.dumps(obj).encode()
        self.send_response(code); self.send_header("Content-Type", "application/octet-stream" if raw is not None else "application/json")
        self.send_header("Content-Length", str(len(data))); self.end_headers(); self.wfile.write(data)
    def _auth(self):
        if self.headers.get("Authorization", "") == "Bearer " + TOKEN: return True
        n = int(self.headers.get("Content-Length") or 0)
        if n: self.rfile.read(n)
        self._send(401, {"error": "bearer token required"}); return False
    def do_GET(self):
        if not self._auth(): return
        if self.path == "/health": return self._send(200, {"ok": True, "tool": "lint"})
        if self.path == "/stats":
            with lock:
                s = dict(state); s["promote_after"] = PROMOTE_AFTER; s["audit_every"] = AUDIT_EVERY; s["async_audit"] = ASYNC_AUDIT
                s["warm_eslint_slots"] = sum(1 for x in daemons.values() if os.path.exists(x))
                tot = s["files_fast"] + s["files_fallback"]; s["fast_path_file_share"] = round(s["files_fast"] / tot, 5) if tot else None
            return self._send(200, s)
        if self.path.startswith("/blob/"):
            p = os.path.join(BLOBS, os.path.basename(self.path))
            if os.path.exists(p): return self._send(200, None, open(p, "rb").read())
            return self._send(404, {"error": "no such blob"})
        self._send(404, {"error": "not found"})
    def do_PUT(self):
        if not self._auth(): return
        data = self.rfile.read(int(self.headers.get("Content-Length") or 0))
        if self.path.startswith("/blob/"):
            sha = os.path.basename(self.path)
            if hashlib.sha256(data).hexdigest() != sha: return self._send(400, {"error": "sha mismatch"})
            os.makedirs(BLOBS, exist_ok=True); open(os.path.join(BLOBS, sha), "wb").write(data)
            return self._send(200, {"ok": True})
        self._send(404, {"error": "not found"})
    def do_POST(self):
        if not self._auth(): return
        data = self.rfile.read(int(self.headers.get("Content-Length") or 0))
        try: body = json.loads(data or b"{}")
        except Exception: return self._send(400, {"error": "bad json"})
        if self.path == "/run":
            try: code, obj = handle_run(body)
            except Exception as ex: code, obj = 500, {"error": repr(ex)}
            return self._send(code, obj)
        if self.path == "/mode":
            with lock:
                if body.get("mode") in ("shadow", "promoted", "real"): state["mode"] = body["mode"]; state["streak"] = 0; save_state()
                return self._send(200, {"mode": state["mode"]})
        self._send(404, {"error": "not found"})

class Server(http.server.ThreadingHTTPServer):
    address_family = socket.AF_INET6
    daemon_threads = True
    request_queue_size = 64

if __name__ == "__main__":
    os.makedirs(HOME + "/serve", exist_ok=True)
    for i in range(K):
        d = "%s/serve/w%d" % (HOME, i)
        if not os.path.isdir(d): subprocess.run(["cp", "-al", BASE, d], check=True)
        slots.put(d)
    if ESLINTD_JS and os.path.exists(ESLINTD_JS):
        subprocess.run(["sudo", "pkill", "-f", "rw-eslintd-%d-[0-9]" % PORT])
        for i in range(K): start_daemon("%s/serve/w%d" % (HOME, i), i)
    srv = Server(("::", PORT), H)
    print("keel rewrite handler on [::]:%d slots=%d mode=%s promote_after=%d" % (PORT, K, state["mode"], PROMOTE_AFTER), flush=True)
    srv.serve_forever()
