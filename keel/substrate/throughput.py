#!/usr/bin/env python3
"""throughput.py: clones per second on this sandbox for a fixed time. usage: throughput.py [--secs 15] [--conc 8] [--template bench] [--warm N]
Prints one JSON line. Used by fanout.sh on the parent and on every fork at the same time."""
import concurrent.futures as cf, http.client, json, os, sys, threading, time
def arg(k, d): return type(d)(sys.argv[sys.argv.index(k) + 1]) if k in sys.argv else d
SECS, CONC, TPL, WARM = arg("--secs", 15.0), arg("--conc", 8), arg("--template", "bench"), arg("--warm", 0)
TOKEN = open(os.path.expanduser("~/.keel-token")).read().strip(); tl = threading.local()
def call(body):
    c = getattr(tl, "c", None)
    if c is None: c = tl.c = http.client.HTTPConnection("127.0.0.1", int(os.environ.get("CELLD_PORT", "7070")), timeout=300)
    c.request("POST", "/run", json.dumps(body), {"Authorization": "Bearer " + TOKEN}); return json.loads(c.getresponse().read())
t = time.perf_counter(); errs = []
for i in range(WARM):
    r = call({"template": TPL, "cmd": "true", "pool": False})
    if r.get("exit") != 0: errs.append(json.dumps(r)[:300]); break
warm_s = time.perf_counter() - t
end = time.perf_counter() + SECS
def worker(_):
    n = 0; lat = []
    while time.perf_counter() < end:
        try: r = call({"template": TPL, "cmd": "true", "pool": False})
        except Exception as e: r = {"error": repr(e)}; tl.c = None
        if r.get("exit") == 0: n += 1; lat.append(r["timings"]["total_ms"])
        else: errs.append(json.dumps(r)[:300]); time.sleep(0.05)
    return n, lat
t = time.perf_counter()
with cf.ThreadPoolExecutor(CONC) as ex: rs = list(ex.map(worker, range(CONC)))
dt = time.perf_counter() - t; n = sum(r[0] for r in rs); lat = sorted(x for r in rs for x in r[1])
check = None
if "--check" in sys.argv:   # correctness on this host: real programs in a clone + CPU flags the guest was booted with that this host lacks
    hf = set([l.split(":", 1)[1].split() for l in open("/proc/cpuinfo") if l.startswith("flags")][0])
    try:
        a = call({"template": TPL, "cmd": "node -e 'console.log(6*7)' && node_modules/.bin/tsc --version && grep -m1 ^flags /proc/cpuinfo", "pool": False})
        gf = set(a.get("stdout", "").split("flags")[-1].replace(":", " ").split()) if a.get("exit") == 0 else set()
        check = {"exit": a.get("exit"), "stdout_head": a.get("stdout", "")[:40], "error": a.get("error"), "guest_flags_n": len(gf), "host_flags_n": len(hf), "guest_flags_missing_on_this_host": sorted(gf - hf)}
    except Exception as e: check = {"error": repr(e)}
cpu = "fam %s model %s" % tuple([l.split(":", 1)[1].strip() for l in open("/proc/cpuinfo") if l.startswith(k)][0] for k in ("cpu family", "model\t"))
print(json.dumps({"host": os.uname().nodename, "cpu_model": cpu, "conc": CONC, "secs": round(dt, 2), "calls": n, "clones_per_s": round(n / dt, 1),
                  "p50_ms": round(lat[len(lat) // 2], 1) if lat else None, "warm_calls": WARM, "warm_s": round(warm_s, 2), "errors": len(errs), "first_error": errs[0] if errs else None, "check": check}))
