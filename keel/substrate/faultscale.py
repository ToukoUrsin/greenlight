#!/usr/bin/env python3
"""faultscale.py: does first-touch of clone memory scale with parallel clones on this sandbox?
Each clone writes MB of fresh memory (dd to /dev/shm in the guest = that many dirtied 4 KiB pages). We run 1..N clones
at once and report pages/s summed over clones. Baseline: the same dd on the sandbox itself (first-level faults).
usage: python3 faultscale.py [MB=64]   (needs celld + template "bench")"""
import concurrent.futures as cf, http.client, json, os, subprocess, sys, time
MB = int(sys.argv[1]) if len(sys.argv) > 1 else 64
HUGE = "--no-huge" not in sys.argv; READ = "--read" in sys.argv   # --read: only read guest page cache (node binary), no writes
BACKING = "hugetlb" if "--hugetlb" in sys.argv else None           # --hugetlb: template memory on hugetlbfs (2 MiB copy per written region)
TOKEN = open(os.path.expanduser("~/.keel-token")).read().strip()
def call(body):
    c = http.client.HTTPConnection("127.0.0.1", int(os.environ.get("CELLD_PORT", "7070")), timeout=600)
    c.request("POST", "/run", json.dumps(body), {"Authorization": "Bearer " + TOKEN}); return json.loads(c.getresponse().read())
cmd = "cat /opt/node/bin/node > /dev/null" if READ else "dd if=/dev/zero of=/dev/shm/x bs=1M count=%d 2>/dev/null" % MB
out = {"mb_per_clone": MB, "huge": HUGE, "backing": BACKING or ("thp" if HUGE else "4k"), "mode": "read" if READ else "write", "clone": [], "native": []}
for n in (1, 2, 4, 8, 16):
    t = time.perf_counter()
    with cf.ThreadPoolExecutor(n) as ex: rs = list(ex.map(lambda _: call({"template": "bench", "cmd": cmd, "pool": False, "huge": HUGE, "backing": BACKING}), range(n)))
    dt = time.perf_counter() - t; pages = sum(r["pages_touched" if READ else "pages_dirtied"] for r in rs); job = sorted(r["timings"]["job_ms"] for r in rs)[n // 2]
    row = {"parallel": n, "wall_s": round(dt, 3), "pages_total": pages, "huge_maps": sum(r.get("huge_maps", 0) for r in rs), "pages_per_s": round(pages / dt), "us_per_page_per_clone": round(job * 1e3 / (pages / n), 2), "job_ms_p50": round(job, 1)}
    out["clone"].append(row); print("clone ", json.dumps(row), flush=True)
for n in (() if READ or BACKING or not HUGE else (1, 2, 4, 8, 16)):
    t = time.perf_counter()
    ps = [subprocess.Popen("dd if=/dev/zero of=/dev/shm/keel-fs-%d bs=1M count=%d 2>/dev/null" % (i, MB), shell=True) for i in range(n)]
    [p.wait() for p in ps]; dt = time.perf_counter() - t
    for i in range(n): os.unlink("/dev/shm/keel-fs-%d" % i)
    row = {"parallel": n, "wall_s": round(dt, 3), "pages_per_s": round(n * MB * 256 / dt)}
    out["native"].append(row); print("native", json.dumps(row), flush=True)
json.dump(out, open(os.path.expanduser("~/keel/faultscale-%s-%s.json" % (out["mode"], out["backing"])), "w"), indent=1)
