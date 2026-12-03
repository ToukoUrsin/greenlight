#!/usr/bin/env python3
"""Summarise recorded traces -> workload/summary.md.  python3 workload/summary.py"""
import collections, glob, json, os, re

HERE = os.path.dirname(os.path.abspath(__file__))


HEAVY = re.compile(r"\b(pnpm|npx|npm|yarn|vitest|tsc|eslint|prettier|node)\b")


def seg_key(s):
    s = s.strip().lstrip("(").strip()
    s = re.sub(r"^(timeout\s+\S+\s+|env\s+(\w+=\S+\s+)*|\w+=\S+\s+)+", "", s)
    w = s.split()
    if not w:
        return None
    if w[0] in ("pnpm", "npx", "yarn", "npm") and len(w) > 1:
        if w[1] in ("run", "exec") and len(w) > 2:
            return " ".join(w[:3])
        return " ".join(w[:2])
    return w[0]


def cmd_key(c):
    """Command class: the heaviest sub-command of a compound line (pnpm/npx/tsc/... first), wrappers stripped."""
    c = " ".join(c.split())
    segs = [s for s in re.split(r"&&|\|\||;|\|", c) if s.strip()]
    for s in segs:
        if HEAVY.search(s) and not re.match(r"^\s*\(?\s*(cd|echo|cat|ls|grep|head|tail|sed)\b", s):
            k = seg_key(s)
            if k:
                return k
    for s in segs:
        k = seg_key(s)
        if k and k != "cd":
            return k
    return "?"


LEAK = re.compile(r"(arctichack/wl/base|arctichack/src/excalidraw|/home/user/excalidraw|\bbase|wl/ws/s\d+|/home/user/ws/s\d+)/(packages|excalidraw-app)/")


OUTSIDE = re.compile(r"/home/user/(excalidraw|workload|cov|mut|ws)\b|/work/(ws|cc|fscap)\b|/bulk2/|arctichack")  # wave 2 (good.py)


GC = {r["sid"]: r for r in json.load(open(f"{HERE}/traces/good-check.json"))} if os.path.exists(f"{HERE}/traces/good-check.json") else {}


def leaked(recs, sid):
    """True when the agent looked outside its workspace at a pristine copy or another session (could diff its way to the bug)."""
    for r in recs:
        c = r.get("cmd_raw", r.get("cmd", "")) if r["kind"] == "exec" else r.get("path", "")
        if r["kind"] in ("read",) and c.startswith("/") and LEAK.search(c):
            return True
        if r["kind"] == "exec":
            for m in LEAK.finditer(c):
                if not re.search(r"ws/s%s\b" % sid[1:], m.group(0)):
                    return True
    return False


rows = []
memo_hits = memo_ms = heavy_calls = heavy_ms = 0
inv_hits = inv_ms = 0


def invocation(cmd):
    """The tool invocation inside a shell line: heavy segments with timeout wrappers, redirections and pipes to
    tail/grep/sed stripped. Two lines that run the same invocation differ only in how they filter its output."""
    out = []
    for s in re.split(r"&&|\|\||;|\|", cmd):
        s = re.sub(r"\d?>&?\s*\S+|<\s*\S+", "", s)
        s = re.sub(r"^\s*\(*\s*(timeout\s+\S+\s+)?", "", s).strip(" )")
        if HEAVY.search(s.split(" ")[0] if s else ""):
            out.append(" ".join(s.split()))
    return " && ".join(out)
