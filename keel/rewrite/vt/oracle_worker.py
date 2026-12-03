#!/usr/bin/env python3
"""keel-vitest differential oracle worker.
  python3 oracle_worker.py <tasks.json> <repo> <pristine> <outdir> <keel-vitest> <normalize.py dir> <base-ref-dir> <wid> <nworkers>
Per task (base commit, or a workload mutant applied to the workspace) and per affected test file: run stock Vitest and
keel-vitest on that one file and compare (1) the verdict of every test (JSON reporter: full name -> status), (2) exit code,
(3) stdout+stderr after workload/normalize.py. Base tasks run keel-vitest twice (cache fill, then cache hit) and take the
stock answer from base_run.sh's reference run. A difference is recorded with both outputs; that file is a fallback."""
import glob, hashlib, json, os, re, shutil, subprocess, sys, time
tasksf, repo, pristine, outdir, keelvt, normdir, refdir, wid, nworkers = sys.argv[1:10]
wid, nworkers = int(wid), int(nworkers)
sys.path.insert(0, normdir)
from normalize import normalize
os.makedirs(outdir + "/runs", exist_ok=True)
env = dict(os.environ, CI="true"); env.pop("FORCE_COLOR", None)
CACHE = os.environ.get("KEEL_VT_CACHE", os.path.dirname(outdir.rstrip("/")) + "/cache")
ANSI = re.compile(r"\x1b\[[0-9;]*m")
SLOW = re.compile(r"^(\s+✓ .*?)\s+\d+\s?ms\s*$")
HEAD = re.compile(r"^ ([✓❯×↓]) \S+ \(\d+ tests?")
NODE_INTERNAL = re.compile(r"^\s+at .*(node:internal/|/node_modules/).*$")

LONG = re.compile(r"\S{300,}")
def shorten(text):
    # export tests print base64 / data URLs as one token of 100 kB+; workload/normalize.py's path regex needs hours on such a
    # token (three oracle workers hung there). A long token is replaced by its length and sha256: equality is unchanged.
    return LONG.sub(lambda m: "<TOKEN:%d:%s>" % (len(m.group(0)), hashlib.sha256(m.group(0).encode("utf8", "replace")).hexdigest()[:16]), text)

def run(kind, test, tag):
    j = "%s/runs/%s.json" % (outdir, tag); st = "%s/runs/%s.stats" % (outdir, tag)
    for p in (j, st):
        if os.path.exists(p): os.unlink(p)
    cmd = (["node_modules/.bin/vitest"] if kind == "stock" else [keelvt]) + ["run", test, "--reporter=default", "--reporter=json", "--outputFile.json=" + j]
    e = dict(env)
    if kind != "stock": e.update(KEEL_VT_CACHE=CACHE, KEEL_VT_STATS=st)
    t = time.time(); p = subprocess.run(cmd, cwd=repo, capture_output=True, env=e); ms = int((time.time() - t) * 1000)
    out = p.stdout.decode("utf8", "replace"); err = p.stderr.decode("utf8", "replace")
    try: res = json.load(open(j))
    except Exception: res = None
    try: stats = json.loads(open(st).read().strip().split("\n")[-1])
    except Exception: stats = {}
    return {"exit": p.returncode, "ms": ms, "out": out, "err": err, "json": res, "stats": stats}

def verdicts(res):
    if res is None: return None
    v = {}
    for f in res.get("testResults", []):
        name = os.path.relpath(f["name"], repo) if os.path.isabs(f["name"]) else f["name"]
        v["FILE " + name] = f.get("status")
        for a in f.get("assertionResults", []):
            v[name + " > " + a["fullName"]] = a["status"]
    v["TOTALS"] = [res.get(k) for k in ("numTotalTests", "numPassedTests", "numFailedTests", "numPendingTests", "numTodoTests", "success")]
    return v

def failures(res):
    out = {}
    for f in (res or {}).get("testResults", []):
        for a in f.get("assertionResults", []):
            # JSON failureMessages carry the raw 10-frame stack. Frames inside node itself (runNextTicks / processTimers) come and
            # go with timer timing, on stock too, and push runner frames out of the 10: only frames in repo files are compared
            if a.get("failureMessages"): out[a["fullName"]] = normalize("test", shorten("\n".join(l for m in a["failureMessages"] for l in m.split("\n") if not NODE_INTERNAL.match(l))))
    return out

def dur(text):
    m = re.search(r"Duration\s+(\S+)\s+\((.*?)\)", ANSI.sub("", text)); return m.group(0) if m else None

def norm_out(text):
    # the JSON reporter prints where it wrote its report (a path this oracle chose per run)
    # Timing, not verdicts (those are compared from the JSON report): in a passing file Vitest lists a test ONLY when it
    # took over 300 ms; in a failed file it lists every test and adds the duration to the slow ones.
    text = shorten(ANSI.sub("", text)); out = []; failed = False
    for l in text.split("\n"):
        if "JSON report written to" in l: continue
        h = HEAD.match(l)
        if h: failed = h.group(1) != "✓"
        m = SLOW.match(l)
        if m:
            if not failed: continue
            l = m.group(1)
        out.append(l)
    return normalize("test", "\n".join(out))

