#!/usr/bin/env python3
"""python3 rewrite/shard/summary.py [rewrite/results/shard] -> summary.json from oracle/*.jsonl (shard/oracle.py) and bench.jsonl (shard/bench.sh)."""
import collections, glob, json, os, statistics, sys
D = sys.argv[1] if len(sys.argv) > 1 else os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "results", "shard")
rows = []
for f in sorted(glob.glob(D + "/oracle/results.*.jsonl")):
    rows += [json.loads(l) for l in open(f) if l.strip()]
# one row per (task, file): machines overlap on purpose near the end; a row with a result wins over an error row, later wins
uniq = {}
for r in rows:
    if r.get("task") in (None, "?"): continue
    k = (r["task"], r["file"])
    if k not in uniq or not r.get("error") or uniq[k].get("error"): uniq[k] = r
rows = list(uniq.values())
base = {r["file"]: r for r in rows if r.get("task", "").startswith("base:")}
mut = [r for r in rows if not r.get("task", "").startswith("base:")]
STRICT = ("verdict", "errors", "snap", "logs_set")
def cls(e):
    if e is None: return "not-run"
    if "fallback" in e: return "fallback"
    return "equal" if all(e["equal"][k] for k in STRICT) else "differs"
def why(r, k):
    e = r["ks"].get(k)
    if r.get("error"): return "whole run gave no file result: " + r["error"][:90]
    if e is None: return "not run"
    if "fallback" in e: return "merge refused: " + e["fallback"][:110]
    bad = [n for n in STRICT if not e["equal"][n]]
    w2 = e.get("whole_vs_second_whole") or {}
    selfdiff = [n for n in STRICT if w2.get(n) is False]
    s = "shards differ from the whole file in " + "+".join(bad)
    if "verdict" in bad: s += ": %d test(s) change verdict when the tests before them do not run in the same process (shared state across tests: id/seed counters, snapshots holding them)" % len(e.get("verdict_diff") or [])
    if e.get("snap_diff"): s += "; snapshot counts whole %s vs shards %s" % tuple(x.replace('"', "") for x in e["snap_diff"])
    if selfdiff: s += "; NOTE the whole file also differs from a second whole run in " + "+".join(selfdiff)
    return s
out = {"what": "one test file as K shards (rewrite/shard/runner.mjs), merged (shard.mjs merge) vs the same file run whole in the same harness; equal = per-test mode+verdict, suite and file state, error name+message per test, snapshot counts, console logs as a multiset", "base": {}, "mutants": {}}
for k in ("2", "4"):
    c = collections.Counter(cls(r["ks"].get(k)) if not r.get("error") else "error" for r in base.values())
    order = sum(1 for r in base.values() if not r.get("error") and cls(r["ks"].get(k)) == "equal" and not r["ks"][k]["equal"]["logs"])
    out["base"]["K=" + k] = dict(files=len(base), **c, equal_but_console_log_order_differs=order, assign=next((r["ks"][k].get("assign") for r in base.values() if k in r.get("ks", {})), None))
shardable = sorted(f for f, r in base.items() if not r.get("error") and all(cls(r["ks"].get(k)) == "equal" for k in ("2", "4")))
unshardable = {f: why(r, "4" if r.get("error") or cls(r["ks"].get("4")) != "equal" else "2") for f, r in sorted(base.items()) if f not in shardable}
# round-robin K=4 on base (the partition "shard.mjs run" uses without --weights): rr-results.*.jsonl
rr = {}
for f in sorted(glob.glob(D + "/oracle/rr-results.*.jsonl")):
    for l in open(f):
        if l.strip():
            r = json.loads(l)
            if r.get("task", "").startswith("base:") and (r["file"] not in rr or not r.get("error")): rr[r["file"]] = r
if rr:
    c = collections.Counter("error" if r.get("error") else cls(r["ks"].get("4")) for r in rr.values())
    out["base"]["K=4 round-robin"] = dict(files=len(rr), **c, assign="round-robin")
    for f, r in sorted(rr.items()):
        if f in shardable and (r.get("error") or cls(r["ks"].get("4")) != "equal"):
            shardable.remove(f); unshardable[f] = "round-robin K=4: " + why(r, "4")
# second round-robin K=4 base run with stderr signatures (oracle2/rr-results.*): a merged result is served only when its console
# stderr output is exactly the file's base stderr output, so the base output must be stable between whole file and shards
import hashlib
EMPTY = hashlib.sha256(b"[]").hexdigest()[:16]; rr2 = {}; basesig = {}
for f in sorted(glob.glob(D + "/oracle2/rr-results.*.jsonl")):
    for l in open(f):
        if l.strip():
            r = json.loads(l)
            if r.get("task", "").startswith("base:") and (r["file"] not in rr2 or not r.get("error")): rr2[r["file"]] = r
