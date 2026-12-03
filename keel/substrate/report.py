#!/usr/bin/env python3
"""report.py bench.json [fork.jsonl] -> markdown tables. Only formats measured values."""
import json, sys
b = json.load(open(sys.argv[1])); forks = [json.loads(l) for l in open(sys.argv[2])] if len(sys.argv) > 2 else []
h = b["host"]; t = b["template_bench"]
print("# celld bench (%s vCPU, %s MB, %s, quick=%s)\n" % (h["nproc"], h["mem_total_mb"], h["cpu"], h["quick"]))
print("Template: %s MB guest, cold boot %.0f ms, snapshot %.0f ms, build wall %s ms.\n" % (t["mem_mib"], t["boot_ms"], t["snapshot_ms"], t["build_wall_ms"]))
names = {"clone_cold": "clone, nothing pooled", "clone_cold_no_hugepages": "clone, template memory in 4 KiB page cache", "clone_cold_hugetlb": "clone, template memory on hugetlbfs (write = 2 MiB copy)", "clone_cold_guestcache_cold": "clone, template not prewarmed", "clone_pool_paused": "clone from pool (restored, paused)",
         "clone_pool_prefault_true": "pool, prefaulted with 'true'", "clone_pool_prefault_same_cmd": "pool, prefaulted with same cmd", "clone_procpool": "clone, pre-spawned Firecracker"}
print("| command | how | e2e p50 ms | e2e p99 ms | restore p50 | vsock connect p50 | job p50 | 4K pages touched + 2M maps | pages dirtied (by job) | parked RAM pages |")
print("|---|---|---|---|---|---|---|---|---|---|")
for cmd, e in b["cmds"].items():
    n = e["native_fork_exec_ms"]; print("| %s | BASELINE plain fork+exec on sandbox | %s | %s | | | | | | |" % (cmd, n["p50"], n["p99"]))
    for k, v in e.items():
        if k == "native_fork_exec_ms" or not isinstance(v, dict): continue
        print("| %s | %s | %s | %s | %s | %s | %s | %s | %s (%s) | %s |" % (cmd, names.get(k, k), v["client_wall_ms"]["p50"], v["client_wall_ms"]["p99"], v["restore_ms"]["p50"], v["connect_ms"]["p50"],
              v["job_ms"]["p50"], "%s + %s" % (v["pages_touched_p50"], v.get("huge_maps_p50")), v["pages_dirtied_p50"], v["pages_dirtied_by_job_p50"], v["pages_dirtied_before_job_p50"]))
print("\ne2e = wall time at an HTTP client on the sandbox for POST /run. Pages are 4 KiB. 'parked RAM pages' = private pages a pooled clone already holds while it waits.\n")
print("| mode (cmd true) | concurrent callers | calls | clones per second | per-call p50 ms | p99 ms | cores busy user/sys/guest/idle |\n|---|---|---|---|---|---|---|")
for r in b["throughput"]:
    if "error" in r: print("| %s | %s | ERROR %s |" % (r["mode"], r["concurrency"], r["error"])); continue
    c = r.get("cores_busy", {}); print("| %s | %s | %s | %s | %s | %s | %s/%s/%s/%s |" % (r.get("mode"), r["concurrency"], r["calls"], r["clones_per_s"], r["total_ms"]["p50"], r["total_ms"]["p99"], c.get("user"), c.get("sys"), c.get("guest"), c.get("idle")))
print("\n| live clones asked | live | fill s | MemAvailable MB | page tables MB |\n|---|---|---|---|---|")
for r in b["max_live"]: print("| %s | %s | %s | %s | %s |" % (r["target"], r.get("live", r.get("error")), r.get("fill_s"), r.get("mem_available_mb"), r.get("pagetables_mb")))
print("\nRAM per parked clone: %s MB (MemAvailable delta when %s clones were destroyed)." % (b.get("ram_per_parked_clone_mb"), b.get("ram_per_parked_clone_n")))
if b.get("max_live_job_check"): print("Jobs served from that pool afterwards: e2e p50 %s ms." % b["max_live_job_check"]["client_wall_ms"]["p50"])
print("\nIdentity of two clones of one template (date, urandom, boot_id, node Math.random/crypto/pid, hostname, uptime, machine-id):")
for x in b.get("identity", []): print("-", x)
if forks:
    print("\n| BASELINE boat fork --wait ms | first boat exec true ms | later exec true ms | fan-out: fork CPU | template restored on fork | first clone call ms | later p50 ms |\n|---|---|---|---|---|---|---|")
    for f in forks:
        p = f.get("fanout", {}); print("| %s | %s | %s | %s (fam %s model %s) | %s | %s | %s |" % (f["fork_wait_ms"], f["first_exec_true_ms"], f["exec_true_ms"], p.get("cpu"), p.get("cpu_family"), p.get("cpu_model"),
              p.get("restored_ok") if "error" not in p else "NO: " + str(p.get("error"))[:300], p.get("first_call_ms"), p.get("later_p50_ms")))
    print("\nTemplate was snapshotted on: %s" % h["cpu"])