def compare(a, b):
    """a = stock, b = keel"""
    d = {"verdicts": verdicts(a["json"]) == verdicts(b["json"]) and a["json"] is not None, "exit": a["exit"] == b["exit"],
         "failure_messages": failures(a["json"]) == failures(b["json"]),
         "stdout_norm": norm_out(a["out"]) == norm_out(b["out"]), "stderr_norm": norm_out(a["err"]) == norm_out(b["err"])}
    d["ok"] = all(d.values()); return d

def apply(files):
    for rel, content in files.items():
        p = os.path.join(repo, rel)
        if os.path.lexists(p): os.unlink(p)
        if content is not None:
            os.makedirs(os.path.dirname(p), exist_ok=True); open(p, "w", encoding="utf8").write(content)
def revert(files):
    for rel in files:
        p = os.path.join(repo, rel); src = os.path.join(pristine, rel)
        if os.path.lexists(p): os.unlink(p)
        if os.path.exists(src): shutil.copyfile(src, p)

tasks = json.load(open(tasksf))
mine = [t for i, t in enumerate(tasks) if i % nworkers == wid]
resf = "%s/results.%d.jsonl" % (outdir, wid); done = set()
for f in glob.glob("%s/results.*.jsonl" % outdir):   # resume: keys any worker has finished
    try:
        for l in open(f): done.add(json.loads(l)["key"])
    except Exception: pass
res = open(resf, "a")
for t in mine:
    apply(t["files"])
    try:
        for test in t["tests"]:
            key = t["id"] + "|" + test
            if key in done: continue
            tag = re.sub(r"[^A-Za-z0-9]+", "_", key)
            is_base = not t["files"]
            ref = None
            if is_base:
                rid = test.replace("/", "_").replace(".", "_")
                try:
                    path, code, wall = open("%s/%s.meta" % (refdir, rid)).read().split()
                    ref = {"exit": int(code), "ms": int(wall), "out": open("%s/%s.out" % (refdir, rid), errors="replace").read(), "err": open("%s/%s.err" % (refdir, rid), errors="replace").read(), "json": json.load(open("%s/%s.json" % (refdir, rid)))}
                except Exception: ref = None
            stock = ref or run("stock", test, tag + ".stock")
            k1 = run("keel", test, tag + ".keel1"); c1 = compare(stock, k1)
            rec = {"key": key, "task": t["id"], "test": test, "base": is_base, "stock_exit": stock["exit"], "stock_ms": stock["ms"], "stock_from_ref": ref is not None,
                   "stock_duration": dur(stock["out"]), "tests": len(verdicts(stock["json"]) or {}) - 2, "failed": (stock["json"] or {}).get("numFailedTests"),
                   "keel1": {"cmp": c1, "ms": k1["ms"], "stats": {k: k1["stats"].get(k) for k in ("hit", "miss", "bypass", "stored")}, "duration": dur(k1["out"])}}
            runs = [("keel1", k1, c1)]
            if is_base:
                k2 = run("keel", test, tag + ".keel2"); c2 = compare(stock, k2); runs.append(("keel2", k2, c2))
                rec["keel2"] = {"cmp": c2, "ms": k2["ms"], "stats": {k: k2["stats"].get(k) for k in ("hit", "miss", "bypass", "stored")}, "duration": dur(k2["out"])}
            if t.get("failing"):
                v = verdicts(k1["json"]) or {}
                want = [f for f in t["failing"] if f.split(" > ")[0] == test]
                rec["mutant_failing_expected"] = len(want); rec["mutant_failing_seen_by_keel"] = sum(1 for f in want if v.get(f) == "failed")
            if not all(c["ok"] for _, _, c in runs):
                # is stock equal to itself here? a second stock run tells a keel difference from a test that is not deterministic
                s2 = run("stock", test, tag + ".stock2"); rec["stock_vs_stock"] = compare(stock, s2)
            for name, r, c in runs:
                if not c["ok"]:
                    d = "%s/diff/%s.%s" % (outdir, tag, name); os.makedirs(d, exist_ok=True)
                    for n2, data in (("stock.out", stock["out"]), ("stock.err", stock["err"]), ("keel.out", r["out"]), ("keel.err", r["err"]),
                                     ("stock.out.norm", norm_out(stock["out"])), ("keel.out.norm", norm_out(r["out"])),
                                     ("stock.err.norm", norm_out(stock["err"])), ("keel.err.norm", norm_out(r["err"]))):
                        open(d + "/" + n2, "w").write(data)
                    json.dump({"stock": verdicts(stock["json"]), "keel": verdicts(r["json"])}, open(d + "/verdicts.json", "w"))
            res.write(json.dumps(rec) + "\n"); res.flush()
    finally:
        revert(t["files"])