if rr2:
    c = collections.Counter("error" if r.get("error") else cls(r["ks"].get("4")) for r in rr2.values())
    out["base"]["K=4 round-robin, second run"] = dict(files=len(rr2), **c)
    for f, r in sorted(rr2.items()):
        if f not in shardable: continue
        e = None if r.get("error") else r["ks"].get("4")
        if e is None or cls(e) != "equal": shardable.remove(f); unshardable[f] = "round-robin K=4, second run: " + why(r, "4")
        elif e.get("merged_stderr_sig") != r.get("whole_stderr_sig"): shardable.remove(f); unshardable[f] = "console stderr output of the shards differs from the whole file at base"
        else: basesig[f] = r["whole_stderr_sig"]
    for f in [f for f in shardable if f not in rr2]: shardable.remove(f); unshardable[f] = "no second base run"
    withsig = {f: s for f, s in basesig.items() if s != EMPTY}
    json.dump(withsig, open(os.path.join(os.path.dirname(os.path.abspath(__file__)), "stderr.base.json"), "w"), indent=1)
    out["base"]["stderr_rule"] = dict(rule="a merged result is served only when its console stderr output (console.error / console.warn lines, as a multiset) is exactly this file's base output; otherwise the whole file is rerun",
        shardable_files_with_stderr_output_at_base=len(withsig), signatures_file="rewrite/shard/stderr.base.json")
out["base"]["partitions_checked"] = "K=2 round-robin, K=4 longest-first by the durations of that run" + (", K=4 round-robin" if rr else "") + (" (twice)" if rr2 else "") + "; a file must be equal under all of them"
out["base"]["shardable_files"] = len(shardable); out["base"]["tests_in_shardable_files"] = sum(base[f].get("tests", 0) for f in shardable); out["base"]["tests_total"] = sum(r.get("tests", 0) for r in base.values())
out["base"]["whole_file_fallback_list"] = unshardable
out["base"]["fallback_reason_counts"] = dict(collections.Counter("merge refused" if v.startswith("merge") else "whole run gave no result" if v.startswith("whole") else "tests depend on earlier tests in the file (verdicts change)" if "in verdict" in v else "console output differs (verdicts equal)" for v in unshardable.values()))
json.dump(unshardable, open(os.path.join(os.path.dirname(os.path.abspath(__file__)), "unshardable.base.json"), "w"), indent=1)
# mutants (K=4), judged the way "shard.mjs run" serves: list -> whole file; merge refused -> whole file; merged result has a failing
# test -> whole file rerun (verify-fail); only an all-pass merged result is served from shards.
def merged_has_fail(r, e):
    if "merged_failed" in e: return e["merged_failed"] > 0
    if e["equal"]["verdict"]: return (r.get("failed") or 0) > 0
    vd = e.get("verdict_diff") or []
    if any(d[1][-1] == "fail" for d in vd): return True
    if len(vd) < 6: return (r.get("failed") or 0) - sum(1 for d in vd if d[0][-1] == "fail") > 0
    return None   # diff list was cut at 6 and shows no merged failure: unknown
mc = collections.Counter(); unsound = []; differs = []; t_served = []; t_rerun = []
for r in mut:
    if r["file"] not in shardable: mc["file on the base fallback list: whole file, never sharded"] += 1; continue
    if r.get("error"): mc["whole file gives no result under this mutant (not comparable)"] += 1; continue
    e = r["ks"].get("4"); c = cls(e)
    if c == "fallback": mc["merge refused -> whole file (%s)" % e["fallback"].split(":")[0][:40]] += 1; continue
    if c == "differs": differs.append(dict(task=r["task"], file=r["file"], whole_failed_tests=r.get("failed"), why=why(r, "4")))
    mf = merged_has_fail(r, e)
    if mf:
        mc["merged shows a failing test -> whole file rerun" + (" (merged was equal anyway)" if c == "equal" else " (merged DIFFERED from whole: caught)")] += 1
        t_rerun.append((r["whole_ms"], e["wall_ms"] + r["whole_ms"]))
    elif c == "equal": mc["all-pass merged result served, equal to whole file"] += 1; t_served.append((r["whole_ms"], e["wall_ms"]))
    else:
        mc["UNSOUND: all-pass merged result differs from whole file"] += 1
        x = dict(task=r["task"], file=r["file"], whole_failed_tests=r.get("failed"), merged_has_fail=mf, why=why(r, "4"), row_has_stderr_counts="merged_stderr_logs" in e)
        ep = os.path.join(D, "explain", r["task"] + "-" + os.path.basename(r["file"]) + ".json")
        if os.path.exists(ep): x["explain_rerun"] = json.load(open(ep))
        unsound.append(x)
