#!/usr/bin/env python3
"""python3 rewrite/vt/vt_summary.py [rewrite/results/vt]  -> summary.json there: every keel-vitest number, computed from the raw files."""
import json, os, re, statistics as st, sys
d = sys.argv[1] if len(sys.argv) > 1 else os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "results", "vt")
def jl(name):
    p = os.path.join(d, name)
    return [json.loads(l) for l in open(p) if l.strip()] if os.path.exists(p) else []
def js(name):
    p = os.path.join(d, name)
    return json.load(open(p)) if os.path.exists(p) else None
def parts(s):
    return {k: int(float(v) * (1000 if u == "s" else 1)) for k, v, u in re.findall(r"(\w+) ([\d.]+)(ms|s)", s or "")}
def full(rows, pred):
    return [{"run": r["run"], "wall_s": round(r["wall_ms"] / 1000, 1), "exit": r["exit"], "tests": r["tests"].replace("Tests  ", ""), "summed_worker_ms": parts(r["duration"])} for r in rows if pred(r["run"])]
def sample(rows):
    pairs = {}
    for r in rows:
        if r["run"].startswith("file-"):
            kind, name = r["run"].split(":", 1); pairs.setdefault(name, {})[kind[5:]] = r
    fs = [(p["stock"], p["keel"]) for p in pairs.values() if "stock" in p and "keel" in p]
    if not fs: return None
    sp = [s["wall_ms"] / max(1, k["wall_ms"]) for s, k in fs]
    return {"files": len(fs), "stock_ms_median": int(st.median(s["wall_ms"] for s, k in fs)), "keel_ms_median": int(st.median(k["wall_ms"] for s, k in fs)),
            "stock_ms_sum": sum(s["wall_ms"] for s, k in fs), "keel_ms_sum": sum(k["wall_ms"] for s, k in fs), "speedup_median": round(st.median(sp), 2),
            "speedup_min": round(min(sp), 2), "speedup_max": round(max(sp), 2), "files_slower_with_keel": sum(1 for s, k in fs if k["wall_ms"] > s["wall_ms"]),
            "exit_and_test_counts_equal": sum(1 for s, k in fs if s["exit"] == k["exit"] and s["tests"] == k["tests"])}
out = {}
for box in ("large", "large-4cpu", "default"):   # large-4cpu = the large box pinned to 4 CPUs with taskset (quiet); default = 4 vCPU box that also serves lint
    rows = jl("bench-%s.jsonl" % box); first = jl("bench-%s-first-run-all-phase-local.jsonl" % box) if box == "large" else jl("bench-%s-earlier.jsonl" % box)
    stock = full(first, lambda n: n.startswith("full-stock")) + full(rows, lambda n: n.startswith("full-stock"))
    keel = full(rows, lambda n: n.startswith("full-keel") and "noisolate" not in n)
    b = {"nproc": (rows or first or [{}])[0].get("nproc"), "full_suite_stock": stock, "full_suite_keel": keel, "one_file_at_a_time": sample(rows)}
    sw = [x["wall_s"] for x in stock]; kw = [x["wall_s"] for x in keel if "fullcache" in x["run"]]
    if sw and kw: b["full_suite_stock_s_median"] = st.median(sw); b["full_suite_keel_fullcache_s_median"] = st.median(kw); b["full_suite_speedup"] = round(st.median(sw) / st.median(kw), 3)
    v = js("full-keel-vs-stock-%s.json" % box)
    if v: b["full_suite_verdicts_differing_from_stock"] = v["verdict_differs"]; b["full_suite_tests_compared"] = v["tests_compared"]
    if box == "large":
        b["negative_all_phase_worker_local"] = full(first, lambda n: n.startswith("full-keel") and "noisolate" not in n)
        ni = js("noisolate-vs-stock-large.json"); nr = full(first, lambda n: "noisolate" in n)
        if ni: b["negative_no_isolate"] = {"run": nr, "tests_compared": ni["tests_compared"], "verdict_differs": ni["verdict_differs"], "test_files_with_a_difference": len(ni["files_with_a_difference"]), "test_files": 161}
    if box == "default": b["transform_cache_only_first_version"] = full(first, lambda n: n.startswith("full-keel"))
    out[box] = b
o = js("oracle-summary.json")
if o: out["oracle"] = o
p = js("base-per-file.json")
if p is not None: out["profile_per_file_stock"] = "base-per-file.json"
json.dump(out, open(os.path.join(d, "summary.json"), "w"), indent=1)
print(json.dumps({k: (v if k != "oracle" else "see oracle-summary.json") for k, v in out.items()}, indent=1)[:6000])
