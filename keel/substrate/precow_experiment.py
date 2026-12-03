#!/usr/bin/env python3
"""precow experiment: how much of the first-touch cost disappears if the host makes a clone's pages private BEFORE the
guest touches them? 1) learn the write set of a job from a clone that ran it (pagemap of the Firecracker process),
2) restore a fresh clone paused, write those pages onto themselves through /proc/pid/mem (host-side copy-on-write, a
first-level fault), 3) resume and run the same job. Compare job_ms with a normal clone."""
import json, os, struct, sys, time
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import celld
celld.TOKEN = "x"; celld.CLONE_DIR = celld.ROOT + "/exp-clones"; celld.huge_setup(); celld.load_templates()
os.makedirs(celld.CLONE_DIR, exist_ok=True)
tpl = celld.templates[sys.argv[1] if len(sys.argv) > 1 else "bench"]
job = {"cmd": sys.argv[2] if len(sys.argv) > 2 else "dd if=/dev/zero of=/dev/shm/x bs=1M count=64 2>/dev/null", "timeout": 120}
HUGE = "--no-huge" not in sys.argv
if HUGE:
    while not celld.live_mem(tpl): time.sleep(0.1)

def mem_range(cell):
    for line in open("/proc/%d/maps" % cell.proc.pid):
        if line.rstrip().endswith(cell.mem):
            a, b = line.split()[0].split("-"); return int(a, 16), int(b, 16)
def private_pages(cell):
    a, b = mem_range(cell); n = (b - a) // 4096
    with open("/proc/%d/pagemap" % cell.proc.pid, "rb") as f:
        f.seek(a // 4096 * 8); raw = f.read(n * 8)
    out = []
    for i, (e,) in enumerate(struct.iter_unpack("<Q", raw)):
        if (e >> 63) & 1 and not (e >> 61) & 1: out.append(i)   # present and not file-backed = private copy
    return out
def runs(pages):
    out = []; s = p = None
    for x in pages:
        if s is None: s = p = x
        elif x == p + 1: p = x
        else: out.append((s, p - s + 1)); s = p = x
    if s is not None: out.append((s, p - s + 1))
    return out
def precow(cell, rs):
    a, _ = mem_range(cell); src = os.open(tpl["mem"], os.O_RDONLY); dst = os.open("/proc/%d/mem" % cell.proc.pid, os.O_RDWR)
    try:
        for s, n in rs: os.pwrite(dst, os.pread(src, n * 4096, s * 4096), a + s * 4096)
    finally: os.close(src); os.close(dst)

def one(mode, rs=None):
    c = celld.Cell(); c.wait_api(); t0 = time.perf_counter(); c.load(tpl, resume=False, huge=HUGE); t1 = time.perf_counter()
    if rs: precow(c, rs)
    t2 = time.perf_counter(); c.resume(); r = celld.run_job(c, job); t3 = time.perf_counter()
    d, t = c.pages(); pp = private_pages(c) if mode == "learn" else None
    c.destroy()
    return {"mode": mode, "load_ms": round((t1 - t0) * 1e3, 1), "precow_ms": round((t2 - t1) * 1e3, 1), "connect_ms": round(r["_connect_ms"], 1), "job_ms": round(r["_job_ms"], 1),
            "total_ms": round((t3 - t0) * 1e3, 1), "pages_dirtied": d, "exit": r["exit"]}, pp
r, pp = one("learn"); rs = runs(pp); print(json.dumps(r), "write set:", len(pp), "pages in", len(rs), "runs", flush=True)
for i in range(3):
    print(json.dumps(one("normal")[0]), flush=True)
    print(json.dumps(one("precow", rs)[0]), flush=True)
