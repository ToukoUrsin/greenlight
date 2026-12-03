#!/usr/bin/env python3
"""keel native typecheck handler: answers 'pnpm test:typecheck' with tsgo (TypeScript 7 native) when its answer is
proven equal to tsc's, otherwise asks tsc. README "Tool handler API", tool "typecheck", argv [] (= pnpm test:typecheck).

  POST /run {"tool":"typecheck","argv":[],"delta":{"path":"sha"|null},"blob_url":"http://.../blob/"}
       -> {"exit","stdout","stderr","ms","how":"native"|"cold"|"fallback","detail":{...}}
  GET  /stats    counters, mode, agreement streak, recent calls
  POST /mode {"mode":"shadow"|"promoted"|"real"}
  PUT  /blob/<sha>   local content store (to drive the handler without keeld)
  Bearer token (KEEL_TOKEN or ~/.keel-token) on every route except GET /health.

Every call runs tsgo (1.4-1.9 s) in an overlayfs view of base+delta. rule.why_unsafe() reads tsgo's own output and says
whether tsc could print something else (union order, elaborations, truncated types, overloads: see rule.py).
  shadow   : serve tsc's answer; compare with tsgo's for SAFE outputs; PROMOTE_AFTER agreements in a row -> promoted
  promoted : SAFE -> serve tsgo (how=native); every AUDIT_EVERY-th native answer is re-run with cold tsc after the reply
             (async) and a disagreement demotes to shadow. UNSAFE -> fallback (FALLBACK_URL handler, e.g. warm tsc, else
             cold tsc in the slot; DECLINE_UNSAFE=1 returns 422 so keeld routes it to its next handler).
  real     : always tsc.
tsc's frame under pnpm: stderr '$ tsc\n'; stdout = diagnostics + '[ELIFECYCLE] Command failed with exit code 2.\n';
tsc exits 2 where tsgo exits 1 (217/217 oracle cases)."""
import hashlib, http.server, json, os, queue, socketserver, subprocess, sys, threading, time, urllib.request
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import rule
REPO = os.environ.get("KEEL_REPO", "/home/user/excalidraw")
HOME = os.environ.get("NATIVE_HOME", "/home/user/native-serve")
TSGO = os.environ.get("TSGO", "/home/user/tsgo/node_modules/.bin/tsgo")
PORT = int(os.environ.get("PORT", "7095"))
K = int(os.environ.get("SLOTS", "3"))
PROMOTE_AFTER = int(os.environ.get("PROMOTE_AFTER", "20"))
AUDIT_EVERY = int(os.environ.get("AUDIT_EVERY", "10"))
FALLBACK_URL = os.environ.get("FALLBACK_URL", "")
DECLINE_UNSAFE = os.environ.get("DECLINE_UNSAFE", "0") == "1"
TOKEN = os.environ.get("KEEL_TOKEN") or open(os.path.expanduser("~/.keel-token")).read().strip()
STATE = HOME + "/state.json"; BLOBS = HOME + "/blobs"; DIS = HOME + "/disagree"
for d in (HOME, BLOBS, DIS): os.makedirs(d, exist_ok=True)
lock = threading.Lock()
state = {"mode": os.environ.get("KEEL_INITIAL_MODE", "shadow"), "streak": 0, "agree": 0, "disagree": 0, "promotions": 0,
         "demotions": 0, "calls": 0, "how": {}, "unsafe": {}, "audits": 0, "recent": [], "ms_native": [], "ms_real": []}
if os.path.exists(STATE):
    try: state.update(json.load(open(STATE)))
    except Exception: pass

def save():
    json.dump(state, open(STATE + ".tmp", "w")); os.replace(STATE + ".tmp", STATE)

def tsgo_config():
    c = json.load(open(os.path.join(REPO, "tsconfig.json")))
    co = c["compilerOptions"]
    if "baseUrl" in co:   # TS 7 removed baseUrl (TS5102); '"paths": {"*": ["./*"]}' is its documented replacement
        if co.pop("baseUrl") not in (".", "./"): raise SystemExit("baseUrl other than '.' not handled")
        co.setdefault("paths", {"*": ["./*"]})
    return json.dumps(c, indent=1)
CFG = tsgo_config()

