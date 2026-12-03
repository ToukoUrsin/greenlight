#!/usr/bin/env python3
"""fcbench.py <src ipv6[,second]> [reps=3] [what=true,node,tsc] [variants=zstd+diskws,zstd,plain]: first contact on a target that holds
nothing (cache flushed before every run), recorded working set prefetched. Variants: pages zstd-compressed + disk working set,
zstd only, neither (= the wave-2 code path). Prints one line per cell and writes results/fcbench-<host>-<HHMMSS>.json"""
import json, os, socket, statistics, subprocess, sys, time
HERE = os.path.dirname(os.path.abspath(__file__)); SRC = sys.argv[1]; REPS = int(sys.argv[2]) if len(sys.argv) > 2 else 3
WHAT = (sys.argv[3] if len(sys.argv) > 3 else "true,node,tsc").split(","); VAR = (sys.argv[4] if len(sys.argv) > 4 else "zstd+diskws,zstd,plain").split(",")
os.makedirs(HERE + "/results", exist_ok=True)
open("/tmp/mesh-tsc-files.json", "w").write(subprocess.run([sys.executable, HERE + "/tsc_req.py"], capture_output=True, text=True).stdout)
REQ = {"true": ["--tpl", "benchp", "--ws", "true", "--cmd", "true"],
       "node": ["--tpl", "benchp", "--ws", "node", "--cmd", 'node -e "console.log(6*7)"'],
       "tsc": ["--tpl", "wtscp", "--ws", os.environ.get("FC_TSC_WS", "tsc"), "--timeout", "180", "--message", '{"paths":["packages/math/src/point.ts"]}', "--files", "/tmp/mesh-tsc-files.json"]}
FL = {"zstd+diskws": [], "zstd": ["--no-disk-ws"], "plain": ["--no-zstd", "--no-disk-ws"]}; EXTRA = os.environ.get("FC_EXTRA", "").split()
EXPECT = {"true": (0, ""), "node": (0, "42"), "tsc": (2, "error TS2322")}   # the tsc request carries a type error: exit 2 + that message is the right answer
rows = []
for w in WHAT:
    for v in VAR:
        runs = []
        for i in range(REPS):
            r = subprocess.run([sys.executable, HERE + "/remote_fork.py", "run", "--src", SRC, "--flush", "--no-local"] + REQ[w] + FL[v] + EXTRA, capture_output=True, text=True)
            try: o = json.loads(r.stdout.splitlines()[0])
            except Exception: print("FAILED", w, v, r.stdout[-300:], r.stderr[-300:]); continue
            u = o["uffd"]; dp = o.get("disk_prefetch") or {}
            runs.append({"ms": o.get("first_result_ms"), "exit": o["exit"], "mem_rx": u.get("rx_bytes_fault", 0) + u.get("rx_bytes_prefetch", 0),
                         "mem_data": u.get("data_bytes_fault", 0) + u.get("data_bytes_prefetch", 0), "disk_rx": o["disk"]["rx_bytes"] + dp.get("rx_bytes", 0),
                         "disk_fuse_fetches": o["disk"]["remote_fetches"], "disk_prefetch": dp, "faults_remote": u.get("fault_remote_fetches"), "fetch_max_ms": u.get("remote_fetch_ms_max"),
                         "hedges": u.get("hedges"), "hedge_wins": u.get("hedge_wins"), "wait_timeouts": u.get("prefetch_wait_timeouts"), "wait_max_ms": u.get("prefetch_wait_max_ms"),
                         "prefetch_restarts": u.get("prefetch_restarts"), "stall_retries": u.get("fault_stall_retries"), "out_of_order": u.get("fault_out_of_order"), "prefetch_ms": u.get("prefetch_ms"), "stdout": o["stdout"].strip()[:160]})
        if not runs: continue
        ms = sorted(x["ms"] for x in runs); rx = statistics.median(x["mem_rx"] for x in runs); da = statistics.median(x["mem_data"] for x in runs)
        row = {"what": w, "variant": v, "n": len(runs), "ok": sum(1 for x in runs if x["exit"] == EXPECT[w][0] and EXPECT[w][1] in x["stdout"]), "prefetch_restarts": sum(x["prefetch_restarts"] or 0 for x in runs), "stall_retries": sum(x["stall_retries"] or 0 for x in runs), "ms_p50": ms[len(ms) // 2], "ms_min": ms[0], "ms_max": ms[-1],
               "mem_wire_mb": round(rx / 1e6, 2), "mem_data_mb": round(da / 1e6, 2), "mem_ratio": round(da / rx, 2) if rx else None,
               "disk_wire_mb": round(statistics.median(x["disk_rx"] for x in runs) / 1e6, 2), "disk_fuse_fetches": statistics.median(x["disk_fuse_fetches"] for x in runs),
               "fetch_max_ms": max(x["fetch_max_ms"] or 0 for x in runs), "hedges": sum(x["hedges"] or 0 for x in runs), "hedge_wins": sum(x["hedge_wins"] or 0 for x in runs),
               "wait_timeouts": sum(x["wait_timeouts"] or 0 for x in runs), "runs": runs}
        rows.append(row); print(json.dumps({k: row[k] for k in row if k != "runs"}), flush=True)
out = HERE + "/results/fcbench-%s-%s.json" % (socket.gethostname(), time.strftime("%H%M%S", time.gmtime()))
json.dump({"src": SRC, "host": socket.gethostname(), "at": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()), "rows": rows}, open(out, "w"), indent=1); print("wrote", out)
