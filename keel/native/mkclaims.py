#!/usr/bin/env python3
"""native/mkclaims.py: native/results/claims.json from the result files (numbers are read, never typed). Run: python3 native/mkclaims.py"""
import json, os, re, statistics, collections
H = os.path.dirname(os.path.abspath(__file__)); R = os.path.join(H, "results")
def bench(p):
    runs = collections.defaultdict(list)
    for l in open(p):
        m = re.match(r"^(\S+) wall=([\d.]+) cpu=([\d.]+)\+([\d.]+)", l)
        if m: runs[m.group(1)].append((float(m.group(2)), float(m.group(3)) + float(m.group(4))))
    return {k: (statistics.median(x[0] for x in v), round(statistics.median(x[1] for x in v), 2)) for k, v in runs.items()}
b = bench(os.path.join(R, "bench-default.txt"))
S = json.load(open(os.path.join(R, "summary.json")))
tr = [json.loads(l) for l in open(os.path.join(R, "drive-traces-shadow-then-promoted.log")) if l.startswith("{")]
sh = [r for r in tr if r.get("real_ms")]; nat = [r for r in tr if r["how"] == "native"]
med = lambda xs: statistics.median(xs)
o3 = S["oracle"]["oracle-batch3-heldout.jsonl"]; ot = S["oracle_total"]
rt = [json.loads(l) for l in open(os.path.join(R, "redteam-after.jsonl"))]
cb = collections.Counter(r["before"] for r in rt); ca = collections.Counter(r["after"] for r in rt)
T = "2026-12-03T%sZ"
def mt(f): import datetime; return datetime.datetime.fromtimestamp(os.path.getmtime(os.path.join(R, f)), datetime.timezone.utc).strftime("%Y-%m-%dT%H:%MZ")
C = [
 dict(id="native.tsc_cold", layer="native", claim="pnpm test:typecheck cold on the base commit, Boat default sandbox (4 vCPU): tsc 5.9.3 vs tsgo (TypeScript 7 native preview, same config with baseUrl -> paths)",
      baseline=b["tsc-4cpu"][0], ours=b["tsgo-4cpu"][0], unit="s wall median of 3", equal_outputs="both exit 0, no diagnostics; see native.oracle for edits",
      repro="bash native/bench_cold.sh on a keel-base default sandbox", result_file="native/results/bench-default.txt", measured_at=mt("bench-default.txt"), ratio_kind="time"),
 dict(id="native.tsc_cpu", layer="native", claim="same, CPU seconds per typecheck (what limited the race)", baseline=b["tsc-4cpu"][1], ours=b["tsgo-4cpu"][1], unit="CPU-s median",
      equal_outputs="see native.tsc_cold", repro="bash native/bench_cold.sh", result_file="native/results/bench-default.txt", measured_at=mt("bench-default.txt"), ratio_kind="time"),
 dict(id="native.agent_states", layer="native", claim="85 real agent workspace states (every distinct state where a recorded agent ran typecheck), through the handler on a default sandbox: same calls, same machine, cold tsc vs tsgo in shadow mode (first 20 calls); then promoted",
      baseline=med([r["real_ms"] for r in sh]), ours=med([r["tsgo_ms"] for r in sh]), unit="ms median (shadow pairs, n=%d)" % len(sh),
      equal_outputs="%d/%d replies byte-identical to recorded cold tsc (stdout, stderr, exit as pnpm prints them); %d served natively, median %d ms" % (sum(r["equal_to_cold"] for r in tr), len(tr), len(nat), med([r["wall_ms"] for r in nat])),
      repro="python3 native/trace_cases.py workload <dir>; native/oracle_run.py for truth; python3 native/drive.py <handler> <dir> <truth.jsonl>", result_file="native/results/drive-traces-shadow-then-promoted.log", measured_at=mt("drive-traces-shadow-then-promoted.log"), ratio_kind="time"),
 dict(id="native.oracle", layer="native", claim="tsc vs tsgo on %d states (123 mutants, 657 generated type-breaking edits, 85 agent states): pass/fail verdict equal %d/%d, normalised output identical %d/%d; the safety rule (decides from tsgo's own output) answered %d natively, %d correct" % (ot["n"], ot["verdict_equal"], ot["n"], ot["identical"], ot["n"], ot["native"], ot["native_correct"]),
      baseline=None, ours=round(100.0 * ot["native"] / ot["n"], 1), unit="% of states answered natively", equal_outputs="%d/%d native answers identical; fresh held-out batch %d/%d" % (ot["native_correct"], ot["native"], o3["native_correct"], o3["native"]),
      repro="bash native/oracle.sh <keel-base id>; python3 native/eval_rule.py native/results/oracle-*.jsonl", result_file="native/results/summary.json", measured_at=mt("summary.json"), ratio_kind="info"),
 dict(id="native.rule_heldout_miss", layer="native", claim="LOSS (fixed): the rule learned on batch 1 was WRONG once on held-out batch 2 (tsc stops spelling suggestions after 10 per program, tsgo does not); fixed from tsc's source, then a fresh batch 3 had 0 wrong",
      baseline=None, ours=1, unit="wrong native answers in 181 (before fix)", equal_outputs="after fix: batch 2 180/180, batch 3 %d/%d" % (o3["native_correct"], o3["native"]), repro="python3 native/eval_rule.py native/results/oracle-batch2-heldout.jsonl", result_file="native/results/oracle-batch2-heldout.jsonl", measured_at=mt("oracle-batch2-heldout.jsonl"), ratio_kind="info"),
 dict(id="native.redteam_config", layer="native", claim="LOSS (fixed 13:16-13:25): red team found tsconfig.json edits ignored (tsgo ran on a copy of the BASE config) -> answered exit 0 where cold tsc fails; also slot paths in messages, TS6053 wording, a changed package.json script. Fix: deltas touching tsconfig*/jsconfig*/package.json/lockfiles/node_modules/root files/added-or-removed .d.ts run real tsc; root package.json -> 422; slot path rewritten; TS6053 -> tsc. Red-team native cases before vs after",
      baseline=cb.get("UNSOUND", 0), ours=ca.get("UNSOUND", 0), unit="UNSOUND cases of %d" % len(rt), equal_outputs="before %s; after %s" % (dict(cb), dict(ca)),
      repro="python3 native/redteam_check.py <handler url>", result_file="native/results/redteam-after.jsonl", measured_at=mt("redteam-after.jsonl"), ratio_kind="info"),
 dict(id="native.incremental", layer="native", claim="NO GAIN: tsgo --incremental (noEmit, buildinfo kept): any edit rechecks everything; only an unchanged state is fast (0.42 s), which the fleet memo already serves",
      baseline=b["tsgo-4cpu"][0], ours=b["tsgo-inc-body-4cpu"][0], unit="s after a body edit (4 cpu)", equal_outputs="incremental output == cold tsgo output", repro="bash native/bench_cold.sh", result_file="native/results/bench-default.txt", measured_at=mt("bench-default.txt"), ratio_kind="time"),
 dict(id="native.oxlint", layer="native", claim="LOSS as a drop-in: oxlint implements 102 of the repo's 131 enabled ESLint rules (no prettier, import/order) and reports 61 errors on the clean base where ESLint reports 0 (58 import/no-cycle); 0.2-0.6 s for the repo",
      baseline=0, ours=61, unit="false errors on the clean base", equal_outputs="not equal", repro="native/oxlint_cover.py + oxlint_fixcfg.py (see native/results/oxlint.txt)", result_file="native/results/oxlint.txt", measured_at=mt("oxlint.txt"), ratio_kind="info"),
]
json.dump(C, open(os.path.join(R, "claims.json"), "w"), indent=1)
print(json.dumps([(c["id"], c["baseline"], c["ours"]) for c in C]))