slots = queue.Queue()
for i in range(K):
    b = "%s/slot%d" % (HOME, i); m = b + "/m"
    for s in ("u", "w", "m"): os.makedirs(os.path.join(b, s), exist_ok=True)
    if not os.path.ismount(m):
        subprocess.run(["sudo", "mount", "-t", "overlay", "overlay", "-o", "lowerdir=%s,upperdir=%s/u,workdir=%s/w" % (REPO, b, b), m], check=True)
    open(m + "/.keel-tsgo.json", "w").write(CFG)
    slots.put(m)

def blob(sha, url):
    p = os.path.join(BLOBS, sha)
    if os.path.exists(p): return open(p, "rb").read()
    data = urllib.request.urlopen(urllib.request.Request(url.rstrip("/") + "/" + sha, headers={"Authorization": "Bearer " + TOKEN}), timeout=60).read()
    if hashlib.sha256(data).hexdigest() != sha: raise ValueError("blob hash mismatch")
    open(p + ".t", "wb").write(data); os.replace(p + ".t", p); return data

def apply(slot, delta, url):
    for rel, sha in delta.items():
        rel = os.path.normpath(rel)
        if rel.startswith("..") or os.path.isabs(rel): raise ValueError("bad path")
        p = os.path.join(slot, rel)
        if sha is None:
            if os.path.lexists(p): os.unlink(p)
        else:
            data = blob(sha, url); os.makedirs(os.path.dirname(p), exist_ok=True); open(p, "wb").write(data)

def revert(slot, delta):
    for rel in delta:
        rel = os.path.normpath(rel); p = os.path.join(slot, rel); src = os.path.join(REPO, rel)
        if os.path.exists(src): open(p, "wb").write(open(src, "rb").read())
        elif os.path.lexists(p): os.unlink(p)

def run(argv, cwd):
    t = time.time(); p = subprocess.run(argv, cwd=cwd, capture_output=True, timeout=900)
    # absolute paths in messages (TS6053, import("...") types) name the slot; the real command runs in REPO: print REPO (red team n-216/218)
    out = (p.stdout + p.stderr).decode("utf-8", "replace").replace(cwd.rstrip("/") + "/", REPO.rstrip("/") + "/")
    return p.returncode, out, int((time.time() - t) * 1000)

def frame(exit_, out):
    return {"exit": exit_, "stdout": out + ("[ELIFECYCLE] Command failed with exit code %d.\n" % exit_ if exit_ else ""), "stderr": "$ tsc\n"}

def real_cold(slot):
    e, o, ms = run([os.path.join(REPO, "node_modules/.bin/tsc")], slot)
    r = frame(e, o); r["ms"] = ms; return r

def real_fallback(slot, body):
    if FALLBACK_URL:
        try:
            req = urllib.request.Request(FALLBACK_URL, data=json.dumps(body).encode(), headers={"Authorization": "Bearer " + TOKEN, "content-type": "application/json"})
            t = time.time(); r = json.loads(urllib.request.urlopen(req, timeout=900).read())
            return {"exit": r["exit"], "stdout": r["stdout"], "stderr": r["stderr"], "ms": int((time.time() - t) * 1000), "via": r.get("how", "fallback")}
        except Exception as e:
            pass
    r = real_cold(slot); r["via"] = "cold"; return r

# ---- config gate (red-team finding A, 13:10): tsgo runs on .keel-tsgo.json, a copy of the BASE tsconfig made at start-up, so a
# delta that changes what tsc checks or how it resolves must never be answered by tsgo. Those calls run real tsc in the slot (which
# holds the session's actual files, tsconfig included) -> how=cold; with DECLINE_GATED=1 they get HTTP 422 so keeld runs them cold.
# Never sent to FALLBACK_URL (warm tsc also reads its own config). Added/deleted ordinary source files are answered natively: tsgo
# lists the overlay with the same include/exclude globs as tsc, so membership is the same (red-team cases new-file/del-src/shadow).
import re as _re
GATE_NAME = _re.compile(r"^(tsconfig.*\.json|jsconfig.*\.json|package\.json|pnpm-lock\.yaml|pnpm-workspace\.yaml|\.npmrc|\.yarnrc.*|\.pnpmfile\.c?js|\.keel-tsgo\.json)$", _re.I)
def gate_reason(delta):
    for rel in delta:
        n = os.path.normpath(rel); base = os.path.basename(n); parts = n.split(os.sep)
        if GATE_NAME.match(base): return "config-file:" + n
        if "node_modules" in parts: return "node_modules:" + n
        if parts[0] not in ("packages", "excalidraw-app"): return "outside-include:" + n   # root files: .d.ts, setup, configs
        if base.endswith((".d.ts", ".d.mts", ".d.cts")) and (delta[rel] is None or not os.path.exists(os.path.join(REPO, n))):
            return "dts-added-or-removed:" + n                                                # ambient declarations
    return None
