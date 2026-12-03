#!/usr/bin/env python3
"""python3 rewrite/shim_summary.py [rewrite/results/lint-shim] -> summary.json from results.jsonl (rewrite/shim_oracle.py)."""
import collections, json, os, statistics, sys
D = sys.argv[1] if len(sys.argv) > 1 else os.path.join(os.path.dirname(os.path.abspath(__file__)), "results", "lint-shim")
rows = [json.loads(l) for l in open(D + "/results.jsonl") if l.strip()]
own = os.path.exists(D + "/steps.json")   # a results dir with its own steps.json (lint-adversarial) is not the trace run
steps = json.load(open(D + "/steps.json" if own else D + "/../lint-steps.json"))
ran = [r for r in rows if "equal" in r]; skipped = [r for r in rows if r.get("skipped")]; errs = [r for r in rows if r.get("error")]
med = lambda xs: round(statistics.median(xs)) if xs else None
full = lambda r: "." in r["args"] and len([a for a in r["args"] if not a.startswith("-") and a != ".js,.ts,.tsx"]) == 1
out = dict(what="real node_modules/.bin/eslint vs the keel eslint drop-in shim bound over it, same path, own mount namespace, on " + (steps.get("what", "the steps in steps.json") if own else "every lint step agents typed in workload/traces-good-plus (verbatim, with pipes/redirects)") + ", byte compare of stdout, stderr, exit, $?/PIPESTATUS line and files left in /tmp",
           traces=dict((k, v) for k, v in steps.items() if k != "steps"),
           handler_pattern_before=None if own else "^pnpm test:code$ matches %d of %d lint command lines" % (steps["command_lines_exactly_pnpm_test_code"], steps["lint_command_lines"]),
           states=sorted(set(r["state"] for r in ran)), runs=len(ran), byte_identical_first=sum(r["equal"] for r in ran), byte_identical_repeat=sum(r["equal_repeat"] for r in ran),
           skipped=[dict(step=r["step"], why=r["skipped"]) for r in skipped if r["state"] == "base"], errors=len(errs))
out["not_identical"] = [dict(state=r["state"], step=r["step"], mode=r["mode"], note=r.get("note")) for r in ran if not (r["equal"] and r["equal_repeat"])]
b = [r for r in ran if r["state"] == "base"]
tot = sum(r["n"] for r in b)
nat = sum(r["n"] for r in b if r["mode"] in ("native", "mixed"))
out["coverage_weighted_by_trace_count"] = dict(lint_steps_run=tot, reach_the_shim=sum(r["n"] for r in b if r["shim_calls"] >= 1), answered_by_keel_lint=nat,
    real_eslint_fallback=dict(collections.Counter()), )
fb = collections.Counter()
for r in b:
    if r["mode"] not in ("native", "mixed"): fb[(r.get("reason") or str(r["mode"])) + " | e.g. " + " ".join(r["args"])[:90]] += r["n"]
fbr = collections.Counter()
for r in b:
    if r["mode"] not in ("native", "mixed"):
        a = r["args"]; paths = [x for x in a if not x.startswith("-") and x != ".js,.ts,.tsx" and not (a[a.index(x) - 1] in ("--ext", "--resolve-plugins-relative-to", "--max-warnings") if a.index(x) else False)]
        fbr["--resolve-plugins-relative-to" if "--resolve-plugins-relative-to" in a else "more than one path" if len(paths) > 1 else "directory without --ext" if "--ext" not in a and paths and not paths[0].endswith((".ts", ".tsx", ".js")) else "other flags: " + " ".join(x for x in a if x.startswith("-"))] += r["n"]
if own:   # own steps: count by the reason keel-lint gave over both states (the launcher was never called = the shim declined before keel-lint, or no eslint ran)
    fbr = collections.Counter((str(r.get("reason") or "shim passed straight to real ESLint (env / cwd / inner call) or no eslint call").split(":")[0]) for r in ran if r["mode"] not in ("native", "mixed"))
    out["answered_by_keel_lint_runs_both_states"] = sum(1 for r in ran if r["mode"] in ("native", "mixed"))
out["coverage_weighted_by_trace_count"]["real_eslint_fallback"] = dict(fbr)
for st in out["states"]:
    for name, sel in (("whole_tree", [r for r in ran if r["state"] == st and full(r) and r["mode"] in ("native", "mixed")]), ("files_or_dir", [r for r in ran if r["state"] == st and not full(r) and r["mode"] in ("native", "mixed")]),
                      ("fallback_to_real", [r for r in ran if r["state"] == st and r["mode"] not in ("native", "mixed")])):
        out["ms_%s_%s" % (st, name)] = dict(n=len(sel), real_median=med([r["real_ms"] for r in sel]), shim_first_median=med([r["shim_ms"] for r in sel]), shim_repeat_median=med([r["shim_repeat_ms"] for r in sel]),
                                           real_sum_s=round(sum(r["real_ms"] for r in sel) / 1000, 1), shim_first_sum_s=round(sum(r["shim_ms"] for r in sel) / 1000, 1))
# edited file with a certificate miss (mode mixed: keel-lint started real ESLint for the dirty file) vs a hit (mode native)
sel = [r for r in ran if r["state"] == "dirty" and not full(r)]
out["ms_dirty_files_or_dir_by_mode"] = {m: dict(n=len(x), real_median=med([r["real_ms"] for r in x]), shim_first_median=med([r["shim_ms"] for r in x]), shim_repeat_median=med([r["shim_repeat_ms"] for r in x]))
                                        for m in ("mixed", "native") for x in [[r for r in sel if r["mode"] == m]]}
p1 = os.path.join(D, "results.pass1.jsonl")
if os.path.exists(p1):
    bad = [json.loads(l) for l in open(p1) if l.strip()]; bad = [r for r in bad if not r.get("skipped") and not (r.get("equal") and r.get("equal_repeat"))]
    out["first_pass_not_identical_then_rerun"] = dict(rows=[dict(state=r["state"], step=r["step"]) for r in bad],
        why="rows that stayed different are in not_identical; the dirty-state row was the harness (the state directory was still being written when the first worker copied it; states are now built before the workers start)" if own else "harness, not the shim: (a) the REAL run printed Corepack's one-time '! Corepack is about to download pnpm' notice (first pnpm use, parallel jobs); (b) bash's own 'No such file' message names the step script, whose path differed between the two variants. Fixed in shim_oracle.py (same script path), those rows rerun (shim_rerun.sh): identical.")
out["note"] = "oracle ran 7 jobs at once on one large (8 vCPU): times are under load on both sides; process start of npx/pnpm (0.2-0.7 s) is in both"
json.dump(out, open(D + "/summary.json", "w"), indent=1); print(json.dumps(out, indent=1)[:7000])
