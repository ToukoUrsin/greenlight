#!/usr/bin/env python3
"""nvn.py: the small celld benches of the nested-vs-native comparison. The same script, Firecracker binary, guest kernel, guest
image and template recipe run on a Boat sandbox (itself a VM: every first touch of clone memory is a NESTED page fault) and on
a bare-metal KVM host (one level of paging). Measures, per template memory backing (thp, hugetlb):
  true / node -e 1 / tsc --version in a fresh clone (sequential, no pool): end to end, restore, job, pages written
  first touch: dd of 8 MB and of 136 MB of fresh memory in a clone -> us per 4 KiB page (marginal = the difference), alone and in parallel
  the same dd on the host itself (no clone)
usage: python3 nvn.py [out.json] [n=30]   (needs celld up; builds template "nvb" and deletes it at the end)"""
import concurrent.futures as cf, hashlib, http.client, json, os, statistics, subprocess, sys, time
OUT = sys.argv[1] if len(sys.argv) > 1 else os.path.expanduser("~/keel/nvn-small.json"); N = int(sys.argv[2]) if len(sys.argv) > 2 else 30
T = open(os.path.expanduser("~/.keel-token")).read().strip(); PORT = int(os.environ.get("CELLD_PORT", "7070"))
FC = os.environ.get("CELLD_FC", os.path.expanduser("~/fc/fc")); KERNEL = os.environ.get("CELLD_KERNEL", os.path.expanduser("~/fc/vmlinux")); IMAGE = os.path.expanduser("~/fc/keel-guest-zyg.ext4")
def call(method, path, body=None):
    c = http.client.HTTPConnection("127.0.0.1", PORT, timeout=600); c.request(method, path, json.dumps(body) if body is not None else None, {"Authorization": "Bearer " + T}); return json.loads(c.getresponse().read())
def sh(c): return subprocess.run(c, shell=True, capture_output=True, text=True).stdout.strip()
def med(xs): return round(statistics.median(list(xs)), 2)
def sha(p):
    h = hashlib.sha256()
    with open(p, "rb") as f:
        for b in iter(lambda: f.read(1 << 22), b""): h.update(b)
    return h.hexdigest()[:16]
cpu = open("/proc/cpuinfo").read().split("\n"); flags = [l for l in cpu if l.startswith("flags")][0].split()
def ci(k): return [l.split(":", 1)[1].strip() for l in cpu if l.startswith(k)][0]
mi = {l.split(":")[0]: int(l.split()[1]) for l in open("/proc/meminfo")}
res = {"host": {"cpu": ci("model name"), "family": int(ci("cpu family")), "model": int(ci("model\t")), "nproc": os.cpu_count(), "mem_total_mb": mi["MemTotal"] // 1024, "kernel": os.uname().release,
                "virt": sh("systemd-detect-virt") or "none", "runs_inside_a_vm": "hypervisor" in flags, "host_has_la57": "la57" in flags, "host_has_pcid": "pcid" in flags,
                "firecracker": sh(FC + " --version | head -1"), "sha256_first16": {"firecracker": sha(FC), "guest_kernel": sha(KERNEL), "guest_image": sha(IMAGE)}, "loadavg1": round(os.getloadavg()[0], 2)},
       "measured_at": time.strftime("%Y-%m-%dT%H:%MZ", time.gmtime())}
print(json.dumps(res["host"]), flush=True)
CMDS = {"true": "true", "node -e 1": "node -e 1", "tsc --version": "node_modules/.bin/tsc --version"}
r = call("POST", "/template", {"name": "nvb", "image": IMAGE, "mem_mib": 1024, "vcpus": 1, "prewarm": list(CMDS.values()) * 2})
if r.get("error"): sys.exit("template: " + r["error"][:500])
res["template"] = {k: r.get(k) for k in ("mem_mib", "vcpus", "boot_ms", "ready_ms", "snapshot_ms", "boot_args")}
def run(cmd, backing): return call("POST", "/run", {"template": "nvb", "cmd": cmd, "pool": False, "backing": backing, "timeout": 120})
g = run("cat /proc/cmdline; grep -m1 ^flags /proc/cpuinfo | tr ' ' '\\n' | grep -c -x -e la57 -e pcid", None)
res["guest"] = {"cmdline": g.get("stdout", "").split("\n")[0], "la57_or_pcid_flags_in_guest": g.get("stdout", "").strip().split("\n")[-1]}
for i in range(240):   # the thp copy of the template memory is made in the background
    if run("true", "thp").get("backing") == "thp": break
    time.sleep(0.5)