DECLINE_GATED = os.environ.get("DECLINE_GATED", "0") == "1"

def same(a, b): return (a["exit"], a["stdout"], a["stderr"]) == (b["exit"], b["stdout"], b["stderr"])

def record(n, delta, nat, real, why):
    """caller holds lock. Only SAFE tsgo answers count for promotion; unsafe ones are expected to differ."""
    ok = same(nat, real)
    if why is None:
        if ok:
            state["agree"] += 1; state["streak"] += 1
            if state["mode"] == "shadow" and state["streak"] >= PROMOTE_AFTER: state["mode"] = "promoted"; state["promotions"] += 1
        else:
            state["disagree"] += 1; state["streak"] = 0
            if state["mode"] == "promoted": state["mode"] = "shadow"; state["demotions"] += 1
            d = os.path.join(DIS, "%d-%d" % (int(time.time()), n)); os.makedirs(d, exist_ok=True)
            json.dump({"delta": delta, "native": nat, "real": real}, open(d + "/call.json", "w"))
    return ok

def audit_later(slot, delta, nat, n):
    try:
        real = real_cold(slot)
        with lock:
            state["audits"] += 1; ok = record(n, delta, nat, real, None); save()
            state["recent"] = (state["recent"] + [{"n": n, "how": "audit", "agree": ok, "ms": real["ms"]}])[-30:]
    finally:
        try: revert(slot, delta)
        finally: slots.put(slot)

def handle(body):
    t0 = time.time()
    if body.get("tool") != "typecheck": return 400, {"error": "tool typecheck only"}
    if body.get("argv") not in (None, [], ["--noEmit"]): return 422, {"error": "declined: argv %s" % body.get("argv")}
    if (body.get("cwd") or ".") not in (".", "./"): return 422, {"error": "declined: cwd"}
    delta = body.get("delta") or {}; url = body.get("blob_url") or ""
    gr = gate_reason(delta)
    if "package.json" in [os.path.normpath(p) for p in delta]:
        # the root package.json defines what 'pnpm test:typecheck' runs (red team n-300): only the real command can answer
        with lock: state["gated"] = state.get("gated", 0) + 1; save()
        return 422, {"error": "declined: root package.json changed (the script itself may differ)"}
    if gr and DECLINE_GATED:
        with lock: state["gated"] = state.get("gated", 0) + 1; save()
        return 422, {"error": "declined: delta can change tsc's configuration (%s)" % gr}
    slot = slots.get(); release = True
    try:
        apply(slot, delta, url)
        with lock: state["calls"] += 1; n = state["calls"]; mode = state["mode"]
        if gr:
            real = real_cold(slot)
            with lock:
                state["gated"] = state.get("gated", 0) + 1; state["how"]["cold"] = state["how"].get("cold", 0) + 1
                ms = int((time.time() - t0) * 1000); state["ms_real"] = (state["ms_real"] + [ms])[-500:]
                state["recent"] = (state["recent"] + [{"n": n, "how": "cold", "gated": gr, "ms": ms, "exit": real["exit"]}])[-30:]; save()
            return 200, {"exit": real["exit"], "stdout": real["stdout"], "stderr": real["stderr"], "ms": ms, "how": "cold", "detail": {"gated": gr, "mode": mode}}
        ge, go, gms = run([TSGO, "-p", ".keel-tsgo.json"], slot)
        why = rule.why_unsafe(ge, go)
        nat = frame(rule.tsc_exit(ge), go); nat["ms"] = gms
        detail = {"tsgo_ms": gms, "tsgo_exit": ge, "safe": why is None, "unsafe_reason": why, "mode": mode}
        if mode == "promoted" and why is None:
            res, how = nat, "native"
            if AUDIT_EVERY > 0 and n % AUDIT_EVERY == 0:
                release = False; detail["audit"] = "async"
                threading.Thread(target=audit_later, args=(slot, delta, nat, n), daemon=True).start()
        elif mode == "promoted" and DECLINE_UNSAFE:
            with lock: state["unsafe"][why] = state["unsafe"].get(why, 0) + 1; save()
            return 422, {"error": "declined: tsgo answer not provably equal (%s)" % why}
        else:
            real = real_cold(slot) if mode in ("shadow", "real") else real_fallback(slot, body)
            res, how = real, ("cold" if real.get("via", "cold") == "cold" else "fallback")
            detail["real_ms"] = real["ms"]
            if mode == "shadow":
                with lock: detail["agree"] = record(n, delta, nat, real, why)
        with lock:
            state["how"][how] = state["how"].get(how, 0) + 1
            if why: state["unsafe"][why] = state["unsafe"].get(why, 0) + 1
            ms = int((time.time() - t0) * 1000)
            state["ms_native" if how == "native" else "ms_real"] = (state["ms_native" if how == "native" else "ms_real"] + [ms])[-500:]
            detail["streak"] = state["streak"]; detail["mode_after"] = state["mode"]
            state["recent"] = (state["recent"] + [{"n": n, "how": how, "safe": why is None, "agree": detail.get("agree"), "ms": ms, "exit": res["exit"]}])[-30:]
            save()
        return 200, {"exit": res["exit"], "stdout": res["stdout"], "stderr": res["stderr"], "ms": ms, "how": how, "detail": detail}
    finally:
        if release:
            try: revert(slot, delta)
            finally: slots.put(slot)

