#!/usr/bin/env python3
"""tsc-density.py: typecheck calls per second per GB, memory clones vs a pool of in-process drivers. Runs ON the celld sandbox.
Needs ~/warm (copy of keel/warm) and ~/fc/keel-guest-warm.ext4 (substrate/warm-hugetlb.sh builds both). Body-only edits only.
Clone variants = the same warm tsc driver started with different V8 settings before the snapshot (fewer pages written per call):
  base      node --max-old-space-size=3072 (what warm runs)
  gc        + 3 full GCs right before KEEL_READY (no old garbage left to sweep or mark in the clone)
  gc1t      gc + --single-threaded-gc
  semi1     gc1t + --max-semi-space-size=1   (young generation stays in ~2 MB that is written over and over)
  semi64    gc1t + --min/--max-semi-space-size=64 (no scavenge during a call, every allocation lands on a fresh page)
  nomark    semi1 + --no-incremental-marking --no-memory-reducer --no-compact
Per variant: 10 calls one at a time (e2e p50, pages dirtied p50), then 64 calls 32 at a time (calls/s, peak extra RAM).
usage: python3 tsc-density.py [variants=base,gc,gc1t,semi1,semi64,nomark] [--procs 4] -> ~/keel/tsc-density.json"""
import concurrent.futures as cf, http.client, json, os, statistics, subprocess, sys, threading, time, urllib.request
T = open(os.path.expanduser("~/.keel-token")).read().strip(); W = os.path.expanduser("~/warm"); OUT = os.path.expanduser("~/keel/tsc-density.json")
want = (sys.argv[1] if len(sys.argv) > 1 and not sys.argv[1].startswith("--") else "base,gc,gc1t,semi1,semi64,nomark").split(",")
NPROC = int(sys.argv[sys.argv.index("--procs") + 1]) if "--procs" in sys.argv else 4
REPO = "/home/user/excalidraw"
WRAP = 'const w=process.stdout.write.bind(process.stdout);process.stdout.write=(c,...a)=>{if(String(c).startsWith("KEEL_READY")){for(let i=0;i<3;i++)gc();setTimeout(()=>w(c,...a),2000);return true}return w(c,...a)};process.argv=[process.argv[0],"/warm/tsc_driver.js","--stdio"];require("/warm/tsc_driver.js")'
G1 = "--single-threaded-gc"
FLAGS = {"base": None, "gc": "", "gc1t": G1, "semi1": G1 + " --max-semi-space-size=1", "semi64": G1 + " --min-semi-space-size=64 --max-semi-space-size=64",
         "nomark": G1 + " --max-semi-space-size=1 --no-incremental-marking --no-memory-reducer --no-compact"}
def init(v):
    if FLAGS[v] is None: return "cd %s && REPO=%s exec node --max-old-space-size=3072 /warm/tsc_driver.js --stdio" % (REPO, REPO)
    return "cd %s && REPO=%s exec node --max-old-space-size=3072 --expose-gc %s -e '%s'" % (REPO, REPO, FLAGS[v], WRAP)
def call(method, path, body=None, timeout=900):
    c = http.client.HTTPConnection("127.0.0.1", 7070, timeout=timeout)
    c.request(method, path, json.dumps(body) if body is not None else None, {"Authorization": "Bearer " + T}); return json.loads(c.getresponse().read())
def avail(): return {l.split(":")[0]: int(l.split()[1]) for l in open("/proc/meminfo")}["MemAvailable"] / 1048576
ids = sorted(os.listdir(W + "/mutants-body")); deltas = [json.load(open("%s/mutants-body/%s/delta.json" % (W, i))) for i in ids]
def one(tpl, k, backing=None):
    d = deltas[k % len(deltas)]; t = time.time()
    r = call("POST", "/run", {"template": tpl, "files": d, "message": json.dumps({"paths": list(d)}), "timeout": 600, "pool": False, "backing": backing})
    e = (time.time() - t) * 1e3; line = [l for l in r.get("stdout", "").split("\n") if l.startswith("{")]
    w = json.loads(line[0]) if line else {}
    return {"e2e": e, "pages": r.get("pages_dirtied") or 0, "exit": w.get("exit"), "check_ms": (w.get("detail") or {}).get("check_ms"), "backing": r.get("backing")}
