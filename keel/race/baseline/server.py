#!/usr/bin/env python3
"""Baseline executor: Boat's parallel-agents recipe behind the keel Exec API.

One Boat sandbox per agent session (forked from the keel-base saved snapshot by pool.py), every call
run cold in that sandbox's own checkout of the repo. Serves the same Exec API as keeld so the replayer
cannot tell them apart.

Transport: each call is one 'boat exec' (~200+ ms). 'ms' in the answer is the command's own time
measured INSIDE the sandbox; the transport and delta upload are reported separately in detail.transport_ms
so the baseline is not charged for our plumbing.

  python3 race/baseline/server.py --port 8791 --pool race/state/pool.json
"""
import argparse, base64, gzip, hashlib, json, os, subprocess, sys, tempfile, threading, time
from http.server import ThreadingHTTPServer, BaseHTTPRequestHandler

HERE = os.path.dirname(os.path.abspath(__file__))
KEEL = os.path.dirname(os.path.dirname(HERE))
BOAT = "/home/ubuntu/.ascii/bin/boat"
TOKEN = open(os.path.join(KEEL, ".keel-token")).read().strip()
BLOBS = os.path.join(KEEL, "race", "state", "blobs")
os.makedirs(BLOBS, exist_ok=True)


def boat(args, timeout=None):
    return subprocess.run([BOAT, "--no-update"] + args, cwd="/tmp", capture_output=True, text=True, timeout=timeout)


def parse_boat_json(text):
    """boat exec --json: one object (timeout<=600) or JSONL frames (timeout>600 / streaming)."""
    lines = [l for l in text.strip().split("\n") if l.strip()]
    out, err, meta = [], [], {}
    for l in lines:
        try:
            j = json.loads(l)
        except Exception:
            continue
        if "stdout" in j and isinstance(j.get("stdout"), str):
            out.append(j["stdout"]); err.append(j.get("stderr") or ""); meta = j
        elif j.get("type") == "stdout":
            out.append(j.get("data", ""))
        elif j.get("type") == "stderr":
            err.append(j.get("data", ""))
        elif j.get("type") == "exit":
            meta = j
    return "".join(out), "".join(err), meta


def find_result(stdout):
    for line in stdout.split("\n"):
        if line.startswith("RACE_RESULT:"):
            return json.loads(gzip.decompress(base64.b64decode(line[12:])))
    return None


def boat_exec(sid, cmd, timeout_s):
    r = boat(["exec", sid, "--timeout", str(int(timeout_s)), "--json", "--", "bash", "-lc", cmd], timeout=timeout_s + 120)
    so, se, meta = parse_boat_json(r.stdout)
    res = find_result(so)
    if res is None:
        raise RuntimeError("boat exec failed rc=%s meta=%s: %s / %s / %s" % (r.returncode, json.dumps(meta)[:300], so[-400:], se[-400:], r.stderr[-300:]))
    return res, meta


class State:
    def __init__(self, pool_path):
        self.pool_path = pool_path
        self.lock = threading.Lock()
        self.assign = {}      # session -> sandbox id
        self.applied = {}     # session -> delta currently in that sandbox's checkout
        self.slocks = {}
        self.stats = {"calls": 0, "errors": 0, "by_how": {"cold": 0}, "ms_cmd": 0.0, "ms_transport": 0.0,
                      "cpu_s": 0.0, "sessions": 0, "started": time.time(), "sandboxes": 0, "type": None}
        self.reload()

    def reload(self):
        pool = json.load(open(self.pool_path))
        self.pool = [s["id"] for s in pool["sandboxes"]]
        self.stats["sandboxes"] = len(self.pool)
        self.stats["type"] = pool.get("type", "default")

    def sandbox_for(self, session):
        with self.lock:
            if session not in self.assign:
                used = set(self.assign.values())
                free = [s for s in self.pool if s not in used]
                if not free:
                    raise RuntimeError("no free sandbox for session %s (pool %d, one sandbox per agent)" % (session, len(self.pool)))
                self.assign[session] = free[0]
                self.applied[session] = {}
                self.slocks[session] = threading.Lock()
                self.stats["sessions"] += 1
            return self.assign[session], self.slocks[session]


def make_payload(old, new, cmd, cwd, timeout_s):
    writes, deletes, restores = {}, [], []
    for path in set(old) | set(new):
        o, n = old.get(path, "<base>"), new.get(path, "<base>")
        if o == n:
            continue
        if n == "<base>":
            restores.append(path)
        elif n is None:
            deletes.append(path)
        else:
            bp = os.path.join(BLOBS, n)
            if not os.path.exists(bp):
                raise KeyError("missing blob " + n)
            writes[path] = base64.b64encode(open(bp, "rb").read()).decode()
    return {"cmd": cmd, "cwd": cwd, "timeout_s": timeout_s, "writes": writes, "deletes": deletes, "restores": restores}


