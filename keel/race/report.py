#!/usr/bin/env python3
"""Numbers table for one race run.  report.py <results-dir> [--keel-machines xlarge:1]
Reads calls-baseline.jsonl / calls-keel.jsonl (+ cpu-*.json, keel-stats-*.json, pool.json), writes calls.jsonl + table.md.

Tool wait per call: baseline = command time measured inside its sandbox + HTTP to the executor (Boat exec transport
subtracted: generous to the baseline); keel = wall time at the client (includes all keel transport: conservative).
"""
import json, os, re, statistics, sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import cost  # noqa


def load(p):
    return [json.loads(l) for l in open(p) if l.strip()] if os.path.exists(p) else []


def wait_s(c, side=None):
    return cost.wait_s(c, side)


def pct(v, q):
    if not v:
        return None
    v = sorted(v)
    return v[min(len(v) - 1, int(round(q * (len(v) - 1))))]


LS_LINE = re.compile(r"^[-dlcbps][rwxsStT-]{9}[.+@]?\s+\d+\s+\S+\s+\S+\s+\d+\s+\w{3}\s+\d+\s+(?:\d{1,2}:\d{2}|<T>|\d{4})\s+(.*)$")
TOTAL = re.compile(r"^total \d+$")


def fs_meta_norm(text):
    """ls -l lines -> mode + name only (link count, size, owner, mtime depend on the filesystem: overlay vs checkout)."""
    out = []
    for l in text.split("\n"):
        if TOTAL.match(l):
            out.append("total <N>")
            continue
        m = LS_LINE.match(l)
        out.append(("<ls> " + l[:10] + " " + m.group(1)) if m else l)
    return "\n".join(out)


def out_text(d, sha, extra_dirs):
    for p in [os.path.join(d, "outs", sha or "-")] + [os.path.join(x, sha or "-") for x in extra_dirs]:
        if os.path.exists(p):
            return open(p, errors="replace").read()
    return None


def classify(d, b, k, extra_dirs):
    """Why keel's normalised output differs from the baseline's for the same call."""
    tb, tk = out_text(d, b.get("out_sha"), extra_dirs), out_text(d, k.get("out_sha"), extra_dirs)
    if tb is None:
        p = os.path.join(d, "mismatch", "baseline-%s-%d.txt" % (b["session"], b["idx"]))
        tb = open(p, errors="replace").read() if os.path.exists(p) else None
    if tk is None:
        p = os.path.join(d, "mismatch", "keel-%s-%d.txt" % (k["session"], k["idx"]))
        tk = open(p, errors="replace").read() if os.path.exists(p) else None
    if tb is None or tk is None:
        return "unexplained (output text not kept)", ""
    if fs_meta_norm(tb) == fs_meta_norm(tk):
        return "fs-metadata (ls -l link count/size/mtime: overlay vs checkout)", ""
    if re.search(r"find\b[^|;]*-(newer|mmin|mtime|cmin)|\bls\s+-\w*t", k.get("cmd") or ""):
        return "fs-metadata (mtime-dependent: find -newer / ls -t lists files by mtime; overlay vs checkout mtimes)", ""
    gl = lambda t: re.sub(r"(?m)^\d+([:-])", r"<L>\1", t)
    if re.search(r"grep\b[^|]*-\w*n", (k.get("cmd") or "")) and gl(tb) == gl(tk):
        return "grep -n line numbers inside a log the agent wrote (log line order of an unordered stream); text equal", ""
    if k.get("tool") == "test" or b.get("tool") == "test" or re.search(r"^\s*(Test Files|Tests)\s", tb + tk, re.M):
        fail = lambda t: sorted(set(re.findall(r"^[ \t]*(?:FAIL|×)[ \t]+(.+?)[ \t]*$", t, re.M)))
        summ = lambda t: [x.strip() for x in re.findall(r"^[ \t]*(?:Tests|Test Files)[ \t]+.*$", t, re.M)]
        fb, fk = fail(tb), fail(tk)
        if not tk.strip() and tb.strip():
            return "TEST VERDICT differs", "keel output EMPTY (%s), baseline %d FAIL lines" % (k.get("how"), len(fb))
        if fb == fk and summ(tb) == summ(tk):
            return "same failing tests + summary; only which lines an unordered vitest stream put inside the agent's tail/head window", ""
        return "TEST VERDICT differs", "FAIL only on baseline %s; only on keel %s; summary %s / %s" % (
            sorted(set(fb) - set(fk))[:2] or "-", sorted(set(fk) - set(fb))[:2] or "-", summ(tb)[-1:] or "-", summ(tk)[-1:] or "-")
    lb, lk = tb.split("\n"), tk.split("\n")
    for i in range(max(len(lb), len(lk))):
        x, y = (lb[i] if i < len(lb) else "<EOF>"), (lk[i] if i < len(lk) else "<EOF>")
        if x != y:
            return "unexplained", "line %d: baseline `%s` / keel `%s`" % (i + 1, x[:60], y[:60])
    return "unexplained", ""


