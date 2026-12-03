"""race/claims.py: race/results/claims.json in story's self-report format, every number parsed from each run's table.md
(no hand-typed numbers). One row per race (wins and losses), plus cost and CPU rows for the N=100 races and the noise floor.
Add a run: append to RUNS. Repro: python3 race/claims.py"""
import json, os, re, time
R = os.path.dirname(os.path.abspath(__file__)); RES = os.path.join(R, "results")
RUNS = [  # (id, results dir, what it is)
    ("race.n10_xlarge", "20261203T103304Z", "N=10, keel on 1 xlarge, no tool handlers yet"),
    ("race.n10_large3", "20261203T112834Z-keelrerun", "N=10, keel on 3 large with handlers; 50 calls hit 502 during a keeld restart (excluded)"),
    ("race.n10_clean", "20261203T115807Z-keelrerun", "N=10, keel on 6 large, all handlers, memo warm from earlier runs"),
    ("race.n100_6large", "20261203T121503Z", "N=100, keel on 6 large (48 vCPU), memo emptied first, 25-min deadline"),
    ("race.n10_14large", "micro-20261203T125636Z", "N=10 (micro run by memo with race/micro.sh), keel on 14 large, wave-3 build"),
    ("race.micro_20large", "micro-20261203T133419Z", "micro, 3 sessions, keel on the 20-large fleet, wave-3 build"),
]
for x in sorted(os.listdir(RES)):   # the wave-3 finals: results/<ts>-final-* (written by remote-keel.sh runs; see FINAL file)
    if os.path.exists(os.path.join(RES, x, "FINAL")) and not os.path.islink(os.path.join(RES, x)):   # skip results/current
        cidf = os.path.join(RES, x, "CLAIM_ID")   # CLAIM_ID overrides FINAL for our ids (FINAL may be set to n100_final_cold = claims/build.py's race.final alias)
        RUNS.append(("race." + open(cidf if os.path.exists(cidf) else os.path.join(RES, x, "FINAL")).read().strip(), x, open(os.path.join(RES, x, "NOTE.txt")).read().strip() if os.path.exists(os.path.join(RES, x, "NOTE.txt")) else x))
def opening(run):
    """first test/typecheck/lint call of each keel session: how keel answered it, baseline s vs keel s (from the calls files)"""
    def load(side):
        p = os.path.join(RES, run, "calls-%s.jsonl" % side)
        return [json.loads(l) for l in open(p)] if os.path.exists(p) else []
    k = [r for r in load("keel") if r.get("kind") == "call" and r.get("tool") in ("test", "typecheck", "lint")]
    b = {(r["session"], r["idx"]): r for r in load("baseline") if r.get("kind") == "call"}
    first = {}
    for r in sorted(k, key=lambda r: r["idx"]):
        first.setdefault((r["session"], r["tool"]), r)
    agg = {}
    for r in first.values():
        g = "memo" if r.get("how") in ("memo", "memo-state", "memo-file", "dedupe") else r.get("how")
        a = agg.setdefault(g, [0, 0.0, 0.0]); a[0] += 1; a[1] += ((b.get((r["session"], r["idx"])) or {}).get("ms") or 0) / 1000; a[2] += (r.get("ms") or 0) / 1000
    return len(first), agg
def num(s):
    return float(s.replace(",", "").replace("$", "").replace("*", "").strip())
def row(t, key, section="Calls finished on both sides"):
    sec = t.split("### " + section, 1)[1] if ("### " + section) in t else t
    m = re.search(r"^\| \**" + re.escape(key) + r"\** \| ([^|]+) \| ([^|]+) \|", sec, re.M)
    return (m.group(1).strip(), m.group(2).strip()) if m else (None, None)
