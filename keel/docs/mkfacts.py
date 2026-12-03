#!/usr/bin/env python3
"""docs/mkfacts.py: docs/pitch-facts.md from claims/claims.json (run by claims/refresh.sh after claims/build.py).
The 12 win rows and 6 loss rows the pitch can quote, with exact numbers, units, claim ids and the commands that rerun them.
Nothing here is typed by hand except the choice of ids; a claim that is not measured shows as pending."""
import json, os
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
D = json.load(open(os.path.join(ROOT, "claims/claims.json")))
C = {c["id"]: c for c in D["claims"]}
for a, o in D.get("aliases", {}).items():
    if o in C:
        C.setdefault(a, C[o])
BT = chr(96)

WINS = [  # loop first, then scale, then the stack
    "warm.vitest_cov", "warm.tsc_body", "rw.lint_first_call", "native.tsgo",
    "memo.micro_w3_20", "race.final", "race.final_cpu",
    "trace.vs_strace", "sub.clone", "mesh.first_contact", "gen.v3_sessions", "res.w2_full_source_edit"]
LOSSES = ["warm.vitest_cov_p95", "race.n100_6large", "race.final_cost", "sub.clone_vs_process", "wl.memo_ceiling", "live.r1.tool_wait"]
RACES = [  # end-to-end runs in time order
    ("10 recorded agent sessions, keel on 1 xlarge, no handlers yet (10:33)", ["race.n10_xlarge", "race.n10_xlarge_cpu", "race.n10_xlarge_cost"]),
    ("10 recorded sessions, all handlers, keel on 6 large (11:58)", ["race.n10_clean", "race.n10_clean_cpu", "race.n10_clean_cost"]),
    ("100 recorded sessions, keel on 6 large (12:15)", ["race.n100_6large", "race.n100_6large_cpu", "race.n100_6large_cost"]),
    ("10 live Claude Code agents (Haiku), plain sandbox each vs keel on 6 large (12:46)", ["live.r1.tool_wait", "live.r1.wall", "live.r1.solve_rate", "live.r1.cost"]),
    ("10 recorded sessions, wave-3 build, keel on 14 large (12:56)", ["memo.micro_w3_14"]),
    ("10 live Claude Code agents (Haiku, 5 bugs x 2), wave-3 keel on 14 large (13:18)", ["live.s1.wall", "live.s1.wall_median", "live.s1.tool_wait", "live.s1.solve_rate", "live.s1.cost"]),
    ("Demo pair (live/demo/card.json): two Claude Code terminals, 3-ticket queue", ["live.pair.time", "live.pair.tool_wait", "live.pair.machine_seconds", "live.pair.cost_whole", "live.pair.cost_per_use"]),
    ("10 recorded sessions, final fleet, keel on 20 large (13:54)", ["memo.micro_w3_20"]),
    ("FINAL: 100 recorded sessions, keel side rerun on the final fleet (20 large, by 15:00)", ["race.final", "race.final_cpu", "race.final_cost"]),
]


def f(x):
    if x is None:
        return "-"
    if isinstance(x, float) and not x.is_integer():
        return f"{x:,.4f}".rstrip("0").rstrip(".") if abs(x) < 1 else f"{x:,.2f}".rstrip("0").rstrip(".")
    return f"{int(x):,}" if isinstance(x, (int, float)) else str(x)


def ratio(c):
    r = c.get("ratio")
    if not r:
        return "-"
    return f"{r:.2f}x less" if r >= 1 else f"{1 / r:.2f}x more"