def jget(p):
    try:
        return json.load(open(p))
    except Exception:
        return None


def keel_cpu(d):
    a, b = jget(os.path.join(d, "keel-stats-before.json")), jget(os.path.join(d, "keel-stats-after.json"))
    if not a or not b:
        return None
    for k in ("cpu_s", "cpu_seconds", "cpu"):
        if isinstance(a.get(k), (int, float)) and isinstance(b.get(k), (int, float)):
            return b[k] - a[k] if b[k] >= a[k] else None   # None: keeld restarted during the run (counter reset)
    return None


def base_cpu(d):
    a, b = jget(os.path.join(d, "cpu-before.json")), jget(os.path.join(d, "cpu-after.json"))
    if not a or not b:
        return None
    return sum(b[s]["vm_cpu_s"] - a[s]["vm_cpu_s"] for s in b if s in a and "vm_cpu_s" in a[s] and "vm_cpu_s" in b[s])


def summarize(calls, side, exclude=None, only=None):
    cs = [c for c in calls if (not exclude or (c["session"], c["idx"]) not in exclude) and (only is None or (c["session"], c["idx"]) in only)]
    ok = [c for c in cs if not c.get("error")]
    rec = [c for c in ok if c.get("match") is not None]
    by_tool = {}
    for c in ok:
        by_tool.setdefault(c["tool"], []).append(wait_s(c, side))
    hows = {}
    for c in cs:
        hows[c.get("how")] = hows.get(c.get("how"), 0) + 1
    return {"calls": len(cs), "errors": len(cs) - len(ok), "wait_s": sum(wait_s(c, side) for c in ok),
            "wall_s": sum((c.get("wall_ms") or 0) for c in ok) / 1000.0,
            "transport_s": sum(max(0.0, (c.get("wall_ms") or 0) / 1000.0 - wait_s(c, side)) for c in ok),
            "cpu_calls_s": sum((c.get("cpu_s") or 0) for c in ok),
            "identical": sum(1 for c in rec if c["match"]), "compared": len(rec),
            "mismatch": sum(1 for c in rec if c["match"] is False),
            "exit_same": sum(1 for c in ok if c.get("exit_match")), "hows": hows,
            "by_tool": {t: (len(v), pct(v, .5), pct(v, .95), sum(v)) for t, v in by_tool.items()}}


def fmt(x, n=1):
    return "-" if x is None else ("%.*f" % (n, x))


def table(title, S, sides):
    L = ["### " + title, "", "| metric | " + " | ".join(sides) + " |", "|---|" + "---|" * len(sides)]
    def row(name, f):
        L.append("| %s | %s |" % (name, " | ".join(f(S[s]) if s in S else "-" for s in sides)))
    row("tool calls (errors)", lambda s: "%d (%d)" % (s["calls"], s["errors"]))
    row("**total tool-wait s**", lambda s: "**%s**" % fmt(s["wait_s"]))
    row("raw client wall s (incl. transport)", lambda s: fmt(s["wall_s"]))
    row("transport s = client wall - server ms (excluded above, both sides)", lambda s: fmt(s["transport_s"]))
    row("identical to recorded output / compared", lambda s: "%d / %d (mismatch %d)" % (s["identical"], s["compared"], s["mismatch"]))
    row("same exit code", lambda s: "%d / %d" % (s["exit_same"], s["calls"] - s["errors"]))
    row("served how", lambda s: ", ".join("%s %d" % (k, v) for k, v in sorted(s["hows"].items(), key=lambda kv: str(kv[0]))))
    tools = sorted(set(t for s in S.values() for t in s["by_tool"]))
    for t in tools:
        row("%s p50 / p95 s (n)" % t, lambda s, t=t: ("%s / %s (%d)" % (fmt(s["by_tool"][t][1], 2), fmt(s["by_tool"][t][2], 2), s["by_tool"][t][0])) if t in s["by_tool"] else "-")
    L.append("")
    return L