med2 = lambda xs, j: round(statistics.median([x[j] for x in xs])) if xs else None
out["mutants"] = dict(runs=len(mut), mutants=len(set(r["task"] for r in mut)), failing_in_whole=sum(1 for r in mut if r.get("failed")), by_outcome=dict(mc),
                      served_wrong=unsound, base_shardable_files_whose_merged_result_differs_under_a_mutant=differs,
                      ms_median_when_served_from_shards=dict(n=len(t_served), whole=med2(t_served, 0), k4=med2(t_served, 1)),
                      ms_median_when_a_test_fails=dict(n=len(t_rerun), whole=med2(t_rerun, 0), k4_then_whole_rerun=med2(t_rerun, 1), note="LOSS: a failing file pays the shards and then the whole file"),
                      note="oracle ran 3 jobs x (1 whole + 4 shards) on 8 vCPU, i.e. above the cores cap of the load rule: a harsher setting than serving")
out["mutants"]["policy"] = "first pass, 506 runs: served unless on the list, merge refused, or a failing test in the merged result (the stderr rule did not exist yet)"
# second pass: every pair whose merged result was all-pass in the first pass, rerun with stderr signatures; judged with the full policy of "shard.mjs run"
m2 = {}
for f in sorted(glob.glob(D + "/oracle2/results.*mutants*.jsonl")):
    for l in open(f):
        if l.strip():
            r = json.loads(l)
            if r.get("task") not in (None, "?") and ((r["task"], r["file"]) not in m2 or not r.get("error")): m2[(r["task"], r["file"])] = r
if m2 and rr2:
    c2 = collections.Counter(); wrong2 = []; ts = []
    for (t, f), r in sorted(m2.items()):
        if f not in shardable: c2["file on the fallback list now: whole file"] += 1; continue
        if r.get("error"): c2["whole file gives no result (not comparable)"] += 1; continue
        e = r["ks"].get("4"); c = cls(e)
        if c == "fallback": c2["merge refused -> whole file"] += 1
        elif (e.get("merged_failed") or 0) > 0: c2["merged shows a failing test -> whole file rerun" + ("" if c == "equal" else " (merged differed: caught)")] += 1
        elif e.get("merged_stderr_sig") != basesig.get(f): c2["stderr output differs from the file's base output -> whole file rerun" + (" (merged was equal to whole anyway)" if c == "equal" else " (merged differed: caught)")] += 1
        elif c == "equal": c2["served from shards, equal to whole file"] += 1; ts.append((r["whole_ms"], e["wall_ms"]))
        else: c2["SERVED WRONG"] += 1; wrong2.append(dict(task=t, file=f, why=why(r, "4")))
    out["mutants"]["second_pass_with_stderr_rule"] = dict(what="the %d mutant x file pairs whose merged result was all-pass in the first pass, rerun (round-robin K=4 base signatures, LPT K=4 shards) and judged with the full policy" % len(m2),
        runs=len(m2), by_outcome=dict(c2), served_wrong=wrong2, ms_median_when_served=dict(n=len(ts), whole=med2(ts, 0), k4=med2(ts, 1)))
rc = os.path.join(D, "render.json")
if os.path.exists(rc):
    rj = json.load(open(rc)); rr = rj["rows"]; okn = lambda n: sum(1 for r in rr if n in r and all(r[n].values()))
    out["render_through_warm_vtworker"] = dict(what="warm/vtworker.mjs UNCHANGED renders (Vitest DefaultReporter) A = its own rerun, B = whole-file unit injected, C = merged K=%d unit injected; compared after removing ANSI, timings and the passing-test lines Vitest prints only for tests slower than 300 ms" % rj["k"],
        files=len(rr), errors=sum(1 for r in rr if "error" in r), A_eq_B=okn("vtworker_rerun_vs_whole_unit"), B_eq_C=okn("whole_unit_vs_merged_shards"), A_eq_C=okn("vtworker_rerun_vs_merged_shards"),
        not_equal=[dict(file=r["file"], how=r.get("shard"), error=r.get("error")) for r in rr if "error" in r or not all(r["vtworker_rerun_vs_merged_shards"].values())])
