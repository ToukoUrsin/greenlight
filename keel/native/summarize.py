#!/usr/bin/env python3
"""native/summarize.py: native/results/summary.json from the result files (nothing typed by hand).
Reads oracle-*.jsonl (tsc vs tsgo per edit), bench-*.txt (bench_cold.sh output), drive-*.log (handler end to end)."""
import glob, json, os, re, statistics, sys, collections
here = os.path.dirname(os.path.abspath(__file__)); R = os.path.join(here, "results")
sys.path.insert(0, here); sys.path.insert(0, os.path.join(here, "..", "workload"))
from normalize import normalize
import rule
out = {}
def bench(p):
    runs = collections.defaultdict(list)
    for l in open(p):
        m = re.match(r"^(\S+) wall=([\d.]+) cpu=([\d.]+)\+([\d.]+)", l)
        if m: runs[m.group(1)].append((float(m.group(2)), float(m.group(3)) + float(m.group(4))))
    return {k: {"n": len(v), "wall_s_median": statistics.median(x[0] for x in v), "cpu_s_median": round(statistics.median(x[1] for x in v), 2)} for k, v in runs.items()}
for size in ("default", "xlarge"):
    p = os.path.join(R, "bench-%s.txt" % size)
    if os.path.exists(p): out["bench_" + size] = bench(p)
sets = {}
for p in sorted(glob.glob(os.path.join(R, "oracle-*.jsonl"))):
    rows = [json.loads(l) for l in open(p)]
    s = collections.Counter()
    for r in rows:
        same = normalize("typecheck", r["tsc"]["out"]) == normalize("typecheck", r["tsgo"]["out"]) and r["tsc"]["exit"] == rule.tsc_exit(r["tsgo"]["exit"])
        s["n"] += 1; s["verdict_equal"] += (r["tsc"]["exit"] == 0) == (r["tsgo"]["exit"] == 0); s["identical"] += same
        if rule.why_unsafe(r["tsgo"]["exit"], r["tsgo"]["out"]) is None:
            s["native"] += 1; s["native_correct"] += same
        s["tsc_fail"] += r["tsc"]["exit"] != 0
    sets[os.path.basename(p)] = dict(s)
out["oracle"] = sets
tot = collections.Counter()
for v in sets.values(): tot.update(v)
out["oracle_total"] = dict(tot)
for p in sorted(glob.glob(os.path.join(R, "drive-*.log"))):
    rows = [json.loads(l) for l in open(p) if l.startswith("{")]
    d = {}
    for how in sorted(set(r["how"] for r in rows), key=str):
        xs = sorted(r["wall_ms"] for r in rows if r["how"] == how)
        d[str(how)] = {"n": len(xs), "equal_to_cold": sum(r["equal_to_cold"] for r in rows if r["how"] == how), "median_ms": xs[len(xs) // 2]}
    out[os.path.basename(p)] = d
json.dump(out, open(os.path.join(R, "summary.json"), "w"), indent=1)
print(json.dumps(out, indent=1))
