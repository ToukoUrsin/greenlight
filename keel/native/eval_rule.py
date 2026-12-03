#!/usr/bin/env python3
"""native/eval_rule.py results.jsonl [...]: coverage and precision of rule.py (answer natively only when SAFE).
precision counts a native answer correct only if normalised output is byte-identical AND tsc's exit == tsc_exit(tsgo exit)."""
import json, sys, os, collections
here = os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0, here); sys.path.insert(0, os.path.join(here, "..", "workload"))
from normalize import normalize
import rule
for path in sys.argv[1:]:
    rows = [json.loads(l) for l in open(path)]
    agg = collections.Counter(); reasons = collections.Counter(); wrong = []
    byclass = collections.defaultdict(collections.Counter)
    for r in rows:
        same = normalize("typecheck", r["tsc"]["out"]) == normalize("typecheck", r["tsgo"]["out"]) and r["tsc"]["exit"] == rule.tsc_exit(r["tsgo"]["exit"])
        w = rule.why_unsafe(r["tsgo"]["exit"], r["tsgo"]["out"])
        agg["identical" if same else "differs"] += 1
        if w is None:
            agg["native"] += 1; byclass[r["class"]]["native"] += 1
            if same: agg["native_ok"] += 1
            else: wrong.append(r["id"])
        else:
            reasons[w] += 1; byclass[r["class"]]["fallback"] += 1
            agg["fallback_needed" if not same else "fallback_unneeded"] += 1
    print(path, "n=%d" % len(rows), dict(agg))
    print("  coverage %.1f%%  precision %d/%d  wrong: %s" % (100.0 * agg["native"] / len(rows), agg["native_ok"], agg["native"], wrong))
    print("  fallback reasons", dict(reasons))
    print("  per class", {k: dict(v) for k, v in sorted(byclass.items())})