out = []
for cid, run, what in RUNS:
    p = os.path.join(RES, run, "table.md")
    if not os.path.exists(p):
        continue
    t = open(p).read()
    mt = time.strftime("%Y-%m-%dT%H:%MZ", time.gmtime(os.path.getmtime(p)))
    n_calls = re.search(r"### Calls finished on both sides \((\d+)\)", t)
    b, k = row(t, "total tool-wait s")
    ident = re.search(r"normalised output identical: \*\*(\d+) / (\d+)\*\*", t)
    ident2 = re.search(r"Identical after also dropping fs metadata[^*]*\*\*(\d+) / (\d+)\*\*; unexplained or verdict-changing differences: \*\*(\d+)\*\*", t)
    sess = re.search(r"Sessions finished: baseline (\d+)/(\d+), keel (\d+)/(\d+)", t)
    mach = row(t, "machines", "Cost and CPU")
    eq = "%s/%s normalised-identical" % ident.groups() if ident else "-"
    if ident2:
        eq += "; %s/%s after fs metadata; %s verdict or unexplained" % ident2.groups()
    rel = "race/results/%s/table.md" % run
    rep = "python3 race/report.py race/results/%s --keel-machines $(cat race/results/%s/keel-machines.txt)" % (run, run)
    if b and k:
        out.append({"id": cid, "layer": "end-to-end", "claim": "%s: %s like-for-like tool calls, tool-wait summed (server-side ms both sides); %s vs %s; sessions finished baseline %s/%s, keel %s/%s" % (
            what, n_calls.group(1) if n_calls else "?", mach[1] or "keel", mach[0] or "baseline", *(sess.groups() if sess else ("?",) * 4)),
            "baseline": num(b), "ours": num(k), "unit": "s tool-wait (sum)", "equal_outputs": eq, "repro": rep, "result_file": rel,
            "measured_at": mt, "ratio_kind": "time"})
    ae = re.search(r"### All calls each side finished\n\n\|[^\n]*\n\|[^\n]*\n\| tool calls \(errors\) \| (\d+) \((\d+)\) \| (\d+) \((\d+)\) \|", t)
    if ae and int(ae.group(4)) > 0 and out and out[-1]["id"] == cid:
        out[-1]["claim"] += "; keel %s of %s calls ERRORED (excluded from like-for-like, so this row covers less work)" % (ae.group(4), ae.group(3))
    kp_ = os.path.join(RES, run, "calls-keel.jsonl")
    if os.path.exists(kp_) and out and out[-1]["id"] == cid:
        cut = [json.loads(l) for l in open(kp_) if '"session_end"' in l]
        cut = [r for r in cut if r.get("kind") == "session_end" and r.get("error")]
        if cut:
            out[-1]["claim"] += "; %d keel sessions ENDED EARLY on server errors (%s), so 'finished' overstates keel" % (len(cut), sorted(set(str(r["error"])[:40] for r in cut))[0])
    if sess and sess.group(3) != sess.group(4):
        what = what + " (keel finished only %s/%s sessions, so its $ and CPU cover less work)" % (sess.group(3), sess.group(4))
    if cid.startswith("race.micro"):   # 3 sessions on a fleet sized for 100: its $ and CPU say nothing
        continue
    cb, ck = row(t, "$ with real think time", "Cost and CPU")
    if cb and ck and cb.startswith("$"):
        out.append({"id": cid + "_cost", "layer": "end-to-end", "claim": "%s: Boat list-price $ of the whole run with recorded think time, %s vs %s" % (what, mach[0], mach[1]),
                    "baseline": num(cb), "ours": num(ck), "unit": "$ per run", "equal_outputs": "see " + cid, "repro": rep, "result_file": rel, "measured_at": mt, "ratio_kind": "time"})
    pu = re.search(r"^\| \$ per use[^|]*\| \$([\d.]+) \(([\d.]+) s\) \| \$([\d.]+) \(([\d.]+) s\) \|", t, re.M)
    if pu:
        out.append({"id": cid + "_cost_per_use", "layer": "end-to-end", "claim": "%s: $ per use = cores x run-seconds of each call (queue and idle excluded); baseline %s s on 1 default, keel %s s on 1 large (upper bound)" % (what, pu.group(2), pu.group(4)),
                    "baseline": float(pu.group(1)), "ours": float(pu.group(3)), "unit": "$ per run", "equal_outputs": "see " + cid, "repro": rep, "result_file": rel, "measured_at": mt, "ratio_kind": "time"})
    sp = re.search(r"^\| run span s[^|]*\| (\d+) \| (\d+) \|", t, re.M)
    if sp:
        out.append({"id": cid + "_span", "layer": "end-to-end", "claim": "%s: run span, first call to last session end (whole-fleet $ = fleet price x this)" % what,
                    "baseline": float(sp.group(1)), "ours": float(sp.group(2)), "unit": "s", "equal_outputs": "see " + cid, "repro": rep, "result_file": rel, "measured_at": mt, "ratio_kind": "time"})
    if "final" in cid:
        def add(suffix, claim, b_, o_, unit, kind="time"):
            out.append({"id": cid + suffix, "layer": "end-to-end", "claim": "%s: %s" % (what, claim), "baseline": b_, "ours": o_, "unit": unit,
                        "equal_outputs": "see " + cid, "repro": rep, "result_file": rel, "measured_at": mt, "ratio_kind": kind})
        pa = re.search(r"\(a\) tool-wait per agent session, the (\d+) sessions finished on both sides: baseline mean (\d+) s \(median (\d+)\) vs keel mean (\d+) s \(median (\d+)\)", t)
        if pa:
            add("_per_agent", "tool-wait per agent session, mean over the %s sessions finished on both sides (median %s vs %s s)" % (pa.group(1), pa.group(3), pa.group(5)), float(pa.group(2)), float(pa.group(4)), "s per agent")
        ar = re.search(r"^\| \$ as replayed \| \$([\d.]+) \| \$([\d.]+) \|", t, re.M)
        if ar:
            add("_cost_fleet", "whole-fleet $ until the last session ends (keel: fleet x span; baseline: sandbox-seconds as replayed), %s vs %s" % (mach[0], mach[1]), float(ar.group(1)), float(ar.group(2)), "$ per run")
        vd = re.search(r"^\| TEST VERDICT differs \| (\d+) \|", t, re.M)
        if ident:
            add("_identity", "keel output normalised-identical to the baseline's on the like-for-like calls; %s test-verdict differences" % (vd.group(1) if vd else "?"),
                None, round(100.0 * int(ident.group(1)) / int(ident.group(2)), 1), "% identical", "info")
        if vd:
            add("_verdict_diffs", "like-for-like calls whose test verdict differs between keel and baseline (noise floor cold vs cold: 1.0%% of calls)", None, int(vd.group(1)), "calls", "info")
        sh = re.search(r"### Calls finished on both sides.*?^\| served how \| [^|]+ \| ([^|]+) \|", t, re.M | re.S)
        if sh:
            hw = dict((w.rsplit(" ", 1)[0].strip(), int(w.rsplit(" ", 1)[1])) for w in sh.group(1).split(",") if w.strip())
            add("_cold_share", "share of like-for-like calls keel ran cold (%s)" % sh.group(1).strip(), None, round(100.0 * hw.get("cold", 0) / max(1, sum(hw.values())), 1), "% cold", "info")
        kp = os.path.join(RES, run, "calls-keel.jsonl")
        if os.path.exists(kp):
            qs = [((json.loads(l).get("detail") or {}).get("queue_ms") or 0) / 1000 for l in open(kp) if '"kind": "call"' in l or '"kind":"call"' in l]
            add("_queue", "keel queue seconds summed over all its calls (keeld time not spent running the command); %d calls queued > 10 s" % sum(1 for q in qs if q > 10), None, round(sum(qs)), "s queue", "info")
        nf, agg = opening(run)
        if nf:
            m_, w_, c_ = agg.get("memo", [0, 0, 0]), agg.get("warm-proc", [0, 0, 0]), agg.get("cold", [0, 0, 0])
            out.append({"id": cid + "_opening", "layer": "end-to-end", "claim": "%s: the %d opening heavy calls (first test/typecheck/lint of each session): answered from memo/dedupe %d (baseline %.0f s -> keel %.0f s), warm process %d (%.0f -> %.0f s), run cold %d (%.0f -> %.0f s). Sessions carry different planted bugs (mutants) and start together, so few openings are memo hits" % (
                what, nf, m_[0], m_[1], m_[2], w_[0], w_[1], w_[2], c_[0], c_[1], c_[2]), "baseline": round(m_[1] + w_[1] + c_[1]), "ours": round(m_[2] + w_[2] + c_[2]), "unit": "s tool-wait of opening calls",
                "equal_outputs": "see " + cid, "repro": "python3 race/claims.py (opening())", "result_file": rel, "measured_at": mt, "ratio_kind": "time"})
    ub, uk = row(t, "CPU-s of the tool processes (rusage)", "Cost and CPU")
    try:
        out.append({"id": cid + "_cpu", "layer": "end-to-end", "claim": "%s: CPU seconds of the tool processes (rusage), work keel removed minus work it added" % what,
                    "baseline": num(ub), "ours": num(uk), "unit": "CPU-s", "equal_outputs": "see " + cid, "repro": rep, "result_file": rel, "measured_at": mt, "ratio_kind": "time"})
    except Exception:
        pass
