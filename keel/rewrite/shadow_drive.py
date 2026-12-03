#!/usr/bin/env python3
"""Drive the rewrite handler with live calls (mutants as deltas) to exercise shadow mode and promotion.
Usage: python3 shadow_drive.py <handler-url> <mutant-dir> [n=30] [threads=3] [token-file]
Prints one line per call and the handler's /stats at the end."""
import hashlib, json, os, sys, threading, time, urllib.request
url, mutdir = sys.argv[1].rstrip("/"), sys.argv[2]
n = int(sys.argv[3]) if len(sys.argv) > 3 else 30
threads = int(sys.argv[4]) if len(sys.argv) > 4 else 3
token = open(sys.argv[5] if len(sys.argv) > 5 else os.path.expanduser("~/rw/.keel-token")).read().strip()
H = {"Authorization": "Bearer " + token}
def call(method, path, data=None):
    req = urllib.request.Request(url + path, data=data, method=method, headers=H)
    return urllib.request.urlopen(req, timeout=1200).read()
names = sorted(x for x in os.listdir(mutdir) if x.endswith(".json") and not x.startswith("_"))
picked = []
for x in names:  # single-file content mutants first; skip deletes (shadow needs both sides to run on real deltas only)
    m = json.load(open(os.path.join(mutdir, x)))
    if all(v is not None for v in m["files"].values()): picked.append(m)
    if len(picked) >= n: break
lock = threading.Lock(); idx = [0]; rows = []
def worker():
    while True:
        with lock:
            if idx[0] >= len(picked): return
            m = picked[idx[0]]; idx[0] += 1
        delta = {}
        for p, content in m["files"].items():
            b = content.encode("utf8"); sha = hashlib.sha256(b).hexdigest(); delta[p] = sha
            call("PUT", "/blob/" + sha, b)
        t = time.time()
        r = json.loads(call("POST", "/run", json.dumps({"tool": "lint", "argv": [], "delta": delta, "blob_url": url + "/blob/"}).encode()))
        d = r.get("detail", {})
        row = {"id": m["id"], "kind": m["kind"], "how": r.get("how"), "exit": r.get("exit"), "ms": r.get("ms"), "client_ms": int((time.time() - t) * 1000),
               "agree": d.get("agree"), "streak": d.get("streak"), "mode": d.get("shadow_mode"), "mode_after": d.get("mode_after"),
               "lint_mode": (d.get("lint") or {}).get("mode"), "real_ms": d.get("real_ms"), "native_ms": d.get("native_ms")}
        with lock: rows.append(row); print(json.dumps(row), flush=True)
ts = [threading.Thread(target=worker) for _ in range(threads)]
[t.start() for t in ts]; [t.join() for t in ts]
print("STATS", call("GET", "/stats").decode())
