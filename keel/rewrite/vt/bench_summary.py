#!/usr/bin/env python3
"""python3 bench_summary.py <bench dir with bench.jsonl>   -> full-suite and per-file numbers of bench_vt.sh as JSON"""
import json, re, statistics as st, sys
rows = [json.loads(l) for l in open(sys.argv[1] + "/bench.jsonl") if l.strip()]
def parts(d):
    out = {}
    for k, v, u in re.findall(r"(\w+) ([\d.]+)(ms|s)", d or ""): out[k] = int(float(v) * (1000 if u == "s" else 1))
    return out
full = {r["run"]: {"wall_s": round(r["wall_ms"] / 1000, 1), "exit": r["exit"], "tests": r["tests"], "summed_worker_ms": parts(r["duration"])} for r in rows if r["run"].startswith("full")}
pairs = {}
for r in rows:
    if r["run"].startswith("file-"):
        kind, name = r["run"].split(":", 1); pairs.setdefault(name, {})[kind[5:]] = r
files = []
for name, p in pairs.items():
    if "stock" in p and "keel" in p:
        s, k = p["stock"], p["keel"]; ps, pk = parts(s["duration"]), parts(k["duration"])
        files.append({"file": name, "stock_ms": s["wall_ms"], "keel_ms": k["wall_ms"], "speedup": round(s["wall_ms"] / max(1, k["wall_ms"]), 2), "exit_equal": s["exit"] == k["exit"],
                      "tests_equal": s["tests"] == k["tests"], "stock_collect_ms": ps.get("collect"), "keel_collect_ms": pk.get("collect"), "tests_ms": ps.get("tests")})
files.sort(key=lambda f: -f["speedup"])
out = {"nproc": rows[0]["nproc"] if rows else None, "full_suite": full}
if files:
    out["one_file_at_a_time"] = {"files": len(files), "stock_ms_median": int(st.median(f["stock_ms"] for f in files)), "keel_ms_median": int(st.median(f["keel_ms"] for f in files)),
        "stock_ms_sum": sum(f["stock_ms"] for f in files), "keel_ms_sum": sum(f["keel_ms"] for f in files),
        "speedup_median": st.median(f["speedup"] for f in files), "files_slower_with_keel": [f["file"] for f in files if f["keel_ms"] > f["stock_ms"]],
        "all_exit_and_test_counts_equal": all(f["exit_equal"] and f["tests_equal"] for f in files), "per_file": files}
print(json.dumps(out, indent=1))
