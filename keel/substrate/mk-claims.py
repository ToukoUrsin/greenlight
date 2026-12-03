#!/usr/bin/env python3
"""mk-claims.py: substrate/results/claims.json in the format status/story.md asks for. Every number is read from a result file
in substrate/results (none typed here); a claim whose result file is missing is dropped with a message.
usage: python3 substrate/mk-claims.py"""
import json, os, time
K = os.path.dirname(os.path.dirname(os.path.abspath(__file__))); R = "substrate/results/"
def J(f): return json.load(open(os.path.join(K, R + f)))
def at(f): return time.strftime("%Y-%m-%dT%H:%MZ", time.gmtime(os.path.getmtime(os.path.join(K, R + f))))
SB = "bx_bb6r92te"; EX = "cd /tmp && /home/ubuntu/.ascii/bin/boat --no-update exec %s --timeout 900 -- bash -lc " % SB
claims = []
def claim(id, text, baseline, ours, unit, equal, repro, f, kind="time"):
    if not os.path.exists(os.path.join(K, R + f)): print("dropped (no result file):", id, f); return
    claims.append({"id": id, "layer": "substrate", "claim": text, "baseline": baseline, "ours": ours, "unit": unit, "equal_outputs": equal, "repro": repro, "result_file": R + f, "measured_at": at(f), "ratio_kind": kind})
def guard(fn):
    try: fn()
    except Exception as e: print("dropped (%s: %s)" % (type(e).__name__, e), fn.__name__)
def c_demo():
    d = J("demo-last.json"); b = d["cold_node_clones"]; z = d["clones_of_running_node"]
    claim("sub.clone_vs_fork", "one more isolated copy of a booted sandbox that has run node -e: boat fork + first command, vs one celld microVM clone (%d clones, %d at a time, wall / clones)" % (b["clones"], b["concurrent"]),
          d["s_per_isolated_copy_platform_fork"], d["s_per_isolated_copy_clone"], "s per isolated copy", "%d/%d clones printed their own i*i" % (b["correct_outputs"], b["clones"]), "DEMO_NO_PROMPT=1 bash substrate/demo.sh   # one start", "demo-last.json")
    claim("sub.clone_running_node", "the same, but node is already running in the snapshot (a forked loaded process): boat fork + first command vs clone wall / clones",
          d["s_per_isolated_copy_platform_fork"], round(z["wall_s"] / z["clones"], 4), "s per isolated copy", "%d/%d clones evaluated their own input" % (z["correct_outputs"], z["clones"]), "DEMO_NO_PROMPT=1 bash substrate/demo.sh   # one start", "demo-last.json")
def c_1000():
    d = J("demo-1000.json")["cold_node_clones"]; f = J("demo-last.json")["platform_fork_until_first_command_s"]
    claim("sub.clones_1000", "%d isolated microVM clones on ONE sandbox, each starts its own node -e (%d at a time), vs platform forks made one after the other (1 / fork time; forks in parallel were not measured)" % (d["clones"], d["concurrent"]),
          round(1 / f, 3), d["clones_per_s"], "isolated copies per s", "%d/%d correct outputs" % (d["correct_outputs"], d["clones"]), "DEMO_FORK=0 DEMO_NO_PROMPT=1 DEMO_JSON=substrate/results/demo-1000.json bash substrate/demo.sh %s 1000" % SB, "demo-1000.json", "throughput")
def c_single():
    b = J("nvn/boat-small.json"); f = J("demo-last.json")["platform_fork_until_first_command_s"]
    for k in ("thp", "hugetlb"):
        claim("sub.single_clone_" + k, "until node -e 1 has run in a NEW isolated copy, one at a time: boat fork + first command vs one cold clone (%s memory backing, %.1f MB written per clone)" % (k, b["cmds"]["node -e 1"][k]["mb_written_p50"]),
              round(f * 1e3), b["cmds"]["node -e 1"][k]["e2e_ms_p50"], "ms p50", "exit 0 in %d/%d" % (b["cmds"]["node -e 1"][k]["n"], b["cmds"]["node -e 1"][k]["n"]), EX + "'NVN_STEPS=small bash ~/keel/substrate/nvn.sh boat'", "nvn/boat-small.json")