def run_exec(st, req):
    session, cmd = req["session"], req["cmd"]
    cwd, delta, timeout_s = req.get("cwd") or ".", req.get("delta") or {}, int(req.get("timeout_s") or 600)
    sid, slock = st.sandbox_for(session)
    with slock:
        t0 = time.time()
        payload = make_payload(st.applied[session], delta, cmd, cwd, timeout_s)
        blob = gzip.compress(json.dumps(payload).encode())
        b64 = base64.b64encode(blob).decode()
        scp_ms = 0
        if len(b64) > 90000:
            ts = time.time()
            with tempfile.NamedTemporaryFile(suffix=".json.gz", delete=False) as f:
                f.write(blob)
            name = "/home/user/race/in-%s.json.gz" % hashlib.sha1(blob).hexdigest()[:12]
            r = boat(["scp", f.name, "%s:%s" % (sid, name)], timeout=300)
            os.unlink(f.name)
            if r.returncode != 0:
                raise RuntimeError("scp failed: " + r.stderr[-300:])
            arg = "@" + name
            scp_ms = (time.time() - ts) * 1000
        else:
            arg = b64
        res, raw = boat_exec(sid, "python3 ~/race/agent.py exec " + arg, timeout_s + 30)
        wall = (time.time() - t0) * 1000
        st.applied[session] = dict(delta)
    out = {"exit": res["exit"], "stdout": res["stdout"], "stderr": res["stderr"], "ms": res["ms"], "how": "cold",
           "detail": {"sandbox": sid, "transport_ms": round(wall - res["ms"], 1), "apply_ms": res["apply_ms"],
                      "scp_ms": round(scp_ms), "cpu_s": res["cpu_s"], "timed_out": res["timed_out"],
                      "files_shipped": len(payload["writes"]) + len(payload["deletes"]) + len(payload["restores"])}}
    with st.lock:
        s = st.stats
        s["calls"] += 1
        s["by_how"]["cold"] += 1
        s["ms_cmd"] += res["ms"]
        s["ms_transport"] += wall - res["ms"]
        s["cpu_s"] += res["cpu_s"]
    return out


class H(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"

    def log_message(self, *a):
        pass

    def _auth(self):
        if self.headers.get("Authorization") != "Bearer " + TOKEN:
            self._send(401, {"error": "unauthorized"})
            return False
        return True

    def _send(self, code, obj):
        b = json.dumps(obj).encode()
        self.send_response(code)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(b)))
        self.end_headers()
        self.wfile.write(b)

    def _body(self):
        n = int(self.headers.get("Content-Length") or 0)
        return self.rfile.read(n) if n else b""

    def do_PUT(self):
        if not self._auth():
            return
        if self.path.startswith("/blob/"):
            sha = self.path[6:]
            data = self._body()
            if hashlib.sha256(data).hexdigest() != sha:
                return self._send(400, {"error": "sha mismatch"})
            dst = os.path.join(BLOBS, sha)   # atomic: concurrent PUTs of the same blob must never let a reader see a truncated file
            if not (os.path.exists(dst) and os.path.getsize(dst) == len(data)):
                tmp = "%s.tmp%d" % (dst, threading.get_ident())
                with open(tmp, "wb") as f:
                    f.write(data)
                os.replace(tmp, dst)
            return self._send(200, {"ok": True})
        self._send(404, {"error": "no"})

    def do_GET(self):
        if not self._auth():
            return
        if self.path == "/stats":
            with ST.lock:
                return self._send(200, dict(ST.stats, assigned=dict(ST.assign)))
        self._send(404, {"error": "no"})

    def do_POST(self):
        if not self._auth():
            return
        if self.path == "/exec":
            try:
                req = json.loads(self._body())
                return self._send(200, run_exec(ST, req))
            except Exception as e:
                with ST.lock:
                    ST.stats["errors"] += 1
                return self._send(500, {"error": str(e)[:2000]})
        if self.path == "/admin/reset":   # forget session->sandbox assignment (sandboxes reset by pool.py)
            with ST.lock:
                ST.assign.clear(); ST.applied.clear(); ST.slocks.clear()
                ST.stats.update({"calls": 0, "errors": 0, "by_how": {"cold": 0}, "ms_cmd": 0.0, "ms_transport": 0.0,
                                 "cpu_s": 0.0, "sessions": 0, "started": time.time()})
                ST.reload()
            return self._send(200, {"ok": True})
        self._send(404, {"error": "no"})


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--port", type=int, default=8791)
    ap.add_argument("--host", default="127.0.0.1")
    ap.add_argument("--pool", default=os.path.join(KEEL, "race", "state", "pool.json"))
    a = ap.parse_args()
    ST = State(a.pool)
    srv = ThreadingHTTPServer((a.host, a.port), H)
    srv.daemon_threads = True
    print("baseline executor on %s:%d, %d sandboxes" % (a.host, a.port, len(ST.pool)), flush=True)
    srv.serve_forever()