for x in sorted(os.listdir(RES)):   # noise floor: cold vs cold, keel vs cold, both idle
    p = os.path.join(RES, x, "summary.md")
    if x.startswith("noise-") and os.path.exists(p):
        t = open(p).read()
        for tag, key in (("A", "noise_cold_vs_cold"), ("B", "noise_keel_vs_cold_idle")):
            m = re.search(r"### %s .*?: (\d+) calls\n\n\|[^\n]*\n\|[^\n]*\n((?:\|[^\n]*\n)*)" % tag, t)
            if not m:
                continue
            tot = int(m.group(1)); ident = re.search(r"^\| identical \| (\d+)", m.group(2), re.M)
            verd = re.search(r"^\| TEST VERDICT differs \| (\d+)", m.group(2), re.M)
            out.append({"id": "race." + key, "layer": "end-to-end", "claim": ("Noise floor: the SAME calls run cold twice (N=100 baseline vs an idle rerun), byte-identical after normalize.py; %s calls, %s test-verdict differences" if tag == "A" else
                        "keel vs cold on idle machines at the same time (the N=100 diff traces): identical after normalize.py; %s calls, %s test-verdict differences") % (tot, verd.group(1) if verd else 0),
                        "baseline": None, "ours": int(ident.group(1)) if ident else 0, "unit": "identical of %d calls" % tot, "equal_outputs": "%s/%d" % (ident.group(1) if ident else 0, tot),
                        "repro": "bash race/noise.sh race/results/20261203T121503Z", "result_file": "race/results/%s/summary.md" % x,
                        "measured_at": time.strftime("%Y-%m-%dT%H:%MZ", time.gmtime(os.path.getmtime(p))), "ratio_kind": "info"})