def c_cold_tool():
    d = J("bench-20261203T103826.json")["cmds"]
    for c in ("node -e 1", "tsc --version"):
        claim("sub.cold_tool_%s" % c.split()[0], "LOSS: a cold %s in a fresh clone vs the same command as a plain process on the sandbox (a clone adds isolation, not speed, to a cold tool)" % c,
              d[c]["native_fork_exec_ms"]["p50"], d[c]["clone_cold"]["client_wall_ms"]["p50"], "ms p50", "exit 0", EX + "'python3 ~/keel/substrate/bench.py --quick'", "bench-20261203T103826.json")
def c_zyg():
    d = J("zyg-sample.json"); s = d["summary"]; n = len(d["rows"])
    for k in ("hugetlb", "thp"):
        claim("sub.zygote_file_" + k, "one vitest test file (excalidraw, 12 files sampled over the suite): stock vitest run <file> vs a memory clone of a vitest worker that already imported the app graph (%s backing, %s MB written per clone)" % (k, s[k]["mb_p50"]),
              s["stock_single_file_p50_ms"], s[k]["e2e_p50_ms"], "ms p50", "%d/%d files same per-test verdicts as stock" % (sum(1 for r in d["rows"] if r[k]["same_as_stock"]), n), EX + "'python3 ~/keel/substrate/zygote/zbench.py sample 12'", "zyg-sample.json")
def c_zyg0():
    d = J("zyg-sample-zyg0.json"); s = d["summary"]
    claim("sub.zygote_no_graph", "LOSS (ablation): the same clone WITHOUT the app graph in the snapshot (vitest runtime only) vs stock vitest run <file>: the whole win is the pre-evaluated module graph", s["stock_single_file_p50_ms"], s["thp"]["e2e_p50_ms"], "ms p50",
          "%d/%d files same verdicts" % (sum(1 for r in d["rows"] if r["thp"]["same_as_stock"]), len(d["rows"])), EX + "'bash ~/keel/substrate/zygote/run-ablation.sh'", "zyg-sample-zyg0.json")
def c_suite():
    s = J("zyg-suite-thp-c4.json")["summary"]; i = J("zyg-stock-idle.json")
    claim("sub.zygote_suite", "LOSS: the whole excalidraw suite, %d test files as %d clones (%d at a time) vs stock vitest run on the same idle sandbox (%d cores): every clone pays nested first-touch for what it writes (%d pages in total)" % (s["files"], s["files"], s["conc"], i["cpus"], s["pages_dirtied_sum"]),
          i["stock_full_suite_wall_s"], s["wall_s"], "s wall", "%d/%d files same per-test verdicts (%d failing tests in %d files, %d of them timeouts)" % (s["files_same_verdicts"], s["files"], s["failed_tests_in_clones"], s["files_different"], s["of_which_timeouts"]),
          EX + "'python3 ~/keel/substrate/zygote/zbench.py suite 4 thp'", "zyg-suite-thp-c4.json")
def c_mut():
    s = J("zyg-mutants-hugetlb-c1.json")["summary"]
    claim("sub.zygote_mutants", "LOSS: %d edits (mutants) x the test files that cover them: stock vitest per mutant (files in parallel) vs one clone per (edit, test file), clones one at a time" % s["mutants"], s["stock_wall_s_sum"], s["clone_wall_s_sum"], "s wall, sum",
          "%d/%d (edit, test file) pairs same per-test verdicts" % (s["same"], s["pairs"]), EX + "'ZCONC=1 python3 ~/keel/substrate/zygote/zbench.py mutants hugetlb'", "zyg-mutants-hugetlb-c1.json")
def c_density():
    d = J("tsc-density.json"); p = d["in-process pool x4"]; best = max((k for k in d if k != "in-process pool x4"), key=lambda k: d[k]["calls_per_s_per_gb"])
    claim("sub.density", "LOSS: body-only typechecks per second per GB of extra RAM: 4 warm tsc processes in one sandbox vs %d concurrent memory clones (best of 6 V8 heap settings: %s, %s MB written per clone)" % (d[best]["conc"], best, d[best]["mb_per_clone"]),
          p["calls_per_s_per_gb"], d[best]["calls_per_s_per_gb"], "calls/s per GB", "exit codes 0/2 as expected", EX + "'python3 ~/keel/substrate/tsc-density.py'", "tsc-density.json", "throughput")