def series(cmd, backing, n):
    rows = []; other = 0
    for i in range(3 * n + 3):   # 3 warm-up calls (the first hugetlb call builds the 2 MiB copy of the template)
        t = time.perf_counter(); r = run(cmd, backing); w = (time.perf_counter() - t) * 1e3
        if r.get("error") or r.get("exit") != 0: sys.exit("run failed: " + json.dumps(r)[:500])
        if i < 3: continue
        if r.get("backing") != backing: other += 1; time.sleep(0.2); continue   # celld fell back (2 MiB pool short): not counted, reported
        rows.append((w, r["timings"]["restore_ms"], r["timings"]["job_ms"], r["pages_dirtied"], r.get("backing")))
        if len(rows) == n: break
    if not rows: sys.exit("no clone got backing " + backing)
    return {"n": len(rows), "calls_that_got_another_backing_not_counted": other, "e2e_ms_p50": med(x[0] for x in rows), "e2e_ms_min": round(min(x[0] for x in rows), 2), "e2e_ms_max": round(max(x[0] for x in rows), 2), "restore_ms_p50": med(x[1] for x in rows),
            "job_ms_p50": med(x[2] for x in rows), "pages_dirtied_p50": med(x[3] for x in rows), "mb_written_p50": round(med(x[3] for x in rows) * 4 / 1024, 1), "backing_got": sorted(set(x[4] for x in rows))}
def touch(backing, mb, par, reps):
    cmd = "dd if=/dev/zero of=/dev/shm/x bs=1M count=%d 2>/dev/null" % mb; out = []
    other = 0
    for _ in range(4 * reps):
        t = time.perf_counter()
        with cf.ThreadPoolExecutor(par) as ex: rs = list(ex.map(lambda _: run(cmd, backing), range(par)))
        dt = (time.perf_counter() - t) * 1e3
        if any(r.get("error") or r.get("exit") != 0 for r in rs): sys.exit("dd failed: " + json.dumps(rs)[:500])
        if any(r.get("backing") != backing for r in rs): other += 1; time.sleep(0.3); continue   # a fallback to the other backing: round not counted
        if len(out) == reps: break
        out.append((dt, med(r["timings"]["job_ms"] for r in rs), med(r["pages_dirtied"] for r in rs), [r.get("backing") for r in rs]))
    if not out: return {"mb": mb, "parallel": par, "error": "no round where every clone got backing " + backing, "rounds_with_another_backing": other, "pages_4k_per_s": 0, "job_ms_p50": 0}
    return {"mb": mb, "parallel": par, "rounds": len(out), "rounds_with_another_backing_not_counted": other, "wall_ms_p50": med(o[0] for o in out), "job_ms_p50": med(o[1] for o in out), "pages_dirtied_p50": med(o[2] for o in out), "backing_got": sorted(set(b for o in out for b in o[3])),
            "pages_4k_per_s": round(par * mb * 256 / (med(o[0] for o in out) / 1e3))}
res["cmds"] = {}; res["first_touch"] = {}
for b in ("thp", "hugetlb"):
    for label, cmd in CMDS.items():
        res["cmds"].setdefault(label, {})[b] = series(cmd, b, N); print(b, label, json.dumps(res["cmds"][label][b]), flush=True)
    a = touch(b, 8, 1, 7); c = touch(b, 136, 1, 7); p = touch(b, 136, 4 if b == "thp" else 2, 3)
    res["first_touch"][b] = {"dd_8mb": a, "dd_136mb": c, "dd_136mb_parallel": p, "us_per_4k_page": round((c["job_ms_p50"] - a["job_ms_p50"]) * 1e3 / (128 * 256), 3),
                             "us_per_4k_page_whole_job": round(c["job_ms_p50"] * 1e3 / (136 * 256), 3), "parallel_speedup_vs_1": round(p["pages_4k_per_s"] / max(1, c["pages_4k_per_s"]), 2)}
    print(b, "first touch", json.dumps(res["first_touch"][b]), flush=True)
def host_dd(mb):
    xs = []
    for i in range(7):
        t = time.perf_counter(); subprocess.run("dd if=/dev/zero of=/dev/shm/keel-nvn-%d bs=1M count=%d 2>/dev/null" % (os.getpid(), mb), shell=True); xs.append((time.perf_counter() - t) * 1e3); os.unlink("/dev/shm/keel-nvn-%d" % os.getpid())
    return med(xs)
h8, h136 = host_dd(8), host_dd(136)
res["first_touch"]["host_itself"] = {"dd_8mb_ms": h8, "dd_136mb_ms": h136, "us_per_4k_page": round((h136 - h8) * 1e3 / (128 * 256), 3)}
print("host", json.dumps(res["first_touch"]["host_itself"]), flush=True)
call("DELETE", "/template/nvb"); json.dump(res, open(OUT, "w"), indent=1); print("wrote", OUT)
