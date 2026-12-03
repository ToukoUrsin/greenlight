#!/usr/bin/env python3
"""demo_say.py fc|again|fan <dir> <req> <wall ms | K> <target id>...: turn the raw remote_fork.py output of demo.sh into lines a
person can read aloud. Every number is from this run, except the boat fork route (measured once: results/baseline-boat-fork.txt)."""
import json, sys
mode, d, req, x, ids = sys.argv[1], sys.argv[2], sys.argv[3], int(sys.argv[4]), sys.argv[5:]
BOAT_FORK_S = 17.0   # boat fork 6.7 s + celld restart 4.6 s + first clone 5.7 s (results/baseline-boat-fork.txt, 12:08 UTC)
def lines(i, kind):
    try: return [json.loads(l) for l in open("%s/%s.%s" % (d, i, kind)).read().splitlines() if l.startswith("{")]
    except (OSError, ValueError): return []
if mode in ("fc", "again"):
    ok = []; label = "first contact" if mode == "fc" else "again (pages now local)"
    for i in ids:
        ls = lines(i, mode); o = ls[0] if ls else {}
        if not o or o.get("exit") in (None, 255): print("  %s  %-24s FAILED: %s" % (i, label, (o.get("stderr") or o.get("error") or "no output")[:120])); continue
        u = o.get("uffd") or {}; dp = o.get("disk_prefetch") or {}
        mb = (u.get("rx_bytes_fault", 0) + u.get("rx_bytes_prefetch", 0) + o["disk"]["rx_bytes"] + dp.get("rx_bytes", 0)) / 1e6
        ms = o.get("first_result_ms", o["total_ms"]); ok.append((ms, mb))
        out = o["stdout"].strip(); out = out if len(out) < 70 else out[:67] + "..."
        print("  %s  %-24s %7.0f ms  exit %s  %-28r %6.1f MB moved, %s page faults went to the source" % (i, label, ms, o["exit"], out, mb, u.get("fault_remote_fetches")))
    if mode == "fc" and ok:
        ms = sorted(m for m, _ in ok); tot = sum(b for _, b in ok)
        print("\nREAD ALOUD: warm %s process on A; first answer on %d other machine%s in %.0f ms (slowest; fastest %.0f ms) having moved %.0f MB "
              "(%.0f MB per machine); boat fork route %.0f s.%s" % ("tsc (typecheck server, 4 GB)" if req == "tsc" else "node", len(ok), "s" if len(ok) > 1 else "", ms[-1], ms[0], tot, tot / len(ok),
              BOAT_FORK_S, "" if len(ok) == len(ids) else "  [%d of %d targets FAILED]" % (len(ids) - len(ok), len(ids))))
        print("  (wall for the whole step from the box: %d ms; includes ~0.3 s boat exec per call)\n" % x)
else:
    tot = 0; rates = []
    for i in ids:
        ls = lines(i, "fan"); s = next((l for l in ls if l.get("summary")), None); f = next((l for l in ls if l.get("object")), {})
        if not s: print("  %s  fan-out FAILED" % i); continue
        tot += s["ok"]; rates.append(s["clones_per_s"])
        print("  %s  fan-out: rest of memory fetched in %.1f s (%.0f MB on the wire); %d/%d clones at once answered in %.0f ms = %.0f clones/s (p50 %.0f ms each)"
              % (i, f.get("ms", 0) / 1e3, f.get("rx_bytes", 0) / 1e6, s["ok"], s["n"], s["wall_ms"], s["clones_per_s"], s["total_ms_p50"]))
    if rates: print("\nREAD ALOUD: then %d more clones of it, %d per machine (one per core at a time), at %.0f clones per second across %d machines." % (tot, x, sum(rates), len(rates)))
