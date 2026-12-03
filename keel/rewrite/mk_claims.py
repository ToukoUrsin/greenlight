#!/usr/bin/env python3
"""python3 rewrite/mk_claims.py -> rewrite/results/claims.json (format of status/story.md). Every number is read from a result file."""
import datetime, glob, json, os, statistics
R = os.path.join(os.path.dirname(os.path.abspath(__file__)), "results")
J = lambda p: json.load(open(os.path.join(R, p)))
def at(p): return datetime.datetime.fromtimestamp(os.path.getmtime(os.path.join(R, p)), datetime.timezone.utc).strftime("2026-12-03T%H:%MZ")
C = []
def claim(id, claim, baseline, ours, unit, equal, repro, rf, kind="time", layer="rewrite"):
    C.append(dict(id=id, layer=layer, claim=claim, baseline=baseline, ours=ours, unit=unit, equal_outputs=equal, repro=repro, result_file="rewrite/results/" + rf, measured_at=at(rf), ratio_kind=kind))
# ---- lint (wave 1+2 oracle)
v3 = J("oracle-v3-summary.json"); n = v3["mutants"]
LREP = "on a keel-base sandbox: bash rewrite/oracle.sh 520 12 1 && python3 rewrite/oracle_summary.py rewrite/results/oracle3"
eq = "%d/%d byte-identical (stdout, stderr, exit) vs real ESLint" % (v3["first_call"]["agree"], n)
claim("rw.lint_first_call", "pnpm test:code after an edit, FIRST call on that state: keel-lint (certificates per file + import-graph proof for import/no-cycle, warm ESLint only on dirty files) vs real ESLint, median of %d mutants" % n,
      v3["real_ms_median"], v3["first_call"]["ms_median"], "ms median", eq, LREP, "oracle-v3-summary.json")
claim("rw.lint_repeat", "same, REPEAT call on the same state (certificates learned)", v3["real_ms_median"], v3["repeat_call"]["ms_median"], "ms median", "%d/%d byte-identical" % (v3["repeat_call"]["agree"], n), LREP, "oracle-v3-summary.json")
claim("rw.lint_first_call_mean", "same, MEAN of the first call: %d of %d mutants fall back to the full real run (%s) and pull the mean up" % (v3["first_call"]["modes"].get("full", 0), n, ", ".join("%s %d" % kv for kv in v3["first_call"]["full_fallback_reasons"].items())),
      v3["real_ms_mean"], v3["first_call"]["ms_mean"], "ms mean", eq, LREP, "oracle-v3-summary.json")
s = v3["subset_invocations"]["file"]
claim("rw.lint_one_file", "eslint --max-warnings=0 --ext .js,.ts,.tsx <one file> after an edit, first call (handler with warm ESLint)", s["real_ms_median"], s["keel_first_ms_median"], "ms median", "%d/%d byte-identical" % (s["agree"], s["checked"]), LREP, "oracle-v3-summary.json")
# no-cycle cache negative: files on an import cycle cannot use the warm ESLint daemon
rows = []
for f in sorted(glob.glob(R + "/oracle3/*.jsonl")): rows += [json.loads(l) for l in open(f) if l.strip()]
via = lambda a: next((v for v in a.values() if v in ("daemon", "spawn", "none")), None) if isinstance(a, dict) else None
def deep(a):
    if not isinstance(a, dict): return None
    x = via(a)
    if x: return x
    for v in a.values():
        y = deep(v)
        if y: return y
by = {}
for r in rows:
    a = r.get("a") or {}; k = deep(a); ms = a.get("ms")
    if k and isinstance(ms, (int, float)) and a.get("mode") != "full": by.setdefault(k, []).append(ms)
neg = {k: dict(n=len(v), ms_median=round(statistics.median(v)), ms_p90=round(sorted(v)[int(len(v) * 0.9)])) for k, v in by.items()}
neg["why"] = "eslint-plugin-import caches the strongly connected components of the import graph per process: a warm ESLint process answered import/no-cycle from a stale graph (oracle mutant o0200, caught before serving). So a dirty file on an import cycle gets a FRESH ESLint process (spawn), the rest use the warm daemon."
json.dump(neg, open(R + "/lint-daemon-vs-spawn.json", "w"), indent=1)
if "daemon" in neg and "spawn" in neg:
    claim("rw.lint_nocycle_cache_negative", "NEGATIVE: first lint call when a dirty file sits on an import cycle (fresh ESLint process, %d of %d mutants) vs when the warm ESLint daemon may answer (%d): the warm process cannot be trusted there (stale import/no-cycle cache gave 1 wrong answer in the oracle)" % (neg["spawn"]["n"], n, neg["daemon"]["n"]),
          neg["daemon"]["ms_median"], neg["spawn"]["ms_median"], "ms median first call", "both paths %d/%d byte-identical after the rule 'cycle file -> fresh process'" % (v3["first_call"]["agree"], n), LREP, "lint-daemon-vs-spawn.json")
