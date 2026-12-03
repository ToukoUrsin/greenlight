#!/usr/bin/env python3
"""Differential oracle: tsc (the repo's real typecheck) vs tsgo on every case dir (meta.json + new).
usage: oracle_run.py <repo> <cases_dir> <results.jsonl> [workers=10]
Each worker owns an overlayfs view of the repo; a case writes its file, runs both compilers, puts the file back.
Records exit, raw stdout+stderr and wall ms of each; analysis is in classify.py."""
import json, os, subprocess, sys, threading, time, queue
repo, cases, outp = sys.argv[1], sys.argv[2], sys.argv[3]
W = int(sys.argv[4]) if len(sys.argv) > 4 else 10
TSGO = os.environ.get("TSGO", "/home/user/tsgo/node_modules/.bin/tsgo")
TSC = os.path.join(repo, "node_modules/.bin/tsc")
done = set()
if os.path.exists(outp):
    for l in open(outp):
        try: done.add(json.loads(l)["id"])
        except Exception: pass
q = queue.Queue()
for c in sorted(os.listdir(cases)):
    if c not in done: q.put(c)
lock = threading.Lock()
def mount(i):
    base = "/home/user/native-ov/%d" % i
    for s in ("u", "w", "m"): os.makedirs(os.path.join(base, s), exist_ok=True)
    m = base + "/m"
    if not os.path.ismount(m):
        subprocess.run(["sudo", "mount", "-t", "overlay", "overlay", "-o", "lowerdir=%s,upperdir=%s/u,workdir=%s/w" % (repo, base, base), m], check=True)
    return m
def run(argv, cwd):
    t = time.time(); p = subprocess.run(argv, cwd=cwd, capture_output=True, timeout=900)
    return {"exit": p.returncode, "out": (p.stdout + p.stderr).decode("utf-8", "replace"), "ms": int((time.time() - t) * 1000)}
def worker(i):
    ws = mount(i)
    while True:
        try: c = q.get_nowait()
        except queue.Empty: return
        meta = json.load(open(os.path.join(cases, c, "meta.json")))
        # single-file case: meta.file + <case>/new ; multi-file case (trace states): meta.files {path: name-in-case-dir | null}
        files = meta.get("files") or {meta["file"]: "new"}
        saved = {}
        for rel, name in files.items():
            p = os.path.join(ws, rel)
            saved[p] = open(p, "rb").read() if os.path.exists(p) else None
            if name is None:
                if os.path.exists(p): os.unlink(p)
            else:
                os.makedirs(os.path.dirname(p), exist_ok=True)
                open(p, "wb").write(open(os.path.join(cases, c, name), "rb").read())
        try:
            tsc = run([TSC], ws)
            tsgo = run([TSGO, "-p", ".keel-tsgo.json"], ws)
        finally:
            for p, data in saved.items():
                if data is None:
                    if os.path.exists(p): os.unlink(p)
                else: open(p, "wb").write(data)
        rec = dict(meta, tsc=tsc, tsgo=tsgo)
        with lock:
            open(outp, "a").write(json.dumps(rec) + "\n")
ts = [threading.Thread(target=worker, args=(i,)) for i in range(W)]
[t.start() for t in ts]; [t.join() for t in ts]
print("done", outp)
