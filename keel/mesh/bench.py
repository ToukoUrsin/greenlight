#!/usr/bin/env python3
"""bench.py (on the TARGET sandbox): time-to-first-result of a remote fork from SRC, per request type and cache state.
usage: python3 bench.py <src ipv6> [reps=3] [what=true,node,tsc]     -> results/bench-<host>.json + a markdown table on stdout
States: first-contact (cache flushed: vmstate, working set, memory, disk all come from SRC) without / with the recorded
working set; second clone (pages now in the local cache, still served through userfaultfd); after a full fill (plain file
restore, SRC no longer needed). Baseline b = copy all of mem + disk first (raw, no elision), then restore locally."""
import json, os, subprocess, sys, time
HERE = os.path.dirname(os.path.abspath(__file__)); SRC = sys.argv[1]; REPS = int(sys.argv[2]) if len(sys.argv) > 2 else 3
WHAT = (sys.argv[3] if len(sys.argv) > 3 else "true,node,tsc").split(",")
open("/tmp/mesh-tsc-files.json", "w").write(subprocess.run(["python3", HERE + "/tsc_req.py"], capture_output=True, text=True).stdout)
REQ = {"true": ("benchp", ["--cmd", "true"]), "node": ("benchp", ["--cmd", 'node -e "console.log(6*7)"']),
       "tsc": ("wtscp", ["--message", '{"paths":["packages/math/src/point.ts"]}', "--files", "/tmp/mesh-tsc-files.json", "--timeout", "180"])}
def rf(*args):
    r = subprocess.run(["python3", HERE + "/remote_fork.py", *args], capture_output=True, text=True)
    out = []
    for l in r.stdout.splitlines():
        try: out.append(json.loads(l))
        except ValueError: pass
    if not out: print("remote_fork failed:", r.stderr[-800:], file=sys.stderr)
    return out
def med(xs): xs = sorted(xs); return xs[len(xs) // 2] if xs else None
def cell(runs):
    c = [o for o in runs if not o.get("summary") and "total_ms" in o]
    if not c: return {"error": "no result"}
    u = [o.get("uffd") or {} for o in c]
    key = "first_result_ms" if all("first_result_ms" in o for o in c) else "total_ms"
    return {"n": len(c), "ok": sum(1 for o in c if o.get("exit") not in (None, 255)), "exit": c[0].get("exit"), "out": (c[0].get("stdout") or "")[:80],
            "ms_p50": med([o[key] for o in c]), "ms_min": min(o[key] for o in c), "ms_max": max(o[key] for o in c),
            "job_ms_p50": med([o.get("job_ms") or 0 for o in c]), "load_ms_p50": med([o.get("load_ms") or 0 for o in c]),
            "faults": med([x.get("faults", 0) for x in u]), "remote_fetches": med([x.get("fault_remote_fetches", 0) for x in u]),
            "waited_on_prefetch": med([x.get("fault_waited_on_prefetch", 0) for x in u]),
            "prefetch_pages": med([x.get("prefetch_pages", 0) for x in u]), "prefetch_ms": med([x.get("prefetch_ms", 0) for x in u]),
            "mem_rx_mb": round(med([x.get("rx_bytes_fault", 0) + x.get("rx_bytes_prefetch", 0) for x in u]) / 1e6, 2),
            "disk_rx_mb": round(med([o.get("disk", {}).get("rx_bytes", 0) for o in c]) / 1e6, 2),
            "fetch_ms_p50": med([x.get("remote_fetch_ms_p50", 0) for x in u]), "fetch_ms_p99": max([x.get("remote_fetch_ms_p99", 0) for x in u] or [0]),
            "fetch_ms_max": max([x.get("remote_fetch_ms_max", 0) for x in u] or [0]), "mode": c[0].get("mode")}
os.makedirs(HERE + "/results", exist_ok=True)
res = {"src": SRC, "host": os.uname().nodename, "at": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()), "reps": REPS, "cells": {}, "fill": {}}
ping = subprocess.run(["ping", "-6", "-c", "5", "-q", SRC], capture_output=True, text=True).stdout.strip().splitlines()[-1]; res["ping"] = ping
for w in WHAT:
    tpl, args = REQ[w]; reps = REPS if w != "tsc" else max(1, REPS - 1)
    res["cells"][w + "/first-contact, no working set"] = cell([o for _ in range(1 if w == "tsc" else reps) for o in rf("run", "--src", SRC, "--tpl", tpl, "--flush", "--no-local", *args)])
    res["cells"][w + "/first-contact, working set prefetch"] = cell([o for _ in range(reps) for o in rf("run", "--src", SRC, "--tpl", tpl, "--flush", "--no-local", "--ws", w, *args)])
    res["cells"][w + "/2nd+ clone, local page cache (uffd)"] = cell(rf("run", "--src", SRC, "--tpl", tpl, "--no-local", "--ws", w, "--n", "10", *args))
    json.dump(res, open(HERE + "/results/bench-partial.json", "w"), indent=1)
for tpl in sorted({REQ[w][0] for w in WHAT}):
    if tpl == "benchp":   # baseline b: everything copied first, no elision (then put the elided fill on top for the comparison)
        subprocess.run(["python3", HERE + "/remote_fork.py", "flush", "--tpl", tpl])
        r = subprocess.run(["python3", HERE + "/remote_fork.py", "fill", "--src", SRC, "--tpl", tpl, "--raw"], capture_output=True, text=True)
        res["fill"][tpl + "/raw full copy (baseline b)"] = [json.loads(l) for l in r.stdout.splitlines() if l.startswith("{")]
        subprocess.run(["python3", HERE + "/remote_fork.py", "flush", "--tpl", tpl])
    r = subprocess.run(["python3", HERE + "/remote_fork.py", "fill", "--src", SRC, "--tpl", tpl], capture_output=True, text=True)
    res["fill"][tpl + "/fill with zero elision"] = [json.loads(l) for l in r.stdout.splitlines() if l.startswith("{")]
for w in WHAT:
    tpl, args = REQ[w]
    res["cells"][w + "/after full fill (file restore, SRC not needed)"] = cell(rf("run", "--src", SRC, "--tpl", tpl, "--n", "10", *args))
out = HERE + "/results/bench-%s.json" % time.strftime("%H%M%S", time.gmtime()); json.dump(res, open(out, "w"), indent=1)
print("| request / state | first result ms p50 (min-max) | job ms | uffd faults | remote fetches | prefetched pages | mem MB over wire | disk MB | fetch ms p50/p99/max | ok |")
print("|---|---|---|---|---|---|---|---|---|---|")
for k, c in res["cells"].items():
    if "error" in c: print("| %s | ERROR |" % k); continue
    print("| %s | %.1f (%.1f-%.1f) | %.1f | %s | %s | %s | %s | %s | %.2f/%.2f/%.1f | %d/%d |" % (k, c["ms_p50"], c["ms_min"], c["ms_max"], c["job_ms_p50"], c["faults"], c["remote_fetches"], c["prefetch_pages"], c["mem_rx_mb"], c["disk_rx_mb"], c["fetch_ms_p50"], c["fetch_ms_p99"], c["fetch_ms_max"], c["ok"], c["n"]))
print(); print("ping:", ping)
for k, v in res["fill"].items():
    for f in v: print("fill | %s | %s | %.1f s | %.0f MB logical | %.0f MB on wire | %.0f MB/s" % (k, f["object"], f["ms"] / 1e3, f["fetched_bytes"] / 1e6, f["rx_bytes"] / 1e6, f["mb_per_s_logical"]))
print("saved", out)