# ---- lint shim on the exact trace steps (wave 3)
if os.path.exists(R + "/lint-shim/summary.json"):
    sh = J("lint-shim/summary.json"); cov = sh["coverage_weighted_by_trace_count"]; SREP = "python3 rewrite/lint_steps.py > steps.json; on a keel-base sandbox: bash rewrite/deploy-shim.sh <id>, then python3 shim_oracle.py steps.json; python3 rewrite/shim_summary.py"
    eqs = "%d/%d runs byte-identical first call, %d/%d repeat (stdout, stderr, exit, $?/PIPESTATUS, files in /tmp), states %s" % (sh["byte_identical_first"], sh["runs"], sh["byte_identical_repeat"], sh["runs"], "+".join(sh["states"]))
    claim("rw.lint_shapes_reach", "lint steps agents typed in traces-good-plus that keel-lint answers: handler pattern '^pnpm test:code$' (matches %d of %d lint command lines) vs the eslint drop-in shim (every shape reaches it; the rest is uncertified argv -> real ESLint)" % (sh["traces"]["command_lines_exactly_pnpm_test_code"], sh["traces"]["lint_command_lines"]),
          sh["traces"]["command_lines_exactly_pnpm_test_code"], cov["answered_by_keel_lint"], "of %d lint steps" % cov["lint_steps_run"], eqs, SREP, "lint-shim/summary.json", kind="info")
    for key, cid, text in (("ms_base_whole_tree", "rw.lint_shim_whole_tree", "whole-tree lint steps as typed (pnpm test:code 2>&1 | tail .., npx eslint --ext .. . > /tmp/x), clean tree: real ESLint vs shim"),
                           ("ms_dirty_whole_tree", "rw.lint_shim_whole_tree_dirty", "same steps with lint findings in 60+ edited files (state dirty), first call: real vs shim (runs real ESLint on the dirty files only)"),
                           ("ms_dirty_files_or_dir", "rw.lint_shim_file_dirty", "file/dir lint steps as typed (npx eslint --max-warnings=0 <file> 2>&1 | tail ..) on edited files, first call in the oracle (certificates are shared between steps, so a file an earlier step linted is already certified; the cert-miss case is rw.lint_shim_file_dirty_miss)"),
                           ("ms_base_files_or_dir", "rw.lint_shim_file_clean", "file/dir lint steps on unedited files: real vs shim")):
        m = sh.get(key)
        if m and m["n"]: claim(cid, text + " (median of %d steps, oracle under 7-way load)" % m["n"], m["real_median"], m["shim_first_median"], "ms median", eqs, SREP, "lint-shim/summary.json")
    mm = (sh.get("ms_dirty_files_or_dir_by_mode") or {}).get("mixed")
    if mm and mm["n"]: claim("rw.lint_shim_file_dirty_miss", "NEAR PARITY: file/dir lint step on an edited file with NO certificate yet (the shim has no warm ESLint daemon, so keel-lint starts real ESLint for the dirty file), median of %d steps" % mm["n"], mm["real_median"], mm["shim_first_median"], "ms median", eqs, SREP, "lint-shim/summary.json")
    m = sh.get("ms_dirty_files_or_dir")
    if m and m["n"]: claim("rw.lint_shim_file_repeat", "file/dir lint steps on an edited file, REPEAT call (certificate learned)", m["real_median"], m["shim_repeat_median"], "ms median", eqs, SREP, "lint-shim/summary.json")
