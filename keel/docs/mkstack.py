#!/usr/bin/env python3
"""docs/mkstack.py: draw docs/stack.svg, the keel stack, with one measured number per box taken from claims/claims.json.
Run after python3 claims/build.py.  No number is typed here: each box names the claim id it shows."""
import json, os
from html import escape
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
D = json.load(open(os.path.join(ROOT, "claims/claims.json")))
C = {c["id"]: c for c in D["claims"]}
for _a, _o in D.get("aliases", {}).items():   # my old ids that an owner now publishes under its own id
    if _o in C:
        C.setdefault(_a, C[_o])


def num(cid, short=None):
    c = C.get(cid)
    if not c or c.get("status") != "measured" or c.get("baseline") is None:
        return f"{cid}: pending"
    def f(x):
        return f"{x:,.0f}" if x >= 100 else (f"{x:.2f}".rstrip("0").rstrip(".") if x >= 1 else f"{x:.2f}")
    u = c["unit"].split(" (")[0]
    return f"{f(c['baseline'])} -> {f(c['ours'])} {u} [{c['id']}, {c['verdict']}]"


W, H = 1180, 656
out = [f'<svg xmlns="http://www.w3.org/2000/svg" width="{W}" height="{H}" viewBox="0 0 {W} {H}" font-family="Helvetica, Arial, sans-serif">',
       '<rect width="100%" height="100%" fill="#ffffff"/>',
       '<defs><marker id="a" markerWidth="10" markerHeight="8" refX="9" refY="4" orient="auto"><path d="M0,0 L10,4 L0,8 z" fill="#555"/></marker></defs>']


def box(x, y, w, h, title, lines=(), fill="#f3f4f6", stroke="#6b7280", tsize=15):
    out.append(f'<rect x="{x}" y="{y}" width="{w}" height="{h}" rx="8" fill="{fill}" stroke="{stroke}" stroke-width="1.5"/>')
    out.append(f'<text x="{x + w / 2}" y="{y + 22}" text-anchor="middle" font-size="{tsize}" font-weight="bold" fill="#111">{escape(title)}</text>')
    for i, l in enumerate(lines):
        out.append(f'<text x="{x + w / 2}" y="{y + 42 + i * 16}" text-anchor="middle" font-size="11.5" fill="#374151">{escape(l)}</text>')


def arrow(x1, y1, x2, y2):
    out.append(f'<line x1="{x1}" y1="{y1}" x2="{x2}" y2="{y2}" stroke="#555" stroke-width="1.5" marker-end="url(#a)"/>')


box(340, 14, 500, 62, "tool call from an unmodified agent",
    ['e.g.  timeout 900 npx vitest run 2>&1 | tail -150   (Exec API: cmd + session delta)'], fill="#eef2ff", stroke="#4f46e5")
arrow(590, 76, 590, 104)
box(240, 104, 700, 78, "keeld router (3-6 machines behind one front, session pinned)",
    ["finds the one heavy tool call inside the shell text, answers it below, runs the rest of the shell for real",
     "anything it cannot prove equal -> the real command, cold (the baseline path)"], fill="#eef2ff", stroke="#4f46e5")

cols = [
    ("fleet memo", ["key = read-set of the run", num("memo.small"), "tracer: " + num("trace.vs_strace"), "limit: " + num("memo.trace_cost")]),
    ("native lint", ["keel-lint (Rust) + warm ESLint,", "oracle on mutants", num("rw.lint_oracle"), "limit: " + num("memo.lint_newfile")]),
    ("warm tsc", ["warm tsc, or tsgo when safe", num("warm.tsc_body"), "tsgo: " + num("native.tsgo"), "limit: " + num("warm.tsc_api")]),
    ("selected tests", ["per-test-file coverage picks", "the files an edit can reach", num("warm.vitest_cov"), "limit: " + num("warm.vitest_cov_p95")]),
    ("microVM clones", ["Firecracker memory clone", "per call (celld)", num("sub.clone"), "limit: " + num("sub.clone_vs_process")]),
    ("resume", ["checkpoint a tool mid-run,", "resume before 1st read of edit", num("res.prettier_best"), "limit: " + num("res.prettier_median")]),
    ("remote fork", ["warm template, other hosts", "first result: " + num("mesh.first_contact"), num("sub.fanout"), "limit: " + num("mesh.vs_local")]),
]
cw, gap, x0, y0, ch = 156, 8, 18, 230, 150
for i, (t, ls) in enumerate(cols):
    x = x0 + i * (cw + gap)
    arrow(590, 182, x + cw / 2, y0)
    box(x, y0, cw, ch, t, [])
    yy = y0 + 42
    for j, l in enumerate(ls):
        # a number line takes two rows: the numbers, then [claim id, verdict]
        if "[" in l:
            a, b = l.split(" [", 1)
            col = "#b91c1c" if l.startswith("limit") else "#065f46"
            out.append(f'<text x="{x + cw / 2}" y="{yy}" text-anchor="middle" font-size="9.8" fill="{col}">{escape(a)}</text>')
            out.append(f'<text x="{x + cw / 2}" y="{yy + 13}" text-anchor="middle" font-size="9.5" fill="#6b7280">[{escape(b)}</text>')
            yy += 30
        else:
            out.append(f'<text x="{x + cw / 2}" y="{yy}" text-anchor="middle" font-size="10.5" fill="#374151">{escape(l)}</text>')
            yy += 15

arrow(590, 380, 590, 420)
box(18, 420, 1144, 110, "Boat sandboxes (the substrate)",
    ["boat new --from keel-base: repo + Firecracker + guest image ready  |  /dev/kvm inside the sandbox runs the microVM clones",
     "boat fork + named snapshots: copy a warm machine to another host (remote fork)  |  public IPv6 between sandboxes: keeld <-> handlers, pages for remote fork",
     "boat exec / scp: the baseline executor and deploys  |  baseline = Boat's recipe: one default sandbox per agent, every call cold",
     "transport: " + num("memo.transport")], fill="#ecfdf5", stroke="#047857")
box(18, 548, 1144, 92, "end to end (whole agent sessions)",
    ["10 agents: first race, keel on 1 xlarge: " + num("race.n10_xlarge") + "    all handlers, 6 large: " + num("race.n10_clean"),
     "100 agents, 6 large: " + num("race.n100_6large") + "    CPU-s: " + num("race.n100_6large_cpu") + "    final 100-agent run: " + num("race.final"),
     "keel wins only by removing work or waiting; with fewer cores than the baseline it must remove more than it gives up"], fill="#fef2f2", stroke="#b91c1c")
out.append("</svg>")
open(os.path.join(ROOT, "docs/stack.svg"), "w").write("\n".join(out))
print("docs/stack.svg written")