def table(ids):
    L = ["| # | claim id | what | baseline | keel | unit | keel took | outputs equal | verdict |", "|---|---|---|---|---|---|---|---|---|"]
    R = []
    for n, i in enumerate(ids, 1):
        c = C.get(i)
        if not c or c.get("status") != "measured":
            L.append(f"| {n} | {BT}{i}{BT} | pending | | | | | | pending |")
            continue
        what = (c.get("short") or c["claim"]).replace("|", "/")
        L.append(f"| {n} | {BT}{c['id']}{BT} | {what} | {f(c.get('baseline'))} | {f(c.get('ours'))} | {c.get('unit', '-')} | {ratio(c)} | {str(c.get('equal_outputs', '-')).replace('|', '/')} | {c['verdict']} |")
        R.append(f"- {BT}{c['id']}{BT}: {c['claim']}. Result file: {BT}{c.get('result_file', '-')}{BT}. Rerun from raw data: {BT}bash claims/run.sh {c['id']}{BT}. Measure again: {BT}{c.get('repro', '-')}{BT}" + (f" ({c['repro_cost']})" if c.get("repro_cost") else "") + ".")
    return L + ["", "Full text, result file and commands:", ""] + R


def block(name):
    t = open(os.path.join(ROOT, "README.md")).read()
    a, b = f"<!-- {name}:begin -->", f"<!-- {name}:end -->"
    return t[t.index(a) + len(a):t.index(b)].strip().split("\n") if a in t and b in t else [f"[{name} block missing in README.md]"]


def ask_block():
    return block("ask")


FRAME = ["Two sentences:", "",
         "- FASTER because each tool call does a fraction of the work: only the tests an edit can affect run, the type checker is already loaded, lint answers what is proven unchanged.",
         "- CHEAPER because less work means fewer machine-seconds: a verify loop that holds a plain sandbox for minutes holds a keel machine for seconds, and one warm machine is shared by many agents.",
         "", "Who it is for: anyone running coding agents on a repo with a slow test suite, where the sandbox spends most of its time re-running checks that barely changed."]


def row_json(i):
    c = C.get(i)
    if not c or c.get("status") != "measured":
        return dict(id=i, status="pending")
    return {k: c.get(k) for k in ("id", "short", "claim", "baseline", "ours", "unit", "ratio", "equal_outputs", "verdict", "result_file", "repro")}


race_md = []
for title, ids in RACES:
    race_md += [f"### {title}", ""] + table(ids)[:len(ids) + 2] + [""]

out = [f"# Pitch facts (built {D['built']} from claims/claims.json by {BT}python3 docs/mkfacts.py{BT}; do not edit by hand)", "",
       "keel took = baseline / keel for time, CPU-s and $ (\"less\" = keel used less). Every row reruns with " + BT + "bash claims/run.sh <id>" + BT + " (no sandbox).", "",
       "Order (lead's final pitch order): the verify loop headline, how is that possible (one number per layer, top to bottom), statistics, where keel loses + the asks, the demo pair last.", ""] + FRAME + ["", "## The edit-then-verify loop (same text as README.md)", ""] + block("loop") + ["", "## How is that possible: one number per layer, top to bottom (same text as README.md)", ""] + block("depth") + ["", "## Statistics: many agents, a second stack (same text as README.md)", ""] + block("scale") + ["",
       "## 12 win rows (loop, scale, stack)", ""] + table(WINS) + ["", "## 6 loss rows", "", "Where keel loses (same text as README.md):", ""] + block("lose5") + [""] + table(LOSSES) + ["", "## Demo pair (live/demo/card.json, same text as README.md)", ""] + block("demo") + ["", "## End-to-end races in time order (full text and commands: claims/table.md)", ""] + race_md + ["## What we would ask Boat for (same text as README.md)", ""] + ask_block()
open(os.path.join(ROOT, "docs/pitch-facts.md"), "w").write("\n".join(out) + "\n")
json.dump(dict(built=D["built"], wins=[row_json(i) for i in WINS], losses=[row_json(i) for i in LOSSES],
               races=[dict(title=t, rows=[row_json(i) for i in ids]) for t, ids in RACES], ask_boat=ask_block(),
               framing=FRAME, loop=block("loop"), depth=block("depth"), scale=block("scale"), lose5=block("lose5"), demo=block("demo"),
               demo_card=(json.load(open(os.path.join(ROOT, "live/demo/card.json"))) if os.path.exists(os.path.join(ROOT, "live/demo/card.json")) else None)),
          open(os.path.join(ROOT, "docs/pitch-facts.json"), "w"), indent=1)
print("docs/pitch-facts.md, docs/pitch-facts.json written")