after_edit = after_edit_ms = 0
by_tool = collections.Counter(); ms_tool = collections.Counter()
by_cmd = collections.Counter(); ms_cmd = collections.Counter()
tot_exec = tot_think = tot_other = 0
sum_exec_ms = 0
WAVE = os.environ.get("WL_WAVE", "all")  # "1" = sNNN only, "2" = wNNN only (isolated agent), "all"
PATHS = sorted(f"{HERE}/traces/{l.strip()}.jsonl" for l in open(os.environ["WL_TRACE_LIST"]) if l.strip()) if os.environ.get("WL_TRACE_LIST") else sorted(p for p in glob.glob(f"{HERE}/traces/[a-z]*.jsonl") if WAVE == "all" or (os.path.basename(p)[0] == "s") == (WAVE == "1"))
for p in PATHS:
    recs = [json.loads(l) for l in open(p)]
    meta = recs[0]
    sid = meta["session"]
    v = {}
    if os.path.exists(f"{HERE}/raw/{sid}/verify.json"):
        v = json.load(open(f"{HERE}/raw/{sid}/verify.json"))
    m = json.load(open(f"{HERE}/mutants/{meta['mutant']}/meta.json"))
    ex = [r for r in recs if r["kind"] == "exec"]
    # wall split: union of tool intervals (parallel calls overlap) vs the rest (model)
    def union(rs):
        iv = sorted((r["at"], r["at"] + r["ms"]) for r in rs if "at" in r)
        tot, cur = 0, None
        for s, e in iv:
            if cur is None or s > cur[1]:
                if cur: tot += cur[1] - cur[0]
                cur = [s, e]
            else:
                cur[1] = max(cur[1], e)
        return tot + (cur[1] - cur[0] if cur else 0)
    wall = next((r["at"] for r in recs if r["kind"] == "end"), 0)
    et = union(ex)
    ot = max(0, union([r for r in recs if r["kind"] in ("exec", "read", "write", "other")]) - et)
    th = max(0, wall - et - ot)
    tot_exec += et; tot_think += th; tot_other += ot
    sum_exec_ms += sum(r["ms"] for r in ex)
    # memo opportunity: same command line on the same workspace state (no write in between) seen earlier in the session
    state, seen, last_write_idx = (), set(), -1
    for i, r in enumerate(recs):
        if r["kind"] == "write" and r.get("sha"):
            state = tuple(sorted(dict(state + ((r["path"], r["sha"]),)).items()))
        if r["kind"] == "exec" and r.get("tool") in ("test", "typecheck", "lint", "format", "install"):
            heavy_calls += 1; heavy_ms += r["ms"]
            key = (" ".join(r["cmd"].split()), state)
            if key in seen:
                memo_hits += 1; memo_ms += r["ms"]
            seen.add(key)
            ikey = ("inv", invocation(r["cmd"]), state)
            if ikey in seen:
                inv_hits += 1; inv_ms += r["ms"]
            seen.add(ikey)
            if state:
                after_edit += 1; after_edit_ms += r["ms"]
    for r in ex:
        by_tool[r.get("tool", "other")] += 1; ms_tool[r.get("tool", "other")] += r["ms"]
        k = cmd_key(r["cmd"]); by_cmd[k] += 1; ms_cmd[k] += r["ms"]
    host = open(f"{HERE}/raw/{sid}/host.txt").read().strip() if os.path.exists(f"{HERE}/raw/{sid}/host.txt") else "box"
    rv = json.load(open(f"{HERE}/raw/{sid}/replay_verify.json")) if os.path.exists(f"{HERE}/raw/{sid}/replay_verify.json") else {}
    lk = leaked(recs, sid) if sid.startswith("s") else bool(GC.get(sid, {}).get("leak"))  # wave 2: good.py's check (own ws dir excluded)
    prefix = "" if os.path.exists(f"{HERE}/raw/{sid}/ws.txt") else " pre-fix"
    if "isolated" in host:
        prefix = " isolated"
    rows.append((sid, meta["mutant"], m["file"], m["op"], (str(v.get("solved")) + (" (LEAK)" if lk else "")), rv.get("solved", ""), ("box" if host.startswith("touko") or host == "box" else "boat") + prefix, len(ex),
                 sum(1 for r in recs if r["kind"] == "write"), sum(1 for r in recs if r["kind"] == "read"),
                 et / 1000, th / 1000, v.get("wall_s")))

n = len(rows)
tot = tot_exec + tot_think + tot_other
L = []
L.append("# Recorded sessions: summary\n")
L.append(f"Regenerate: `python3 workload/summary.py`. Sessions: Claude Code headless (model in each trace meta), prompt as in the task, tools run for real in a local workspace (base + mutant).\n")
L.append(f"- sessions recorded: **{n}**, solved (mutant's failing tests pass again and tsc passes, rechecked after the session): **{sum(1 for r in rows if r[4].startswith('True'))}**; of these with the agent looking outside its workspace (LEAK: listed/diffed a pristine checkout or another session): **{sum(1 for r in rows if 'LEAK' in r[4])}**")
if n:
    L.append(f"- exec calls per session: mean {sum(r[7] for r in rows)/n:.1f}, total {sum(r[7] for r in rows)}")
    L.append(f"- session wall split (sum over sessions; overlapping parallel calls counted once): tool execs **{100*tot_exec/tot:.0f}%** ({tot_exec/1000:.0f} s), model (incl. API latency) **{100*tot_think/tot:.0f}%** ({tot_think/1000:.0f} s), read/write/grep tools {100*tot_other/tot:.0f}% ({tot_other/1000:.0f} s)")
if heavy_calls:
    L.append(f"- heavy calls (test/typecheck/lint/format/install): {heavy_calls}, {heavy_ms/1000:.0f} s. Exact repeats (same command line, same workspace state, earlier in the same session): **{memo_hits}** calls, {memo_ms/1000:.0f} s ({100*memo_ms/max(heavy_ms,1):.0f}% of heavy time) = what a pure memo on the command line can save. Same tool invocation (pipes/filters/timeouts stripped) on the same state: **{inv_hits}** calls, {inv_ms/1000:.0f} s ({100*inv_ms/max(heavy_ms,1):.0f}%) = what a memo keyed on the invocation can save. Heavy calls made after the agent's first edit: {after_edit} ({after_edit_ms/1000:.0f} s, {100*after_edit_ms/max(heavy_ms,1):.0f}%) = calls that need a warm/incremental tool, not a memo.")