# bench
bench = [json.loads(l) for l in open(D + "/bench.jsonl") if l.strip()] if os.path.exists(D + "/bench.jsonl") else []
bt = []
for r in bench:
    row = dict(file=r["file"], tests=r.get("tests"), whole_ms=r["whole_ms"], whole_cpu_ms=r["whole_cpu_ms"], on_base_fallback_list=r["file"] not in shardable if base else None)
    for k, e in sorted(r["ks"].items(), key=lambda x: int(x[0])):
        row["K=" + k] = dict(wall_ms=e["wall_ms"], speedup=round(r["whole_ms"] / e["wall_ms"], 2), cpu_ms=e["cpu_ms"], cpu_x=round(e["cpu_ms"] / max(1, r["whole_cpu_ms"]), 2), result=cls(e))
    bt.append(row)
out["bench_15_longest_files"] = dict(how="quiet large (8 vCPU), one file at a time, keel-vitest cache warm; whole = 1 process; K shards started together on the SAME machine (K=6,8 share 8 vCPUs with their Vite servers); wall includes process start", rows=bt)
if bt:
    med = lambda xs: round(statistics.median(xs), 2) if xs else None
    bo = [r for r in bt if not r["on_base_fallback_list"]] if base else bt   # medians over the files that may be sharded
    out["bench_15_longest_files"]["shardable_of_the_15"] = len(bo); out["bench_15_longest_files"]["on_fallback_list"] = [r["file"] for r in bt if r not in bo]
    out["bench_15_longest_files"]["median_whole_ms"] = med([r["whole_ms"] for r in bo])
    out["bench_15_longest_files"]["median_wall_ms_by_K"] = {k: med([r[k]["wall_ms"] for r in bo if k in r]) for k in ("K=2", "K=3", "K=4", "K=6", "K=8")}
    out["bench_15_longest_files"]["median_speedup_by_K"] = {k: med([r[k]["speedup"] for r in bo if k in r]) for k in ("K=2", "K=3", "K=4", "K=6", "K=8")}
    out["bench_15_longest_files"]["max_speedup_by_K"] = {k: max([r[k]["speedup"] for r in bo if k in r], default=None) for k in ("K=2", "K=3", "K=4", "K=6", "K=8")}
    out["bench_15_longest_files"]["median_cpu_x_by_K"] = {k: med([r[k]["cpu_x"] for r in bo if k in r]) for k in ("K=2", "K=3", "K=4", "K=6", "K=8")}
    ok = [r for r in bt if not r["on_base_fallback_list"]] if base else bt
    def best(r, usable):
        c = [r["whole_ms"]] + ([r[k]["wall_ms"] for k in r if k.startswith("K=") and r[k]["result"] == "equal"] if usable else [])
        return min(c)
    floor_now = max(r["whole_ms"] for r in bt); floor_new = max(best(r, (not r["on_base_fallback_list"]) if base else True) for r in bt)
    tot_cpu = sum(r.get("whole_cpu_ms") or 0 for r in base.values()) / 1000.0
    vtp = os.path.join(D, "..", "vt", "summary.json"); stock = json.load(open(vtp))["large"]["full_suite_stock"][0] if os.path.exists(vtp) else None
    stock_worker_s = round(sum(v for v in stock["summed_worker_ms"].values() if isinstance(v, (int, float))) / 1000.0, 1) if stock else None
    stock_cpu_cap_s = round(stock["wall_s"] * 8, 1) if stock else None
    out["full_suite_lower_bound_6_large"] = dict(
        computed_not_measured=True,
        longest_unit_today_s=round(floor_now / 1000, 1), longest_unit_with_shards_s=round(floor_new / 1000, 1),
        longest_unit_file_with_shards=max(bt, key=lambda r: best(r, (not r["on_base_fallback_list"]) if base else True))["file"],
        stock_suite_on_one_large=dict(wall_s=stock["wall_s"], summed_worker_s=stock_worker_s, cpu_cap_s_wall_x_8=stock_cpu_cap_s) if stock else None,
        work_bound_s_on_48_vcpu=round(stock_cpu_cap_s / 48, 1) if stock else None,
        one_process_per_file_cpu_s_under_oracle_load=round(tot_cpu, 1),
        lower_bound_s=round(max(floor_new / 1000, (stock_cpu_cap_s or 0) / 48), 1), was_s=round(max(floor_now / 1000, (stock_cpu_cap_s or 0) / 48), 1),
        note="bound = max(longest indivisible unit, work / 48 vCPU). Longest unit: bench above (one cold process per unit, quiet large). Work: the stock suite keeps 8 vCPU busy for its wall time on one large (upper estimate of its CPU). Sharding the long files adds CPU (x1.9 at K=4) only for those files. COMPUTED, not a burst run; burst measured 21 s on 6 large with file units.")
json.dump(out, open(D + "/summary.json", "w"), indent=1)
print(json.dumps({k: v for k, v in out.items() if k != "base"}, indent=1)[:6000]); print(json.dumps({k: v for k, v in out["base"].items() if k != "whole_file_fallback_list"}, indent=1))
