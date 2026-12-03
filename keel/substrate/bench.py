#!/usr/bin/env python3
"""celld benchmark, runs ON the sandbox next to celld. Every number is measured here; nothing is hard-coded.
usage: python3 bench.py [--quick] [--out results.json]"""
import concurrent.futures as cf, http.client, json, os, statistics, subprocess, sys, time

TOKEN = open(os.path.expanduser("~/.keel-token")).read().strip()
PORT = int(os.environ.get("CELLD_PORT", "7070"))
QUICK = "--quick" in sys.argv
OUT = sys.argv[sys.argv.index("--out") + 1] if "--out" in sys.argv else os.path.expanduser("~/keel/bench-results.json")
REPO = os.path.expanduser("~/excalidraw")
import threading
_tl = threading.local()

def call(method, path, body=None, timeout=600):
    c = getattr(_tl, "c", None)
    if c is None: c = _tl.c = http.client.HTTPConnection("127.0.0.1", PORT, timeout=timeout)
    data = json.dumps(body) if body is not None else None
    try:
        c.request(method, path, data, {"Authorization": "Bearer " + TOKEN, "Content-Type": "application/json"})
        r = c.getresponse(); out = json.loads(r.read())
    except Exception:
        _tl.c = None; raise
    if isinstance(out, dict) and out.get("error"): raise RuntimeError(out["error"])
    return out

def pct(xs, p):
    xs = sorted(xs); return xs[min(len(xs) - 1, int(round(p / 100 * (len(xs) - 1))))]
def summ(xs): return {"n": len(xs), "p50": round(pct(xs, 50), 2), "p99": round(pct(xs, 99), 2), "min": round(min(xs), 2), "max": round(max(xs), 2)}
def med(xs): xs = [x for x in xs if x is not None]; return round(statistics.median(xs), 1) if xs else None

def run_series(template, cmd, n, pool, wait_pool=None, huge=True, backing=None):
    wall, total, restore, connect, job, dirt, touch, before, hm, src = [], [], [], [], [], [], [], [], [], {}
    for i in range(n):
        if wait_pool: call("POST", "/pool", {"template": template, "size": wait_pool["size"], "prefault": wait_pool.get("prefault"), "wait": True})
        t = time.perf_counter(); r = call("POST", "/run", {"template": template, "cmd": cmd, "pool": pool, "huge": huge, "backing": backing}); w = (time.perf_counter() - t) * 1e3
        assert r["exit"] == 0, r
        tm = r["timings"]; wall.append(w); total.append(tm["total_ms"]); restore.append(tm["restore_ms"]); connect.append(tm["connect_ms"]); job.append(tm["job_ms"])
        hm.append(r.get("huge_maps", 0)); dirt.append(r["pages_dirtied"]); touch.append(r["pages_touched"]); before.append(r.get("pages_dirtied_before_job", 0)); src[tm["source"]] = src.get(tm["source"], 0) + 1
    return {"client_wall_ms": summ(wall), "total_ms": summ(total), "restore_ms": summ(restore), "connect_ms": summ(connect), "job_ms": summ(job),
            "pages_dirtied_p50": med(dirt), "pages_touched_p50": med(touch), "huge_maps_p50": med(hm), "pages_dirtied_before_job_p50": med(before),
            "pages_dirtied_by_job_p50": med([d - b for d, b in zip(dirt, before)]), "source": src}

def native(cmd, n):
    xs = []
    for i in range(n):
        t = time.perf_counter(); subprocess.run(["sh", "-c", cmd], cwd=REPO, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, check=True); xs.append((time.perf_counter() - t) * 1e3)
    return summ(xs)

def meminfo():
    return {l.split(":")[0]: int(l.split()[1]) for l in open("/proc/meminfo")}

res = {"host": {"nproc": os.cpu_count(), "mem_total_mb": meminfo()["MemTotal"] // 1024, "kernel": os.uname().release, "quick": QUICK,
                "cpu": [l.split(":", 1)[1].strip() for l in open("/proc/cpuinfo") if l.startswith("model name")][0] + " fam %s model %s" % tuple([l.split(":", 1)[1].strip() for l in open("/proc/cpuinfo") if l.startswith(k)][0] for k in ("cpu family", "model\t"))}}
N = 30 if QUICK else 200
CMDS = {"true": "true", "node -e 1": "node -e 1", "tsc --version": "node_modules/.bin/tsc --version"}

# ---- templates ----
t = time.perf_counter()
tpl = call("POST", "/template", {"name": "bench", "mem_mib": 1024, "vcpus": 1, "prewarm": list(CMDS.values()) * 2})
res["template_bench"] = {k: tpl.get(k) for k in ("mem_mib", "vcpus", "boot_ms", "ready_ms", "snapshot_ms", "mem_bytes", "prewarm")} | {"build_wall_ms": round((time.perf_counter() - t) * 1e3)}
cold = call("POST", "/template", {"name": "bench-coldcache", "mem_mib": 1024, "vcpus": 1})
print("templates built", json.dumps(res["template_bench"]), flush=True)