def bench(tpl, backing=None, conc=32, n=64):
    seq = [one(tpl, k, backing) for k in range(10)]
    base = avail(); low = [base]; stop = [False]
    def mem():
        while not stop[0]: low.append(avail()); time.sleep(0.1)
    th = threading.Thread(target=mem); th.start(); t = time.time()
    with cf.ThreadPoolExecutor(conc) as ex: par = list(ex.map(lambda k: one(tpl, k, backing), range(n)))
    wall = time.time() - t; stop[0] = True; th.join()
    return {"seq_e2e_p50_ms": round(statistics.median(x["e2e"] for x in seq)), "seq_check_p50_ms": statistics.median(x["check_ms"] or 0 for x in seq),
            "pages_dirtied_p50": int(statistics.median(x["pages"] for x in seq)), "mb_per_clone": round(statistics.median(x["pages"] for x in seq) * 4 / 1024),
            "exits": sorted(set(str(x["exit"]) for x in seq + par)), "backings": sorted(set(str(x["backing"]) for x in seq + par)),
            "conc": conc, "calls": n, "calls_per_s": round(n / wall, 2), "par_e2e_p50_ms": round(statistics.median(x["e2e"] for x in par)), "peak_extra_gb": round(base - min(low), 2)}
res = json.load(open(OUT)) if os.path.exists(OUT) else {}
for v in want:
    if v == "procs": continue
    name = "td-" + v; t = time.time()
    r = call("POST", "/template", {"name": name, "image": os.path.expanduser("~/fc/keel-guest-warm.ext4"), "mem_mib": 4096, "vcpus": 2, "ready_timeout": 400, "init": init(v)})
    if r.get("error"): res[v] = {"error": r["error"][:400]}; print(v, res[v], flush=True); continue
    for i in range(90):   # wait for the shared hugepage (thp) copy
        if call("POST", "/run", {"template": name, "cmd": "true"}).get("backing") == "thp": break
        time.sleep(1)
    row = {"init_flags": FLAGS[v], "ready_s": round(r.get("ready_ms", 0) / 1e3, 1), "template_gb": 4.0} | bench(name)
    row["calls_per_s_per_gb"] = round(row["calls_per_s"] / (row["template_gb"] + row["peak_extra_gb"]), 3)
    res[v] = row; print(v, json.dumps(row), flush=True); json.dump(res, open(OUT, "w"), indent=1)
    if "--hugetlb" in sys.argv:
        call("POST", "/backing", {"template": name, "backing": "hugetlb"})
        h = bench(name, "hugetlb"); h["calls_per_s_per_gb"] = round(h["calls_per_s"] / (4.0 + h["peak_extra_gb"]), 3)
        res[v + "+hugetlb"] = h; print(v + "+hugetlb", json.dumps(h), flush=True); json.dump(res, open(OUT, "w"), indent=1)
    call("DELETE", "/template/" + name)
if "procs" in want or "--procs" in sys.argv:
    # pool of in-process drivers: NPROC x warm/tsc_driver.js (HTTP), each serves one call at a time and restores after it
    ps = [subprocess.Popen(["node", "--max-old-space-size=3072", W + "/tsc_driver.js"], cwd=os.path.expanduser("~/excalidraw"), env=dict(os.environ, PORT=str(7711 + i), REPO=os.path.expanduser("~/excalidraw")),
                           stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL) for i in range(NPROC)]
    def post(port, path, body):
        return json.loads(urllib.request.urlopen(urllib.request.Request("http://127.0.0.1:%d%s" % (port, path), data=json.dumps(body).encode()), timeout=900).read())
    try:
        t0 = time.time()
        for i in range(NPROC):
            while True:
                try: urllib.request.urlopen("http://127.0.0.1:%d/" % (7711 + i), timeout=5).read(); break
                except Exception: time.sleep(1)
        ready = time.time() - t0
        def rss(): return sum(int([l for l in open("/proc/%d/status" % p.pid) if l.startswith("VmRSS")][0].split()[1]) for p in ps) / 1048576
        rss0 = rss(); lat = []
        def worker(i):
            for k in range(16):
                t = time.time(); post(7711 + i, "/check", {"delta": deltas[(i * 7 + k) % len(deltas)]}); lat.append((time.time() - t) * 1e3); post(7711 + i, "/restore", {})
        t = time.time()
        with cf.ThreadPoolExecutor(NPROC) as ex: list(ex.map(worker, range(NPROC)))
        wall = time.time() - t; r1 = rss()
        res["in-process pool x%d" % NPROC] = {"ready_s": round(ready, 1), "calls": NPROC * 16, "calls_per_s": round(NPROC * 16 / wall, 2), "check_p50_ms": round(statistics.median(lat)), "rss_gb_after_warmup": round(rss0, 2),
                                             "rss_gb_after_calls": round(r1, 2), "calls_per_s_per_gb": round(NPROC * 16 / wall / r1, 3), "note": "each call is followed by /restore (counted in calls/s, not in check_p50)"}
        print("procs", json.dumps(res["in-process pool x%d" % NPROC]), flush=True)
    finally:
        for p in ps: p.kill()
json.dump(res, open(OUT, "w"), indent=1); print("wrote", OUT)