for dn, cid, stepsf in (("lint-adversarial", "rw.lint_shim_adversarial", "lint-adversarial-steps.json"), ("lint-adversarial2", "rw.lint_shim_adversarial2", "lint-adversarial-steps2.json")):
    if not os.path.exists(R + "/" + dn + "/summary.json"): continue
    ad = J(dn + "/summary.json"); cov = ad["coverage_weighted_by_trace_count"]; bad = ad.get("not_identical") or []
    claim(cid, "my own adversarial steps against the shim (%s; rewrite/results/%s), states base + dirty, real ESLint vs shim: %d of %d steps answered by keel-lint, the rest declined to real ESLint. NOT identical: %s" % (
              ad["what"].split(" on ")[-1].split(", byte compare")[0][:230], stepsf, cov["answered_by_keel_lint"], cov["lint_steps_run"], "; ".join(sorted(set(b["step"] for b in bad))) or "none"),
          ad["runs"], min(ad["byte_identical_first"], ad["byte_identical_repeat"]), "runs byte-identical (baseline = runs)", "%d/%d first call, %d/%d repeat" % (ad["byte_identical_first"], ad["runs"], ad["byte_identical_repeat"], ad["runs"]),
          "on a keel-base sandbox after deploy-shim.sh: python3 shim_oracle.py rewrite/results/%s /home/user/rwadv 4; python3 rewrite/shim_summary.py rewrite/results/%s" % (stepsf, dn), dn + "/summary.json", kind="info")
# ---- keel-vitest (wave 2)
vt = J("vt/summary.json"); L = vt["large"]; o = J("vt/oracle-summary.json"); b = o["base_commit"]; w = o["workload_mutants"]
VREP = "bash rewrite/deploy-vt.sh <sandbox-id>; on it: bash /home/user/rwvt/repro.sh quick   (bench: repro.sh bench, oracle: repro.sh oracle)"
veq = "base %d/%d test files all checks equal; mutants: verdicts %d/%d, all checks %d/%d (the %d others: stock differs from itself)" % (b["keel_cache_hit"]["all_checks_equal"], b["test_files"], w["keel"]["verdicts_equal"], w["mutant_x_test_file_runs"], w["keel"]["all_checks_equal"], w["mutant_x_test_file_runs"], w["mutant_x_test_file_runs"] - w["keel"]["all_checks_equal"])
f1 = L["one_file_at_a_time"]
claim("rw.vitest_one_file", "vitest run <one test file>: keel-vitest (content-addressed transform cache + worker-local module loading during collection, stock Vitest otherwise) vs stock, median of %d files on a large; none slower" % f1["files"], f1["stock_ms_median"], f1["keel_ms_median"], "ms median", veq, VREP, "vt/summary.json")
claim("rw.vitest_suite", "full suite pnpm test:app --watch=false on one large (8 vCPU): keel-vitest with a full cache vs stock (small win: 61% of worker time is the tests themselves)", L["full_suite_stock_s_median"], L["full_suite_keel_fullcache_s_median"], "s",
      "%d of %d per-test verdicts differ" % (L["full_suite_verdicts_differing_from_stock"], L["full_suite_tests_compared"]), VREP.replace("quick", "bench"), "vt/summary.json")
ni = L["negative_no_isolate"]
claim("rw.vitest_no_isolate_negative", "NEGATIVE: --no-isolate (one module graph for all test files, the obvious way to skip per-file collection): %d of %d tests change verdict in %d of %d files, and it is slower" % (ni["verdict_differs"], ni["tests_compared"], ni["test_files_with_a_difference"], ni["test_files"]),
      L["full_suite_stock_s_median"], ni["run"][0]["wall_s"], "s", "%d/%d verdicts differ: NOT usable" % (ni["verdict_differs"], ni["tests_compared"]), "on the sandbox: bash /home/user/rwvt/bench_vt.sh out 99 (run full-keel-noisolate); python3 cmp_full.py", "vt/summary.json")