def main():
    d = os.path.realpath(sys.argv[1])
    km = cost.parse_machines(sys.argv[sys.argv.index("--keel-machines") + 1]) if "--keel-machines" in sys.argv else []
    rows = {s: load(os.path.join(d, "calls-%s.jsonl" % s)) for s in ("baseline", "keel")}
    sides = [s for s in ("baseline", "keel") if rows[s]]
    with open(os.path.join(d, "calls.jsonl"), "w") as f:
        for s in sides:
            for r in rows[s]:
                if r.get("kind") == "call":
                    f.write(json.dumps(r) + "\n")
    calls = {s: [r for r in rows[s] if r.get("kind") == "call"] for s in sides}
    memo_keys = set((c["session"], c["idx"]) for c in calls.get("keel", []) if c.get("how") == "memo")
    pool = jget(os.path.join(d, "pool.json")) or {"type": "default", "sandboxes": []}
    ready = [s.get("ready_s") for s in pool.get("sandboxes", []) if s.get("ready_s")]
    fork_s = statistics.mean(ready) if ready else 0.0
    meta = next((r for r in rows[sides[0]] if r.get("kind") == "run_start"), {}) if sides else {}
    L = ["# keel race %s" % os.path.basename(d.rstrip("/")), "",
         "Traces: %s, sessions per side: %s, think scale: %s, normaliser: %s" % (meta.get("traces"), meta.get("n"), meta.get("think_scale"), meta.get("normalizer")),
         "Baseline: Boat parallel-agents recipe, one %s sandbox per session forked from keel-base, every call cold in its own checkout." % pool.get("type", "default"),
         "Tool-wait = server-side ms of each Exec API, transport removed the same way on both sides (baseline: command time inside its sandbox; keel: keeld time incl. its queue). Client wall incl. transport shown too.", ""]
    kb = jget(os.path.join(d, "keel-stats-before.json"))
    if kb and "keel" in sides:
        mode = (open(os.path.join(d, "keel-memo-mode.txt")).read().strip() if os.path.exists(os.path.join(d, "keel-memo-mode.txt")) else "keep")
        L += ["keeld fleet memo at start: %s entries (%s)." % (kb.get("memo_entries"), "emptied before the run" if mode == "cold" else "kept from earlier runs: memo hits may come from them"), ""]
    ends = {s: sum(1 for r in rows[s] if r.get("kind") == "session_end") for s in sides}
    skips = {s: sum(1 for r in rows[s] if r.get("kind") == "skip") for s in sides}
    L += ["Sessions finished: " + ", ".join("%s %d/%s" % (s, ends[s], meta.get("n")) for s in sides) +
          ("; skipped background/interrupted calls: " + ", ".join("%s %d" % (s, skips[s]) for s in sides) if any(skips.values()) else ""), ""]
    rtr = {s: sum(1 for c in calls[s] if c.get("retries")) for s in sides}
    if any(rtr.values()):
        L += ["Calls retried because the server was restarting (502/503/refused; tool-wait uses the server ms of the answered try): " +
              ", ".join("%s %d" % (s, rtr[s]) for s in sides), ""]
    S = {s: summarize(calls[s], s) for s in sides}
    only = None
    if len(sides) == 2:
        only = set((c["session"], c["idx"]) for c in calls["baseline"] if not c.get("error")) & set((c["session"], c["idx"]) for c in calls["keel"] if not c.get("error"))
        L += table("Calls finished on both sides (%d): the like-for-like comparison" % len(only), {s: summarize(calls[s], s, only=only) for s in sides}, sides)
    L += table("All calls each side finished", S, sides)
    if memo_keys:
        L += table("Excluding the %d calls keel served from fleet memo (same calls dropped on both sides)" % len(memo_keys),
                   {s: summarize(calls[s], s, memo_keys, only) for s in sides}, sides)
    else:
        L += ["(no fleet memo hits on the keel side, so the memo-excluded table equals the one above)", ""]
    if len(sides) == 2:
        bmap = {(c["session"], c["idx"]): c for c in calls["baseline"] if not c.get("error")}
        both = [(bmap[(c["session"], c["idx"])], c) for c in calls["keel"] if not c.get("error") and (c["session"], c["idx"]) in bmap]
        same = sum(1 for b, k in both if b.get("out_sha") == k.get("out_sha"))
        same_exit = sum(1 for b, k in both if b.get("exit") == k.get("exit"))
        L += ["### keel vs baseline on the same calls", "",
              "normalised output identical: **%d / %d**, same exit code: %d / %d" % (same, len(both), same_exit, len(both)), ""]
        diffs = [(b, k) for b, k in both if b.get("out_sha") != k.get("out_sha")]
        extra = [os.path.join(os.path.dirname(HERE), "workload", "blobs")]
        classes = {}
        for b, k in diffs:
            c, why = classify(d, b, k, extra)
            classes.setdefault(c, []).append((b, k, why))
        L += ["| class of difference | calls | example |", "|---|---|---|"]
        for c, lst in sorted(classes.items(), key=lambda kv: -len(kv[1])):
            b, k, why = lst[0]
            L.append("| %s | %d | %s #%d `%s` %s |" % (c, len(lst), k["session"], k["idx"], k["cmd"][:50].replace("\n", " ").replace("|", "\\|"), why.replace("|", "\\|")))
        unexplained = sum(len(v) for c, v in classes.items() if c.startswith("unexplained") or c.startswith("TEST VERDICT"))
        L += ["", "Identical after also dropping fs metadata (ls -l, mtime-ordered lists): **%d / %d**; unexplained or verdict-changing differences: **%d**" % (same + sum(len(v) for c_, v in classes.items() if c_.startswith("fs-metadata")), len(both), unexplained), ""]
    if only:
        L += ["### Where the time goes, like-for-like calls (sum of tool-wait s; keel loses where keel > baseline)", "",
              "| tool | calls | baseline s | keel s | keel / baseline |", "|---|---|---|---|---|"]
        for t in sorted(set(c["tool"] for c in calls["keel"] if (c["session"], c["idx"]) in only)):
            sb = sum(wait_s(c, "baseline") for c in calls["baseline"] if (c["session"], c["idx"]) in only and c["tool"] == t)
            sk = sum(wait_s(c, "keel") for c in calls["keel"] if (c["session"], c["idx"]) in only and c["tool"] == t)
            n = sum(1 for c in calls["keel"] if (c["session"], c["idx"]) in only and c["tool"] == t)
            L.append("| %s | %d | %.1f | %.1f | %s%s |" % (t, n, sb, sk, ("%.2fx" % (sk / sb)) if sb > 0 else "-", " **keel loses**" if sk > sb else ""))
        L += ["", "| keel served how | calls | baseline s for those calls | keel s |", "|---|---|---|---|"]
        for h in sorted(set(c.get("how") for c in calls["keel"] if (c["session"], c["idx"]) in only), key=str):
            ks = [(c["session"], c["idx"]) for c in calls["keel"] if (c["session"], c["idx"]) in only and c.get("how") == h]
            sb = sum(wait_s(c, "baseline") for c in calls["baseline"] if (c["session"], c["idx"]) in set(ks))
            sk = sum(wait_s(c, "keel") for c in calls["keel"] if (c["session"], c["idx"]) in set(ks))
            L.append("| %s | %d | %.1f | %.1f |" % (h, len(ks), sb, sk))
        L.append("")
    if only:
        kmap = {(c["session"], c["idx"]): c for c in calls["keel"]}
        bmap2 = {(c["session"], c["idx"]): c for c in calls["baseline"]}
        L += ["### By tool and how keel served it (like-for-like calls)", "", "| tool | how | calls | baseline s | keel s | keel - baseline s |", "|---|---|---|---|---|---|"]
        grp = {}
        for key in only:
            g_ = grp.setdefault((kmap[key]["tool"], str(kmap[key].get("how"))), [0, 0.0, 0.0])
            g_[0] += 1; g_[1] += wait_s(bmap2[key]); g_[2] += wait_s(kmap[key])
        for (t, h), (n, sb, sk) in sorted(grp.items()):
            L.append("| %s | %s | %d | %.1f | %.1f | %+.1f%s |" % (t, h, n, sb, sk, sk - sb, " **loss**" if sk > sb + 0.05 else ""))
        L += ["", "### Why slow: the 10 like-for-like calls with the largest keel - baseline (queue = keeld time not spent running the command)", "",
              "| call | tool | how | baseline s | keel s | keel run s | keel queue s | cmd |", "|---|---|---|---|---|---|---|---|"]
        for key in sorted(only, key=lambda x: -(wait_s(kmap[x]) - wait_s(bmap2[x])))[:10]:
            kc, bc = kmap[key], bmap2[key]
            det = kc.get("detail") or {}
            run = det.get("run_ms")
            L.append("| %s#%d | %s | %s | %.1f | %.1f | %s | %s | `%s` |" % (key[0], key[1], kc["tool"], kc.get("how"), wait_s(bc), wait_s(kc),
                     fmt(run / 1000.0 if run is not None else None), fmt((kc["ms"] - run) / 1000.0 if run is not None and kc.get("ms") is not None else None),
                     kc["cmd"][:60].replace("\n", " ").replace("|", "\\|")))
        # fair accounting (a): tool-wait per session, sessions finished on both sides
        fin = {s: set(r["session"] for r in rows[s] if r.get("kind") == "session_end" and r.get("calls") is not None) for s in sides}
        both_s = sorted(fin["baseline"] & fin["keel"])
        per = {s: [sum(wait_s(c) for c in calls[s] if c["session"] == x and not c.get("error")) for x in both_s] for s in sides}
        if both_s:
            L += ["", "### Fair accounting", "",
                  "(a) tool-wait per agent session, the %d sessions finished on both sides: baseline mean %.0f s (median %.0f) vs keel mean %.0f s (median %.0f)" % (
                      len(both_s), statistics.mean(per["baseline"]), statistics.median(per["baseline"]), statistics.mean(per["keel"]), statistics.median(per["keel"])), "",
                  "| session | baseline s | keel s |", "|---|---|---|"] + ["| %s | %.0f | %.0f |" % (x, a_, b_) for x, a_, b_ in zip(both_s, per["baseline"], per["keel"])]
        L.append("")
    L += ["### Cost and CPU", "", "| | " + " | ".join(sides) + " |", "|---|" + "---|" * len(sides)]
    C = {s: cost.side_cost(rows[s], s, pool.get("type", "default"), fork_s, km) for s in sides}
    cpu = {"baseline": base_cpu(d), "keel": keel_cpu(d)}
    L.append("| machines | " + " | ".join(C[s]["machines"] for s in sides) + " |")
    def sess_time(s):
        ends_ = [r for r in rows[s] if r.get("kind") == "session_end"]
        th = sum(r.get("think_rec_ms", 0) for r in ends_) / 1000.0
        return th, th + S[s]["wait_s"]
    L.append("| agent session time, sum (recorded think + tool wait) s | " + " | ".join("%s (think %s)" % (fmt(sess_time(s)[1], 0), fmt(sess_time(s)[0], 0)) for s in sides) + " |")
    L.append("| sandbox-seconds, as replayed | " + " | ".join(fmt(C[s]["sandbox_s_replayed"], 0) for s in sides) + " |")
    L.append("| $ as replayed | " + " | ".join("$%.4f" % C[s]["usd_replayed"] for s in sides) + " |")
    L.append("| sandbox-seconds, real think time | " + " | ".join(fmt(C[s]["sandbox_s_real_think"], 0) for s in sides) + " |")
    L.append("| $ with real think time | " + " | ".join("$%.4f" % C[s]["usd_real_think"] for s in sides) + " |")
    # per use: what the calls themselves held (queue excluded): keel = run-seconds x one large (8 vCPU) per call (upper bound: most
    # calls use fewer cores), baseline = command seconds x its default sandbox. Next to the whole-fleet rows above.
    if "keel" in calls and "baseline" in calls:
        def run_s(c):   # cold: run_ms; warm handler: worker_ms/handler_ms (its worker's run); memo/dedupe: check_ms
            d_ = c.get("detail") or {}
            for k_ in ("run_ms", "worker_ms", "handler_ms"):
                if d_.get(k_) is not None:
                    return d_[k_] / 1000.0
            if c.get("how") in ("memo", "dedupe", "memo-state", "memo-file"):
                return (d_.get("check_ms") or 0) / 1000.0
            return (c.get("ms") or 0) / 1000.0
        ku = sum(run_s(c) for c in calls["keel"] if not c.get("error"))
        bu = sum(wait_s(c) for c in calls["baseline"] if not c.get("error"))
        L.append("| $ per use (calls only, queue/idle excluded): baseline = command s x 1 default; keel = run s x 1 large per call (upper bound) | $%.4f (%.0f s) | $%.4f (%.0f s) |" % (
            cost.dollars(pool.get("type", "default"), bu), bu, cost.dollars("large", ku), ku))
        spans = {}
        for s in sides:
            ts = [c.get("t_start") for c in calls[s] if c.get("t_start")]
            te = [r.get("t") for r in rows[s] if r.get("kind") == "session_end"] + [c.get("t_end") for c in calls[s] if c.get("t_end")]
            spans[s] = (max(te) - min(ts)) if ts and te else None
        L.append("| run span s (first call to last session end) | " + " | ".join(fmt(spans.get(s), 0) for s in sides) + " |")
        heavy = [c for c in calls["keel"] if not c.get("error") and c.get("tool") in ("test", "typecheck", "lint") and c.get("how") in ("memo", "dedupe", "memo-state", "memo-file")]
        bmap = {(c["session"], c["idx"]): c for c in calls["baseline"] if not c.get("error")}
        hb = sum(wait_s(bmap[(c["session"], c["idx"])]) for c in heavy if (c["session"], c["idx"]) in bmap)
        hk = sum(wait_s(c) for c in heavy)
        nheavy = len([c for c in calls["keel"] if not c.get("error") and c.get("tool") in ("test", "typecheck", "lint")])
        L.append("| heavy calls (test/typecheck/lint) keel answered without running them (memo, dedupe, memo-state/file): calls of %d; baseline s for those; keel s | - | %d; %.0f s; %.0f s |" % (nheavy, len(heavy), hb, hk))
    if "keel" in C and km and any(t != "large" for t, n in km):
        big = sum(n for t, n in km)
        L.append("| $ with real think time if keel ran on %d x large (same seconds assumed, not measured) | - | $%.4f |" % (big, cost.dollars("large", C["keel"]["sandbox_s_real_think"] / max(1, big) * big)))
    if "keel" in C and "baseline" in C and km:
        bends = [r for r in rows["baseline"] if r.get("kind") == "session_end"]
        bwait = {}
        for c in calls["baseline"]:
            if not c.get("error"):
                bwait[c["session"]] = bwait.get(c["session"], 0) + wait_s(c)
        T_b = max([r.get("think_rec_ms", 0) / 1000.0 + bwait.get(r["session"], 0) for r in bends] or [0])
        n_eq = C["baseline"]["usd_real_think"] / max(1e-9, cost.dollars("large", T_b))
        VC = {"small": 2, "default": 4, "large": 8, "xlarge": 16}
        v_meas = sum(VC[t] * n for t, n in km)
        L.append("| (c) equal $: the baseline's spend buys this many large machines for its %.0f s run | - | %.1f x large (%d vCPU; baseline used %d) |" % (
            T_b, n_eq, int(n_eq * 8), 4 * len(bends)))
        SL = {s: summarize(calls[s], s, only=only) for s in sides} if only else S
        kw = SL["keel"]["wait_s"]
        L.append("| like-for-like tool-wait s: keel measured on %s (%d vCPU) / CPU-bound ESTIMATE at equal $ (x %d/%d vCPU; not measured) | %.0f | %.0f / %.0f |" % (
            C["keel"]["machines"], v_meas, v_meas, int(n_eq * 8), SL["baseline"]["wait_s"], kw, kw * v_meas / max(1, int(n_eq * 8))))
    L.append("| CPU-s: baseline /proc/stat of all VMs; keel keeld /stats cpu_s (only what keeld accounts) | " + " | ".join(fmt(cpu.get(s)) for s in sides) + " |")
    L.append("| CPU-s of the tool processes (rusage) | " + " | ".join(fmt(S[s]["cpu_calls_s"]) for s in sides) + " |")
    L += ["", "Note: per vCPU-hour, small/default/large all cost $0.009 and xlarge $0.0125 (+39%): consolidating onto xlarge pays a premium.",
          "Prices: " + json.dumps(cost.PRICE_PER_H) + " per hour, " + cost.CITE + ". Fork-ready time per baseline sandbox: %.1f s (measured at pool creation)." % fork_s, ""]
    open(os.path.join(d, "table.md"), "w").write("\n".join(L))
    print("\n".join(L))


if __name__ == "__main__":
    main()
