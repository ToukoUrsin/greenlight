"""race/range.py <run-dir>...: operating range of a keel fleet vs one sandbox per agent, from measured runs (no hand-typed numbers).
For each run: N agents, keel fleet, tool-wait both sides (like-for-like), whole-run $ both sides (fleet until the last session ends vs
one sandbox per agent for its session), keel span. Then the cost break-even: keel's fleet costs F $/s for its span S; the baseline
costs B $ per agent, so keel is cheaper when N > F*S/B. S is measured per run (it grows with N once the fleet queues)."""
import json, os, re, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import cost
def row(t, key, sec=None):
    s = t.split("### " + sec, 1)[1] if sec and ("### " + sec) in t else t
    m = re.search(r"^\| \**" + re.escape(key) + r"\** \| ([^|]+) \| ([^|]+) \|", s, re.M)
    return (m.group(1).strip(), m.group(2).strip()) if m else (None, None)
num = lambda x: float(re.sub(r"[^0-9.]", "", x.split("(")[0]))
print("| run | N | keel fleet | tool-wait s baseline -> keel | faster | $ baseline -> keel (whole run) | cheaper | keel span s | sessions keel | break-even N for $ at this span |")
print("|---|---|---|---|---|---|---|---|---|---|")
for d in sys.argv[1:]:
    t = open(os.path.join(d, "table.md")).read()
    km = cost.parse_machines(open(os.path.join(d, "keel-machines.txt")).read().strip())
    b, k = row(t, "total tool-wait s"); cb, ck = row(t, "$ with real think time", "Cost and CPU"); sp = row(t, "run span s (first call to last session end)", "Cost and CPU")
    sess = re.search(r"Sessions finished: baseline (\d+)/(\d+), keel (\d+)/(\d+)", t)
    n = int(sess.group(2)); fleet_ps = sum(cost.dollars(ty, nn) for ty, nn in km)   # $ per second of the whole fleet
    span = num(sp[1]) if sp[1] else None
    per_agent = num(cb) / n
    be = fleet_ps * span / per_agent if span else None
    print("| %s | %d | %s | %.0f -> %.0f | %.2fx | $%.3f -> $%.3f | %.2fx | %s | %s/%s | %s |" % (os.path.basename(d), n, ",".join("%dx%s" % (nn, ty) for ty, nn in km),
          num(b), num(k), num(b) / num(k), num(cb), num(ck), num(cb) / num(ck), "%.0f" % span if span else "-", sess.group(3), sess.group(4), "%.0f" % be if be else "-"))
