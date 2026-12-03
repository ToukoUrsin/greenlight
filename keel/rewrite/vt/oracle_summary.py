#!/usr/bin/env python3
"""python3 oracle_summary.py <oracle-dir>"""
import glob, json, sys, statistics, collections
rows = []
for f in sorted(glob.glob(sys.argv[1] + "/results.*.jsonl")):
    for l in open(f):
        try: rows.append(json.loads(l))
        except Exception: pass
def block(rs, tag):
    rs = [r for r in rs if tag in r]
    if not rs: return None
    c = collections.Counter()
    for r in rs:
        for k, v in r[tag]["cmp"].items(): c[k] += 1 if v else 0
    # every difference = that file falls back to stock; a second stock run says whether stock is equal to itself there
    bad = [{"key": r["key"], "failed_checks": [k for k, v in r[tag]["cmp"].items() if not v and k != "ok"],
            "stock_equal_to_second_stock_run": (r.get("stock_vs_stock") or {}).get("ok"),
            "reason": "stock differs from itself on a second run (test output not deterministic)" if (r.get("stock_vs_stock") or {}).get("ok") is False else "keel-vitest differs from stock; stock repeated itself"}
           for r in rs if not r[tag]["cmp"]["ok"]]
    hits = sum((r[tag]["stats"].get("hit") or 0) for r in rs); miss = sum((r[tag]["stats"].get("miss") or 0) for r in rs)
    return {"runs": len(rs), "all_checks_equal": c["ok"], "verdicts_equal": c["verdicts"], "exit_equal": c["exit"], "failure_messages_equal": c["failure_messages"],
            "stdout_norm_equal": c["stdout_norm"], "stderr_norm_equal": c["stderr_norm"], "fallback_list": sorted(bad, key=lambda b: b["key"])[:60],
            "cache_hits": hits, "cache_misses": miss, "ms_median": int(statistics.median([r[tag]["ms"] for r in rs])), "ms_sum": sum(r[tag]["ms"] for r in rs)}
base = [r for r in rows if r["base"]]; mut = [r for r in rows if not r["base"]]
out = {"base_commit": {"test_files": len(base), "tests": sum(r["tests"] for r in base), "stock_ms_median": int(statistics.median([r["stock_ms"] for r in base])) if base else None,
                       "stock_ms_sum": sum(r["stock_ms"] for r in base), "keel_cache_fill": block(base, "keel1"), "keel_cache_hit": block(base, "keel2")},
       "workload_mutants": {"mutants": len(set(r["task"] for r in mut)), "mutant_x_test_file_runs": len(mut), "stock_failed_runs": sum(1 for r in mut if r["stock_exit"] != 0),
                            "expected_failing_tests": sum(r.get("mutant_failing_expected", 0) for r in mut), "seen_failing_by_keel": sum(r.get("mutant_failing_seen_by_keel", 0) for r in mut),
                            "stock_ms_median": int(statistics.median([r["stock_ms"] for r in mut])) if mut else None, "stock_ms_sum": sum(r["stock_ms"] for r in mut), "keel": block(mut, "keel1")}}
print(json.dumps(out, indent=1))