# ---- per command: native fork+exec vs clone (cold / pool / prefaulted pool) ----
res["cmds"] = {}
for label, cmd in CMDS.items():
    n = N if label == "true" else max(20, N // 4)
    e = {"native_fork_exec_ms": native(cmd, n)}
    call("POST", "/pool", {"template": "bench", "size": 0, "reset": True, "procs": 0})
    e["clone_cold"] = run_series("bench", cmd, n, False)
    e["clone_cold_no_hugepages"] = run_series("bench", cmd, max(20, n // 2), False, huge=False)
    try: e["clone_cold_hugetlb"] = run_series("bench", cmd, max(20, n // 2), False, backing="hugetlb")
    except Exception as ex: e["clone_cold_hugetlb_error"] = str(ex)[:300]
    e["clone_cold_guestcache_cold"] = run_series("bench-coldcache", cmd, max(10, n // 4), False)
    e["clone_pool_paused"] = run_series("bench", cmd, max(20, n // 2), True, {"size": 4})
    e["clone_pool_prefault_true"] = run_series("bench", cmd, max(20, n // 2), True, {"size": 4, "prefault": True})
    call("POST", "/pool", {"template": "bench", "size": 0, "reset": True})
    if label != "true":
        e["clone_pool_prefault_same_cmd"] = run_series("bench", cmd, max(20, n // 2), True, {"size": 4, "prefault": cmd})
        call("POST", "/pool", {"template": "bench", "size": 0, "reset": True})
    res["cmds"][label] = e
    print(label, json.dumps(e), flush=True)
call("POST", "/pool", {"procs": 8, "wait": True})
res["cmds"]["true"]["clone_procpool"] = run_series("bench", "true", N // 2, True)
call("POST", "/pool", {"procs": 0})

# ---- clones per second (cold path, concurrent callers) ----
res["throughput"] = []
def cpu_j():
    f = open("/proc/stat").readline().split(); return {"user": int(f[1]), "sys": int(f[3]), "idle": int(f[4]), "guest": int(f[9])}
for mode, conc in ([("cold", 1), ("cold", 16), ("pool_prefault", 16)] if QUICK else [("cold", 1), ("cold", 4), ("cold", 8), ("cold", 16), ("cold", 32), ("cold", 64), ("cold_no_hugepages", 1), ("cold_no_hugepages", 16), ("cold_hugetlb", 1), ("cold_hugetlb", 4), ("cold_hugetlb", 16), ("pool_prefault", 16), ("pool_prefault", 64)]):
    total = 100 if QUICK else max(200, conc * 25)
    if mode == "pool_prefault": call("POST", "/pool", {"template": "bench", "size": total, "prefault": True, "wait": True, "wait_s": 300})
    def one(_):
        r = call("POST", "/run", {"template": "bench", "cmd": "true", "pool": mode == "pool_prefault", "huge": mode != "cold_no_hugepages", "backing": "hugetlb" if mode == "cold_hugetlb" else None}); return r["timings"]["total_ms"]
    c0 = cpu_j(); t = time.perf_counter()
    try:
        with cf.ThreadPoolExecutor(conc) as ex: lat = list(ex.map(one, range(total)))
    except Exception as ex_:
        res["throughput"].append({"mode": mode, "concurrency": conc, "error": str(ex_)[:300]}); print("throughput error", mode, conc, ex_, flush=True); continue
    dt = time.perf_counter() - t; c1 = cpu_j()
    row = {"mode": mode, "concurrency": conc, "calls": total, "clones_per_s": round(total / dt, 1), "total_ms": summ(lat),
           "cores_busy": {k: round((c1[k] - c0[k]) / dt / 100, 1) for k in c0}}
    res["throughput"].append(row); print("throughput", json.dumps(row), flush=True)
    if mode == "pool_prefault": call("POST", "/pool", {"template": "bench", "size": 0, "reset": True}); time.sleep(1)

# ---- max live clones on this sandbox (restored, paused, each its own Firecracker process) ----
res["max_live"] = []
time.sleep(1.0)
for target in ([200] if QUICK else [250, 500, 1000, 2000, 3000, 4000]):
    m0 = meminfo(); t = time.perf_counter()
    try: st = call("POST", "/pool", {"template": "bench", "size": target, "wait": True, "wait_s": 300})
    except Exception as ex:
        res["max_live"].append({"target": target, "error": str(ex)}); break
    dt = time.perf_counter() - t; m1 = meminfo(); have = st["pool"].get("bench", 0)
    row = {"target": target, "live": have, "fill_s": round(dt, 2), "mem_available_mb": m1["MemAvailable"] // 1024,
           "pagetables_mb": m1["PageTables"] // 1024, "anon_mb": m1["AnonPages"] // 1024}
    res["max_live"].append(row); print("max_live", json.dumps(row), flush=True)
    if have < target or m1["MemAvailable"] < 4 * 1024 * 1024: break
if res["max_live"] and "live" in res["max_live"][-1]:
    last = res["max_live"][-1]; first_avail = res["max_live"][0]
    r = run_series("bench", "true", 20, True)   # prove the parked clones still serve jobs
    res["max_live_job_check"] = r
m_before = meminfo()["MemAvailable"]; st = call("GET", "/stats"); live = st["live_cells"]
call("POST", "/pool", {"template": "bench", "size": 0, "reset": True})
time.sleep(3.0); m_after = meminfo()["MemAvailable"]
res["ram_per_parked_clone_mb"] = round((m_after - m_before) / 1024 / max(1, live), 2); res["ram_per_parked_clone_n"] = live
print("ram per parked clone MB", res["ram_per_parked_clone_mb"], "over", live, flush=True)

# ---- identity: what is the same / different between two clones ----
idc = "date +%s.%N; head -c 8 /dev/urandom | od -An -tx1; cat /proc/sys/kernel/random/boot_id; node -e 'console.log(Math.random(), require(\"crypto\").randomBytes(4).toString(\"hex\"), process.pid)'; hostname; cat /proc/uptime; cat /etc/machine-id 2>/dev/null"
res["identity"] = [call("POST", "/run", {"template": "bench", "cmd": idc, "pool": False})["stdout"].split("\n") for _ in range(2)]
res["identity"].append("host time: %f" % time.time())
json.dump(res, open(OUT, "w"), indent=1)
print("wrote", OUT)