class H(http.server.BaseHTTPRequestHandler):
    def _send(self, code, obj):
        b = json.dumps(obj).encode(); self.send_response(code); self.send_header("content-type", "application/json")
        self.send_header("content-length", str(len(b))); self.end_headers(); self.wfile.write(b)
    def _auth(self): return self.headers.get("Authorization") == "Bearer " + TOKEN
    def do_GET(self):
        if self.path == "/health": return self._send(200, {"ok": True, "mode": state["mode"], "free_slots": slots.qsize()})
        if not self._auth(): return self._send(401, {"error": "bad token"})
        if self.path == "/stats":
            med = lambda xs: sorted(xs)[len(xs) // 2] if xs else None
            s = {k: v for k, v in state.items() if k not in ("ms_native", "ms_real")}
            s["p50_native_ms"] = med(state["ms_native"]); s["p50_real_ms"] = med(state["ms_real"])
            return self._send(200, s)
        if self.path.startswith("/blob/"):
            p = os.path.join(BLOBS, os.path.basename(self.path))
            if os.path.exists(p):
                b = open(p, "rb").read(); self.send_response(200); self.send_header("content-length", str(len(b))); self.end_headers(); self.wfile.write(b); return
            return self._send(404, {})
        self._send(404, {})
    def do_PUT(self):
        if not self._auth(): return self._send(401, {"error": "bad token"})
        if not self.path.startswith("/blob/"): return self._send(404, {})
        data = self.rfile.read(int(self.headers.get("content-length") or 0)); sha = os.path.basename(self.path)
        if hashlib.sha256(data).hexdigest() != sha: return self._send(400, {"error": "hash mismatch"})
        open(os.path.join(BLOBS, sha), "wb").write(data); self._send(200, {"ok": True})
    def do_POST(self):
        if not self._auth(): return self._send(401, {"error": "bad token"})
        body = json.loads(self.rfile.read(int(self.headers.get("content-length") or 0)) or b"{}")
        if self.path == "/mode":
            with lock:
                if body.get("mode") in ("shadow", "promoted", "real"): state["mode"] = body["mode"]; state["streak"] = 0; save()
            return self._send(200, {"mode": state["mode"]})
        if self.path != "/run": return self._send(404, {})
        try: code, obj = handle(body)
        except Exception as e: code, obj = 500, {"error": repr(e)}
        self._send(code, obj)
    def log_message(self, *a): pass

class S(socketserver.ThreadingMixIn, http.server.HTTPServer):
    daemon_threads = True; address_family = __import__("socket").AF_INET6
    def server_bind(self):
        self.socket.setsockopt(__import__("socket").IPPROTO_IPV6, __import__("socket").IPV6_V6ONLY, 0); super().server_bind()
if __name__ == "__main__":
    print("native typecheck handler on :%d mode=%s slots=%d fallback=%s" % (PORT, state["mode"], K, FALLBACK_URL or "cold"), flush=True)
    S(("::", PORT), H).serve_forever()