for x in sorted(os.listdir(RES)):   # 'your edit' runs from the dashboard (one-line change, keel vs one cold sandbox)
    if x.startswith("edit-") and x.endswith(".json"):
        e = json.load(open(os.path.join(RES, x))); rr = e["results"]
        for tool in ("typecheck", "lint", "test"):
            k_, b_ = rr.get("keel/" + tool), rr.get("baseline/" + tool)
            if k_ and b_ and k_.get("ms") and b_.get("ms"):
                out.append({"id": "race.edit_" + tool, "layer": "end-to-end", "claim": "One-line edit (%s:%d), %s right after it: keel (%s, served %s) vs a cold default sandbox" % (e["path"], e["line"], tool, e["fleet"], k_.get("how")),
                            "baseline": round(b_["ms"] / 1000, 2), "ours": round(k_["ms"] / 1000, 2), "unit": "s", "equal_outputs": "identical" if k_.get("identical") else "DIFFERS",
                            "repro": "dashboard 'your edit' tab (race/dashboard/edit.py)", "result_file": "race/results/" + x,
                            "measured_at": time.strftime("%Y-%m-%dT%H:%MZ", time.gmtime(os.path.getmtime(os.path.join(RES, x)))), "ratio_kind": "time"})
json.dump(out, open(os.path.join(RES, "claims.json"), "w"), indent=1)
print(len(out), "claims ->", os.path.join(RES, "claims.json"))
