#!/usr/bin/env python3
"""Summarise oracle results: python3 oracle_summary.py <oracle-dir>"""
import glob, json, sys, collections, statistics
rows = []
for f in sorted(glob.glob(sys.argv[1] + "/results.*.jsonl")):
    for l in open(f):
        try: rows.append(json.loads(l))
        except Exception: pass
out = {"mutants": len(rows)}
for tag, label in (("a", "first_call"), ("b", "repeat_call")):
    agree = sum(1 for r in rows if r[tag]["agree"]); dis = [r["id"] for r in rows if not r[tag]["agree"]]
    modes = collections.Counter(r[tag]["mode"] for r in rows)
    reasons = collections.Counter((r[tag]["reason"] or "").split(":")[0] for r in rows if r[tag]["mode"] == "full")
    files_total = sum((r[tag]["targets"] or 0) for r in rows if r[tag]["mode"] != "full")
    files_fallback = sum((r[tag]["fallback_files"] or 0) for r in rows if r[tag]["mode"] != "full")
    full_files = sum(772 for r in rows if r[tag]["mode"] == "full")
    ms = [r[tag]["ms"] for r in rows]
    out[label] = {"agree": agree, "disagree": len(dis), "disagree_ids": dis[:50], "modes": dict(modes), "full_fallback_reasons": dict(reasons),
                  "file_decisions": files_total + full_files, "files_answered_natively": files_total - files_fallback,
                  "files_sent_to_real_eslint": files_fallback + full_files,
                  "fast_path_file_share": round((files_total - files_fallback) / max(1, files_total + full_files), 5),
                  "ms_median": int(statistics.median(ms)) if ms else None, "ms_mean": int(statistics.mean(ms)) if ms else None,
                  "ms_p90": int(sorted(ms)[int(len(ms) * 0.9)]) if ms else None,
                  "tainted_unchanged_files_relinted": sum((r[tag]["tainted"] or 0) for r in rows)}
rms = [r["real_ms"] for r in rows]
out["real_ms_median"] = int(statistics.median(rms)) if rms else None
out["real_ms_mean"] = int(statistics.mean(rms)) if rms else None
out["real_exit_nonzero"] = sum(1 for r in rows if r["real_exit"] != 0)
out["real_problem_lines_total"] = sum(r["real_problem_lines"] for r in rows)
rules = collections.Counter()
for r in rows:
    for x in r["rules"]: rules[x] += 1
out["mutants_per_rule_fired"] = dict(rules.most_common())
out["distinct_rules_fired"] = len(rules)
kinds = collections.Counter()
for r in rows:
    for k in r["kind"].split("+"): kinds[k] += 1
out["mutant_kinds"] = len(kinds)
sub = collections.defaultdict(lambda: {"checked": 0, "agree": 0, "real_ms": [], "first_ms": [], "repeat_ms": []})
for r in rows:
    for label, s in (r.get("sub") or {}).items():
        d = sub[label]; d["checked"] += 1; d["agree"] += 1 if s["agree"] else 0
        d["real_ms"].append(s["real_ms"]); d["first_ms"].append(s["first_ms"]); d["repeat_ms"].append(s["repeat_ms"])
out["subset_invocations"] = {k: {"checked": v["checked"], "agree": v["agree"], "disagree": v["checked"] - v["agree"],
                                 "real_ms_median": int(statistics.median(v["real_ms"])), "keel_first_ms_median": int(statistics.median(v["first_ms"])),
                                 "keel_repeat_ms_median": int(statistics.median(v["repeat_ms"]))} for k, v in sub.items()}
via = collections.Counter(r["a"].get("via") or "none" for r in rows)
out["first_call_fresh_eslint_via"] = dict(via)
dm = [r["a"]["ms"] for r in rows if r["a"].get("via") == "daemon"]
if dm: out["first_call_ms_median_via_daemon"] = int(statistics.median(dm)); out["first_call_ms_p90_via_daemon"] = int(sorted(dm)[int(len(dm) * 0.9)])
out["workload_mutants"] = sum(1 for r in rows if r["kind"] == "workload")
print(json.dumps(out, indent=1))