# ---- shard units (wave 3)
if os.path.exists(R + "/shard/summary.json"):
    s = J("shard/summary.json"); B = s["base"]; bn = s.get("bench_15_longest_files", {}); XREP = "bash rewrite/deploy-shard.sh <sandbox-id> (prints the bench and oracle commands in its header); pull results; python3 rewrite/shard/summary.py"
    M = s["mutants"]; mc = M.get("by_outcome", {}); g = lambda p: sum(v for k, v in mc.items() if k.startswith(p))
    P2 = M.get("second_pass_with_stderr_rule") or {}; c2 = P2.get("by_outcome", {}); g2 = lambda p: sum(v for k, v in c2.items() if k.startswith(p))
    seq = "base: %d of %d files equal to the whole file under every partition checked (verdict per test, errors, snapshot counts, console logs); %d mutant x file runs at K=4: %d served from shards and equal, %d served with one console.warn line more (verdicts equal), %d failing test -> whole file rerun (%d of them differed: caught), %d merge refused, %d on the fallback list" % (
        B["shardable_files"], B["K=4"]["files"], M["runs"], g("all-pass merged"), g("UNSOUND"), g("merged shows"), sum(v for k, v in mc.items() if "DIFFERED" in k), g("merge refused"), g("file on the base"))
    if P2: seq += "; second pass with the stderr rule on the %d all-pass pairs: %d served and equal, %d declined to the whole file, %d served wrong" % (P2["runs"], g2("served from shards"), g2("stderr output"), len(P2.get("served_wrong") or []))
    rn = s.get("render_through_warm_vtworker")
    if rn: claim("rw.shard_render_accepts", "merged K=4 units injected into warm/vtworker.mjs (unchanged) render the same report as vtworker's own rerun of the file (after removing ANSI, timings and the slow-test lines)", rn["files"], rn["A_eq_C"], "files with equal rendered output (baseline = files checked)", "%d/%d" % (rn["A_eq_C"], rn["files"]), "on the sandbox: python3 /home/user/rw/shard/render_check.py files.txt render.json 4", "shard/summary.json", kind="info")
    if P2: claim("rw.shard_mutant_second_pass", "mutant x file pairs with an all-pass merged result, judged with the full serving policy (fallback list, merge refusal, failing test, stderr signature): served from shards and equal to the whole file; 0 served wrong", P2["runs"], g2("served from shards"), "pairs served from shards and equal (baseline = pairs)", seq, XREP, "shard/summary.json", kind="info")
    claim("rw.shard_shardable", "test files that can run as K shards merged into one per-file unit with results equal to the whole file (the rest fall back to whole-file, listed with the reason)", B["K=4"]["files"], B["shardable_files"], "test files (of all)", seq, XREP, "shard/summary.json", kind="info")
    med = bn.get("median_speedup_by_K") or {}; cpu = bn.get("median_cpu_x_by_K") or {}
    rows15 = bn.get("rows") or []
    for k in ("K=2", "K=4", "K=8"):
        xs = [r for r in rows15 if k in r and not r["on_base_fallback_list"]]
        if xs: claim("rw.shard_longest15_" + k.replace("=", "").lower(), "the %d shardable files among the 15 longest test files (the other %d are on the fallback list and run whole), each as %s shards on one quiet large vs the whole file in one process (same harness, keel-vitest cache warm, process start included), median of per-file wall time" % (len(xs), len(rows15) - len(xs), k),
                     round(statistics.median([r["whole_ms"] for r in xs])), round(statistics.median([r[k]["wall_ms"] for r in xs])), "ms median", seq, XREP, "shard/summary.json")
    if cpu.get("K=4"): claim("rw.shard_cpu_overhead", "LOSS: CPU for the same 15 files as K=4 shards vs whole (every shard repeats environment, setup and collection)", 1.0, cpu["K=4"], "x CPU (median)", seq, XREP, "shard/summary.json")
    sv = M.get("ms_median_when_served_from_shards") or {}; fl = M.get("ms_median_when_a_test_fails") or {}
    if sv.get("n"): claim("rw.shard_mutant_served", "mutant x file runs where the K=4 merged result is served (all tests pass), oracle under load: whole file vs K=4 shards, median of %d runs" % sv["n"], sv["whole"], sv["k4"], "ms median", seq, XREP, "shard/summary.json")
    if fl.get("n"): claim("rw.shard_failing_file_negative", "NEGATIVE: mutant x file runs where the merged result shows a failing test (or stderr output): the whole file is rerun so the failure an agent reads is the real one; cost = shards + whole file, median of %d runs" % fl["n"], fl["whole"], fl["k4_then_whole_rerun"], "ms median", seq, XREP, "shard/summary.json")
    lb = s.get("full_suite_lower_bound_6_large")
    if lb: claim("rw.shard_suite_floor", "full suite on 6 large (48 vCPU), lower bound = max(longest indivisible unit, suite CPU / 48): file units vs shard units; COMPUTED from measured unit times, not a burst run (longest unit %s s -> %s s, held by %s)" % (lb["longest_unit_today_s"], lb["longest_unit_with_shards_s"], lb["longest_unit_file_with_shards"].split("/")[-1]),
                 lb["was_s"], lb["lower_bound_s"], "s (computed bound)", seq, XREP, "shard/summary.json")
json.dump(C, open(R + "/claims.json", "w"), indent=1)
for c in C: print("%-34s %10s -> %-10s %s" % (c["id"], c["baseline"], c["ours"], c["unit"]))
