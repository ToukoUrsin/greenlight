#!/usr/bin/env python3
"""micro_summary.py <micro-results-dir>: print the builder-facing sections of table.md, append them to race/results/micro-log.md,
and print a one-line summary (for status/race.md)."""
import json, os, re, sys, time
d = os.path.realpath(sys.argv[1])
t = open(os.path.join(d, "table.md")).read()
keep = []
for title in ("Calls finished on both sides", "By tool and how", "keel vs baseline on the same calls", "Why slow"):
    m = re.search(r"(### [^\n]*" + re.escape(title) + r"[\s\S]*?)(?=\n### |\Z)", t)
    if m:
        keep.append(m.group(1).strip())
hd = ""
try:
    h = json.load(open(os.path.join(d, "keel-handlers.json")))
    hd = " handlers: " + json.dumps(h)[:300]
except Exception:
    pass
block = "## %s UTC %s%s\n\n" % (time.strftime("%H:%M", time.gmtime()), os.path.basename(d), hd) + "\n\n".join(keep) + "\n\n"
open(os.path.join(os.path.dirname(d), "micro-log.md"), "a").write(block)
print(block)
rows = [json.loads(l) for l in open(os.path.join(d, "calls-keel.jsonl")) if l.strip()]
brow = {(r["session"], r["idx"]): r for r in map(json.loads, open(os.path.join(d, "calls-baseline.jsonl"))) if r.get("kind") == "call"}
ks = [r for r in rows if r.get("kind") == "call" and not r.get("error") and (r["session"], r["idx"]) in brow]
by = {}
for r in ks:
    x = by.setdefault(r["tool"], [0, 0.0, 0.0, {}])
    x[0] += 1; x[1] += (brow[(r["session"], r["idx"])].get("ms") or 0) / 1000; x[2] += (r.get("ms") or 0) / 1000
    x[3][r.get("how")] = x[3].get(r.get("how"), 0) + 1
same = sum(1 for r in ks if r["out_sha"] == brow[(r["session"], r["idx"])]["out_sha"])
m = re.search(r"unexplained or verdict-changing differences: \*\*(\d+)\*\*", t)
print("SUMMARY %s micro %s: %d calls, identical %d (bad %s); " % (time.strftime("%H:%M", time.gmtime()), os.path.basename(d)[6:], len(ks), same, m.group(1) if m else "?") +
      "; ".join("%s %d: base %.0fs keel %.0fs (%s)" % (k, v[0], v[1], v[2], ",".join("%s%d" % (h, n) for h, n in v[3].items())) for k, v in sorted(by.items())))
