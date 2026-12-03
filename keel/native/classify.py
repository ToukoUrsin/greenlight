#!/usr/bin/env python3
"""Classify tsc vs tsgo disagreements from oracle_run.py results.
usage: classify.py results.jsonl [summary.json]
A diagnostic = (file, line, col, code, message incl. indented continuation lines). Outputs (after workload/normalize.py
typecheck normalisation) are compared at four levels:
  identical     exit equal and normalised output byte-identical
  reordered     same multiset of full diagnostics, different order
  wording       same (file,line,col,code) multiset, some message text differs
  location      same (file,code) multiset, some line/col differs
  errorset      different set of (file,code)  [tsgo-extra / tsgo-missing]
  VERDICT       exit code differs (the only class that would change what an agent believes)"""
import json, re, sys, collections, os
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "workload"))
from normalize import normalize
D = re.compile(r"^(\S[^(]*)\((\d+),(\d+)\): (error|warning) (TS\d+): (.*)$")
def diags(out):
    res = []
    for l in out.split("\n"):
        m = D.match(l)
        if m: res.append([m.group(1), int(m.group(2)), int(m.group(3)), m.group(5), m.group(6)])
        elif l.startswith(" ") and res: res[-1][4] += "\n" + l
        elif l.strip(): res.append(["", 0, 0, "RAW", l])
    return res
def classify(r):
    a, b = r["tsc"], r["tsgo"]
    na, nb = normalize("typecheck", a["out"]), normalize("typecheck", b["out"])
    if a["exit"] != b["exit"] and (a["exit"] == 0) != (b["exit"] == 0): return "VERDICT", {}
    if na == nb: return "identical", {}
    da, db = diags(na), diags(nb)
    if sorted(map(tuple, da)) == sorted(map(tuple, db)): return "reordered", {}
    la = collections.Counter(tuple(d[:4]) for d in da); lb = collections.Counter(tuple(d[:4]) for d in db)
    if la == lb: return "wording", {"codes": sorted(set(d[3] for d in da if tuple(d) not in set(map(tuple, db))))}
    fa = collections.Counter((d[0], d[3]) for d in da); fb = collections.Counter((d[0], d[3]) for d in db)
    if fa == fb: return "location", {}
    extra = fb - fa; missing = fa - fb
    return "errorset", {"tsgo_extra": sorted(set(c for _, c in extra)), "tsgo_missing": sorted(set(c for _, c in missing)), "n_tsc": len(da), "n_tsgo": len(db)}
rows = [json.loads(l) for l in open(sys.argv[1])]
tab = collections.defaultdict(collections.Counter); ex = collections.defaultdict(list); codes = collections.Counter()
ms = {"tsc": [], "tsgo": []}
for r in rows:
    k, info = classify(r)
    r["verdict"] = k; r["info"] = info
    tab[r["class"]][k] += 1; tab["ALL"][k] += 1
    ex[k].append(r["id"])
    for c in info.get("codes", []): codes["wording " + c] += 1
    for c in info.get("tsgo_extra", []): codes["extra " + c] += 1
    for c in info.get("tsgo_missing", []): codes["missing " + c] += 1
    ms["tsc"].append(r["tsc"]["ms"]); ms["tsgo"].append(r["tsgo"]["ms"])
    tab[r["class"]]["tsc_fail" if r["tsc"]["exit"] else "tsc_pass"] += 1
order = ["identical", "reordered", "wording", "location", "errorset", "VERDICT", "tsc_pass", "tsc_fail"]
print("%-24s " % "class" + " ".join("%9s" % o for o in order))
for c in sorted(tab):
    print("%-24s " % c + " ".join("%9d" % tab[c][o] for o in order))
print("codes:", dict(codes.most_common(30)))
med = lambda xs: sorted(xs)[len(xs) // 2]
print("median ms under oracle load: tsc %d tsgo %d (n=%d)" % (med(ms["tsc"]), med(ms["tsgo"]), len(rows)))
if len(sys.argv) > 2:
    json.dump({"n": len(rows), "table": {c: dict(v) for c, v in tab.items()}, "codes": dict(codes), "examples": {k: v[:15] for k, v in ex.items()},
               "per_case": {r["id"]: [r["class"], r["verdict"], r["info"], r["tsc"]["exit"], r["tsgo"]["exit"]] for r in rows}}, open(sys.argv[2], "w"), indent=1)
