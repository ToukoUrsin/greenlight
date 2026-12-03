#!/usr/bin/env python3
"""Cost model from Boat list prices.

Prices: /bulk2/runs/arctichack/boat-docs/llms-full.txt lines 11026-11029 (https://docs.boat.dev/machines):
  small $0.018/h, default $0.036/h, large $0.072/h, xlarge $0.200/h   (billed per second of running sandbox)

baseline = sandbox-seconds of every per-agent sandbox for the run (one per session, Boat parallel-agents recipe).
           Each sandbox lives for its whole session: fork-ready time + the session's duration.
keel     = sandbox-seconds of the machines keel actually used, for the whole run (they are shared by all sessions).

Two views, both printed:
  as replayed   session durations as they happened in this replay (think gaps scaled by --think-scale)
  real think    session duration = recorded model think time + measured tool wait (what a live agent fleet would pay)

  cost.py <results-dir> [--keel-machines xlarge:1]
"""
import json, os, sys

PRICE_PER_H = {"small": 0.018, "default": 0.036, "large": 0.072, "xlarge": 0.200}
CITE = "boat-docs/llms-full.txt:11026-11029 (docs.boat.dev/machines); per-second billing: line 3405"


def dollars(typ, seconds):
    return PRICE_PER_H[typ] * seconds / 3600.0


def parse_machines(s):
    out = []
    for part in (s or "").split(","):
        if part.strip():
            t, n = part.split(":")
            out.append((t.strip(), int(n)))
    return out


def wait_s(c, side=None):
    """Tool-wait of one call, transport removed the SAME way on both sides: the server-side ms each Exec API returns
    (baseline: command time inside its sandbox; keel: keeld's time incl. its queue). Falls back to wall - transport."""
    if c.get("ms") is not None:
        return c["ms"] / 1000.0
    w = c.get("wall_ms") or 0
    if c.get("transport_ms") is not None:
        w = max(0.0, w - c["transport_ms"])
    return w / 1000.0


def side_cost(rows, side, sandbox_type="default", fork_ready_s=0.0, keel_machines=None):
    """rows: replayer rows of one side. Returns dict with sandbox-seconds and dollars in both views."""
    calls = [r for r in rows if r.get("kind") == "call"]
    ends = [r for r in rows if r.get("kind") == "session_end"]
    starts = {r["session"]: r["t"] for r in rows if r.get("kind") == "session_start"}
    wait = {}
    for c in calls:
        if not c.get("error"):
            wait[c["session"]] = wait.get(c["session"], 0) + wait_s(c)
    replayed = {e["session"]: (e["wall_s"] if e.get("wall_s") is not None else e["t"] - starts.get(e["session"], e["t"])) for e in ends}
    real = {e["session"]: e.get("think_rec_ms", 0) / 1000.0 + wait.get(e["session"], 0) for e in ends}
    if side != "baseline":   # unfinished sessions (deadline) still occupied keel's machines
        for s in starts:
            real.setdefault(s, wait.get(s, 0))
    res = {"sessions": len(ends)}
    if side == "baseline":
        ss_rep = sum(v + fork_ready_s for v in replayed.values())
        ss_real = sum(v + fork_ready_s for v in real.values())
        res.update({"machines": "%d x %s (one per agent)" % (len(ends), sandbox_type),
                    "sandbox_s_replayed": ss_rep, "usd_replayed": dollars(sandbox_type, ss_rep),
                    "sandbox_s_real_think": ss_real, "usd_real_think": dollars(sandbox_type, ss_real)})
    else:
        ms = keel_machines or []
        t0 = min(starts.values()) if starts else 0
        t1 = max([e["t"] for e in ends] + [c.get("t_end", 0) for c in calls] + [t0])
        span_rep = t1 - t0
        span_real = max(real.values()) if real else 0
        res.update({"machines": ", ".join("%d x %s" % (n, t) for t, n in ms) or "unknown",
                    "sandbox_s_replayed": sum(n * span_rep for t, n in ms),
                    "usd_replayed": sum(dollars(t, n * span_rep) for t, n in ms),
                    "sandbox_s_real_think": sum(n * span_real for t, n in ms),
                    "usd_real_think": sum(dollars(t, n * span_real) for t, n in ms)})
    return res


if __name__ == "__main__":
    d = sys.argv[1]
    km = parse_machines(sys.argv[sys.argv.index("--keel-machines") + 1]) if "--keel-machines" in sys.argv else []
    for side in ("baseline", "keel"):
        p = os.path.join(d, "calls-%s.jsonl" % side)
        if os.path.exists(p):
            rows = [json.loads(l) for l in open(p) if l.strip()]
            print(side, json.dumps(side_cost(rows, side, keel_machines=km), indent=1))
    print("prices:", PRICE_PER_H, "source:", CITE)