L.append("""
Caveats (read before quoting a number):
- Tool times are as the agent saw them, with 4 sessions sharing a machine (16-vCPU Boat xlarge sandboxes, or the shared 80-core box), so a full vitest run took 60-120 s here vs 166 s cold alone on 4 vCPU / 32 s alone on 16 vCPU (workload/cold.md). Use the traces for *which* calls happen and in what order; race/ replays them for clean timings.
- "solved" = after the session, the mutant's failing tests (meta.failing_tests) pass against the base commit's snapshots and `pnpm test:typecheck` passes. s001-s004 were checked before the snapshot revert was added. "replay-solved" (when present) = the trace's own writes applied to base+mutant pass the same check (`python3 workload/record.py reverify`).
- LEAK = the agent read or diffed source under a pristine checkout or another session's workspace (it could find the bug by diffing). Those sessions are real but not a fair "find the bug" sample.
- Sessions marked "pre-fix" ran before 10:24 UTC, when workspaces still had pnpm .bin shims pointing at the base checkout: eslint could see two plugin copies and fail, and some agents spent calls debugging that. Later sessions rewrite the shims.
- Wave 2 (wNNN, and vNNN = a second session on mNNN): the agent runs as a separate unix user in /work/ws/<random>/excalidraw on a
  Boat sandbox and cannot read the pristine checkout, the mutants or other sessions (EACCES); every exec has exec.fs. 5 sessions shared
  each 16-vCPU box, so tool times are even more inflated than in wave 1 (a full vitest run often 2-5 min). Wave-2 workspaces carry a
  pnpm workspace-state file pointing at themselves, so pnpm does not relink node_modules on the first call (wave-1 agents paid ~5 s
  for that once). "solved" for wave 2 in GOOD.txt also accepts "final state byte-identical to base" because the post-session recheck
  ran under the same load and can fail on test timeouts (workload/traces/good-check.json has both fields).
- Command shapes are counted per heavy *step*: one Bash call with `tsc; eslint ...` is two steps.""")
L.append("\n## Exec calls by tool class (normalize.tool_for_cmd)\n\n| tool | calls | calls/session | total s | share of summed exec time | mean s |\n|---|---|---|---|---|---|")
for t, c in by_tool.most_common():
    L.append(f"| {t} | {c} | {c/max(n,1):.1f} | {ms_tool[t]/1000:.0f} | {100*ms_tool[t]/max(sum_exec_ms,1):.0f}% | {ms_tool[t]/1000/c:.1f} |")
L.append("\n## Top commands (by total time)\n\n| command | calls | total s | mean s |\n|---|---|---|---|")
for k, _ in sorted(ms_cmd.items(), key=lambda x: -x[1])[:15]:
    L.append(f"| `{k}` | {by_cmd[k]} | {ms_cmd[k]/1000:.0f} | {ms_cmd[k]/1000/by_cmd[k]:.1f} |")
import shapes
L.append("\n## What agents ask the heavy tools for (command shapes; python3 workload/shapes.py)\n")
L.append(shapes.markdown(PATHS))
L.append("\n## Sessions\n\n| session | mutant | file | op | solved | replay-solved | ran on | execs | writes | reads | exec s | think s | wall s |\n|---|---|---|---|---|---|---|---|---|---|---|---|---|")
for r in rows:
    L.append("| " + " | ".join(str(x if not isinstance(x, float) else round(x, 1)) for x in r) + " |")
if os.environ.get("WL_JSON"):  # numbers for results/claims.json (workload/results/build.sh)
    sh = shapes.collect(PATHS)
    vt = sh[3]["vitest"]
    json.dump({"traces": n, "trace_ids": [os.path.basename(p)[:-6] for p in PATHS],
               "wall_s": {"tool_exec": tot_exec / 1000, "model": tot_think / 1000, "read_write": tot_other / 1000},
               "tool_exec_share": tot_exec / max(tot, 1),
               "exec_ms_by_tool": dict(ms_tool), "exec_ms_total": sum_exec_ms,
               "heavy": {"calls": heavy_calls, "ms": heavy_ms, "exact_repeat_ms": memo_ms, "same_invocation_ms": inv_ms, "after_first_edit_ms": after_edit_ms},
               "vitest_scope_steps": {s: c for (t, s), c in sh[1].items() if t == "vitest"}, "vitest_steps": vt,
               "vitest_first_pipe": {s: c for (t, s), c in sh[2].items() if t == "vitest"}},
              open(os.environ["WL_JSON"], "w"), indent=1)
else:
    open(f"{HERE}/summary.md", "w").write("\n".join(L) + "\n")
print("\n".join(L[:8]))