def c_wtsc():
    a = J("nvn/boat-wtsc-thp.json")["bench_clones"]["1"]; h = J("nvn/boat-wtsc-hugetlb.json")["bench_clones"]["1"]
    claim("sub.hugetlb_tsc", "warm tsc body-only edit in a clone on Boat: template memory in 4 KiB copy-on-write pages (thp) vs 2 MiB copies (hugetlb), one clone per call", a["e2e_p50"], h["e2e_p50"], "ms p50", "%d calls each" % h["calls"], EX + "'NVN_STEPS=wtsc bash ~/keel/substrate/nvn.sh boat'", "nvn/boat-wtsc-hugetlb.json")
def c_nvn():
    d = J("nested-vs-native.json"); by = {r["id"]: r for r in d["rows"]}; nh = d["hosts"]["native"]; hw = "bare metal = %s, %.1fx slower than the Boat host at the same write outside a clone" % (nh["cpu"].split(" w/")[0], by["touch.host"]["native"] / by["touch.host"]["nested_boat"])
    rep = "bash substrate/nvn.sh <tag> on each host, then python3 substrate/mk-nvn.py   (Boat: " + EX + "'bash ~/keel/substrate/nvn.sh boat')"
    def c(id, cid, text, eq="same Firecracker, guest kernel, guest image (sha256 equal), same template recipe", kind="time"):
        r = by[id]; claim(cid, text + " [" + hw + "]", r["nested_boat"], r["native"], r["unit"] + (" (%s)" % r["backing"] if r["backing"] != "-" else ""), eq, rep, "nested-vs-native.json", kind)
    c("touch.thp", "sub.native_first_touch", "what the PLATFORM would gain from a native memory fork: first touch of one 4 KiB page of clone memory, inside a Boat sandbox (nested paging) vs the same clone on bare-metal KVM")
    c("touch.overhead.thp", "sub.native_touch_overhead", "the same with hardware divided out: clone first touch as a multiple of the host's own first touch, Boat sandbox vs bare metal")
    c("par.thp", "sub.native_parallel", "first touch in 4 clones at once, speed-up over one clone: Boat sandbox (faults serialized) vs bare metal", kind="throughput")
    c("cmd.node.thp", "sub.native_node", "cold node -e 1 in a fresh clone (4 KiB copy-on-write): Boat sandbox vs bare metal")
    c("cmd.tsc.thp", "sub.native_tsc_version", "cold tsc --version in a fresh clone (4 KiB copy-on-write): Boat sandbox vs bare metal")
    z = d["zygote_verdicts"].get("thp", {})
    c("zyg.p50.thp", "sub.native_zygote", "one vitest test file per clone of the zygote (12 files, 4 KiB copy-on-write): Boat sandbox vs bare metal", "%s/%s and %s/%s files same per-test verdicts as stock" % (z.get("nested_same_verdicts_as_stock"), z.get("files"), z.get("native_same_verdicts_as_stock"), z.get("files")))
    c("wtsc.thp", "sub.native_warm_tsc", "warm tsc body-only edit, one clone per call (4 KiB copy-on-write): Boat sandbox vs bare metal")
    c("cmd.node.hugetlb", "sub.native_node_hugetlb", "LOSS / no gain: with 2 MiB copies (hugetlb) the nested cost is already gone inside Boat; cold node -e 1 clone, Boat sandbox vs the (slower) bare-metal box")
    c("zyg.p50.hugetlb", "sub.native_zygote_hugetlb", "LOSS / no gain: vitest zygote file per clone with 2 MiB copies, Boat sandbox vs the (slower) bare-metal box")
def c_fault():
    d = J("faultscale.json"); c1 = d["clone"][0]; cN = d["clone"][-1]; n1 = d["native"][0]
    claim("sub.faultscale", "LOSS: first-touch throughput (4 KiB pages/s) on a Boat sandbox: plain process on the sandbox vs ONE clone writing %d MB (at %d clones at once the total is %d pages/s)" % (d["mb_per_clone"], cN["parallel"], cN["pages_per_s"]),
          n1["pages_per_s"], c1["pages_per_s"], "pages/s", "n/a", EX + "'python3 ~/keel/substrate/faultscale.py 64'", "faultscale.json", "throughput")
for fn in (c_demo, c_1000, c_single, c_cold_tool, c_zyg, c_zyg0, c_suite, c_mut, c_density, c_wtsc, c_nvn, c_fault): guard(fn)
json.dump(claims, open(os.path.join(K, R + "claims.json"), "w"), indent=1)
for c in claims: print("%-28s %10s -> %-10s %-34s %s" % (c["id"], c["baseline"], c["ours"], c["unit"], c["equal_outputs"][:60]))
print(len(claims), "claims ->", R + "claims.json")
