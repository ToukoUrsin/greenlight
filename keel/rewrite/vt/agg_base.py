#!/usr/bin/env python3
"""Aggregate per-file stock vitest runs (base_run.sh): python3 agg_base.py <dir>  -> where one test file's time goes."""
import glob, json, re, sys, statistics
d = sys.argv[1]; rows = []
def ms(s):
    m = re.match(r"([\d.]+)(ms|s|m)?", s); v = float(m.group(1)); u = m.group(2)
    return v * (1 if u == "ms" else 1000 if u == "s" else 60000)
for f in glob.glob(d + "/*.meta"):
    path, code, wall = open(f).read().split(); out = re.sub(r"\x1b\[[0-9;]*m", "", open(f[:-5] + ".out", errors="replace").read())
    m = re.search(r"Duration\s+(\S+)\s+\((.*?)\)", out); parts = {}
    if m:
        parts["duration"] = ms(m.group(1))
        for kv in m.group(2).split(","):
            k, v = kv.strip().rsplit(" ", 1); parts[k] = ms(v)
    t = re.search(r"Tests\s+(.*)", out)
    rows.append({"file": path, "exit": int(code), "wall_ms": int(wall), "tests_line": t.group(1).strip() if t else None, **parts})
rows.sort(key=lambda r: -r["wall_ms"])
keys = ["wall_ms", "duration", "transform", "setup", "collect", "tests", "environment", "prepare"]
tot = {k: sum(r.get(k, 0) for r in rows) for k in keys}
med = {k: int(statistics.median([r.get(k, 0) for r in rows])) for k in keys}
print(json.dumps({"files": len(rows), "nonzero_exit": [r["file"] for r in rows if r["exit"]], "sum_ms": {k: int(v) for k, v in tot.items()}, "median_ms": med,
                  "share_of_wall": {k: round(tot[k] / tot["wall_ms"], 3) for k in keys[2:]},
                  "startup_outside_duration_ms_median": int(statistics.median([r["wall_ms"] - r.get("duration", 0) for r in rows])),
                  "top10": [{k: (int(r[k]) if k != "file" else r[k]) for k in ["file"] + keys if k in r} for r in rows[:10]]}, indent=1))
json.dump(rows, open(d + "/per_file.json", "w"))
