#!/usr/bin/env python3
"""verdict_cmp.py <run-dir>... : for every test call that ran in more than one run, the failing-test set and summary line per run.
Shows whether a verdict difference follows the side (bug) or moves between reruns of the same side (flaky / load-induced)."""
import json, os, re, sys
def text(d, c, side):
    for p in (os.path.join(d, "outs", c.get("out_sha") or "-"), os.path.join(d, "mismatch", "%s-%s-%d.txt" % (side, c["session"], c["idx"]))):
        if os.path.exists(p):
            return open(p, errors="replace").read()
    return None
runs = {}
for d in sys.argv[1:]:
    for side in ("baseline", "keel"):
        p = os.path.join(d, "calls-%s.jsonl" % side)
        if not os.path.exists(p):
            continue
        for c in map(json.loads, open(p)):
            if c.get("kind") == "call" and not c.get("error") and c.get("tool") == "test":
                t = text(d, c, side)
                if t is None:
                    continue
                fails = sorted(set(re.findall(r"^\s*(?:FAIL|×)\s+(.+?)\s*$", t, re.M)))
                summ = (re.findall(r"^\s*Tests\s+.*$", t, re.M) or ["-"])[-1].strip()
                runs.setdefault((c["session"], c["idx"]), []).append(("%s %s" % (side, os.path.basename(d)[-6:]), summ, fails))
for k, v in sorted(runs.items()):
    if len(v) < 2:
        continue
    allf = sorted(set(f for _, _, fs in v for f in fs))
    print("== %s#%d" % k)
    for name, summ, fs in v:
        print("  %-22s %s" % (name, summ))
    for f in allf:
        miss = [name for name, _, fs in v if f not in fs]
        if miss:
            print("    varies: %s  (absent in: %s)" % (f[:90], ", ".join(miss)))
