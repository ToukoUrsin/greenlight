#!/usr/bin/env python3
"""demo_clones.py: N isolated microVM clones, each runs a REAL command with its own input:  node -e 'console.log(i*i, pid, ...)'.
Runs ON the celld sandbox. Every clone is a fresh copy-on-write copy of the same booted VM snapshot (own kernel, own RAM,
own disk overlay), is used for exactly one command and thrown away. The outputs are checked: clone i must print i*i.
usage: python3 demo_clones.py [n=1000] [conc=32] [backing=hugetlb|thp|4k] [template=bench]"""
import concurrent.futures as cf, http.client, json, os, statistics, sys, threading, time
T = open(os.path.expanduser("~/.keel-token")).read().strip()
if len(sys.argv) > 2 and sys.argv[1] == "--one":   # one typed command in a fresh clone: output, then where the time went
    import base64
    cmd = base64.b64decode(sys.argv[2]).decode(); t = time.time()
    c = http.client.HTTPConnection("127.0.0.1", 7070, timeout=300); c.request("POST", "/run", json.dumps({"template": os.environ.get("TPL", "bench"), "cmd": cmd, "timeout": 120}), {"Authorization": "Bearer " + T})
    r = json.loads(c.getresponse().read()); e = (time.time() - t) * 1e3; tm = r.get("timings") or {}
    sys.stdout.write(r.get("stdout", "")); sys.stdout.write(r.get("stderr", ""))
    if r.get("error"): print("error:", r["error"])
    print("   [fresh clone: %.0f ms total = restore %s ms + command %s ms | exit %s | %.1f MB written | memory backing %s]" % (e, tm.get("restore_ms"), tm.get("job_ms"), r.get("exit"), (r.get("pages_dirtied") or 0) * 4 / 1024, r.get("backing")))
    sys.exit(0)
n = int(sys.argv[1]) if len(sys.argv) > 1 else 1000; conc = int(sys.argv[2]) if len(sys.argv) > 2 else 32
backing = sys.argv[3] if len(sys.argv) > 3 else "hugetlb"; tpl = sys.argv[4] if len(sys.argv) > 4 else "bench"
# template "nodez" = a node process that is ALREADY RUNNING when the snapshot is taken (the thing node cannot do itself: fork a
# loaded process); a clone gets one line of JS, evaluates it, answers. Built here if it is missing (once, ~3 s).
NODEZ_INIT = """exec node -e 'process.stdout.write("KEEL_READY\\n"); require("readline").createInterface({input: process.stdin}).on("line", async l => { let c = 0; try { const v = await eval(l); if (v !== undefined) console.log(typeof v === "string" ? v : JSON.stringify(v)); } catch (e) { console.log(String(e)); c = 1; } process.stdout.write("\\nKEEL_DONE " + c + "\\n"); })'"""
def api(method, path, body=None):
    c = http.client.HTTPConnection("127.0.0.1", 7070, timeout=300); c.request(method, path, json.dumps(body) if body is not None else None, {"Authorization": "Bearer " + T}); return json.loads(c.getresponse().read())
if tpl == "nodez" and "nodez" not in api("GET", "/templates"):
    r = api("POST", "/template", {"name": "nodez", "mem_mib": 512, "vcpus": 1, "init": NODEZ_INIT, "ready_timeout": 60, "settle_ms": 300})
    if r.get("error"): print("nodez template failed:", r["error"][:300]); sys.exit(1)
local = threading.local(); retried = [0]; injected = [0]; FAULT = int(os.environ.get("DEMO_FAULT_EVERY", "0"))
def call(body):
    for attempt in (0, 1):
        try:
            c = getattr(local, "c", None)
            if c is None: c = local.c = http.client.HTTPConnection("127.0.0.1", 7070, timeout=300)
            c.request("POST", "/run", json.dumps(body), {"Authorization": "Bearer " + T}); return json.loads(c.getresponse().read())
        except Exception:
            local.c = None
            if attempt: raise
def avail(): return {l.split(":")[0]: int(l.split()[1]) for l in open("/proc/meminfo")}["MemAvailable"] / 1048576
def one(i):
    js = "console.log(JSON.stringify({i:%d,sq:%d*%d,pid:process.pid,boot:require('fs').readFileSync('/proc/sys/kernel/random/boot_id','utf8').trim()}))" % (i, i, i)
    body = {"template": tpl, "message": js, "backing": backing, "timeout": 120, "pool": False} if tpl == "nodez" else {"template": tpl, "cmd": "node -e " + json.dumps(js), "backing": backing, "timeout": 120}
    t = time.time()
    if FAULT and i and i % FAULT == 0: injected[0] += 1; r = call(dict(body, template="no-such-template-fault-%d" % i))   # DEMO_FAULT_EVERY=k: the first try of every k-th clone gets a celld error
    else: r = call(body)
    if r.get("error") and not r.get("stdout"): retried[0] += 1; r = call(body)   # celld could not reach the new VM (seen ~1 in 1000 at 32 at a time): once more, counted
    e = (time.time() - t) * 1e3
    try: o = json.loads([l for l in r.get("stdout", "").split("\n") if l.startswith("{")][-1])
    except Exception: o = {}
    return {"ms": e, "ok": o.get("sq") == i * i and o.get("i") == i, "pages": r.get("pages_dirtied") or 0, "backing": r.get("backing"), "job": (r.get("timings") or {}).get("job_ms"), "err": None if o else (r.get("error") or r.get("stderr") or r.get("stdout") or "no output")[:200]}
w = one(0)   # one warm-up call (the first call after a restart/fork pays for lazy disk blocks and builds the huge-page copy)
if w["backing"] != backing:
    for _ in range(40):
        w = one(0)
        if w["backing"] == backing: break
        time.sleep(1)
base = avail(); low = [base]; stop = [False]
def mem():
    while not stop[0]: low.append(avail()); time.sleep(0.05)
th = threading.Thread(target=mem); th.start(); t = time.time(); done = [0]
def run(i):
    r = one(i); done[0] += 1
    if done[0] % 100 == 0: print("  %4d clones done, %.1f s" % (done[0], time.time() - t), flush=True)
    return r
with cf.ThreadPoolExecutor(conc) as ex: rs = list(ex.map(run, range(1, n + 1)))
wall = time.time() - t; stop[0] = True; th.join()
ms = sorted(r["ms"] for r in rs); ok = sum(1 for r in rs if r["ok"]); pages = statistics.median(r["pages"] for r in rs)
out = {"clones": n, "correct_outputs": ok, "concurrent": conc, "backing": {b: sum(1 for r in rs if r["backing"] == b) for b in set(r["backing"] for r in rs)}, "wall_s": round(wall, 2), "clones_per_s": round(n / wall, 1),
       "p50_ms": round(ms[len(ms) // 2], 1), "p95_ms": round(ms[int(len(ms) * 0.95)], 1), "in_guest_node_p50_ms": round(statistics.median(r["job"] or 0 for r in rs), 1),
       "ram_per_clone_mb_p50": round(pages * 4 / 1024, 1),
       "ram_per_clone_mb_p50_by_backing": {b: round(statistics.median(r["pages"] for r in rs if r["backing"] == b) * 4 / 1024, 1) for b in set(r["backing"] for r in rs) if b}, "peak_extra_ram_gb_all_clones": round(base - min(low), 2), "errors": [r["err"] for r in rs if not r["ok"]][:3], "retried": retried[0], "faults_injected": injected[0]}
out["template"] = tpl
print(json.dumps(out)); json.dump(out, open(os.path.expanduser("~/keel/demo-clones-last-%s.json" % tpl), "w"))
