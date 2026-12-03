"""claims/readme_blocks.py: the README blocks that build.py regenerates from claims.json (called by claims/build.py).
Blocks: top (one row per layer), lose8 (the 8 most instructive losses), ask (what we would ask Boat for),
claims (every claim, grouped by layer), losses (every loss / no-gain row). Text outside the markers is hand-written."""
import re

BT = chr(96)

GROUPS = [
    ("wl", "Where the time goes (recorded agent sessions, workload/)"),
    ("warm", "Warm tools: tsc and coverage-selected tests (warm/)"),
    ("native", "tsgo, the native TypeScript compiler (native/)"),
    ("rw", "Rewrites: keel-lint and the vitest transform cache (rewrite/)"),
    ("burst", "One test suite spread over several machines (burst/)"),
    ("memo", "Fleet memo, router, transport (memo/)"),
    ("cfgtc", "Config edits: typecheck served warm with the new config (cfgtc/)"),
    ("cfgtest", "Config edits: tests and lint served warm with the new config (cfgtest/)"),
    ("front", "Rust front for small calls (front/)"),
    ("trace", "Read-set tracer, eBPF (trace/)"),
    ("sub", "microVM clones: Firecracker inside a Boat sandbox (substrate/)"),
    ("mesh", "Remote fork: a warm template on another machine (mesh/)"),
    ("res", "Resume a tool run from a checkpoint (resume/)"),
    ("spec", "Speculative tool calls (spec/)"),
    ("gen", "Second stack: pydantic, Python (gen/)"),
    ("race", "End-to-end races (race/)"),
    ("live", "Live Claude Code agents, keel vs plain sandboxes (live/)"),
    ("not", "Not attempted"),
]

LOSE8 = [
    ("race.n10_xlarge", "keel put 10 agents on one 16-vCPU machine before any handler removed work, so heavy calls waited in keeld's queue (" + BT + "race.queue" + BT + ")."),
    ("race.n100_6large", "keel ran on 48 vCPU against the baseline's 400; it used a third of the CPU-s, but calls waited in its queue and it finished fewer sessions by the deadline."),
    ("wl.memo_ceiling", "agents almost never repeat a heavy call on the same files, so a memo of whole commands has little to replay."),
    ("warm.vitest_graph", "the app imports almost every module, so selecting tests by import graph still runs most test files."),
    ("warm.vitest_cov_p95", "an edit to code that many tests cover selects many test files; 2 warm workers run them slower than a cold run on 16 vCPU."),
    ("sub.clone_vs_process", "each page a clone writes for the first time is a copy-on-write fault under nested paging; a plain process pays none."),
    ("live.r1.tool_wait", "live agents start with the full test suite and rerun it; on keel those runs queued for the few whole-suite slots that all 10 agents shared, and agents ran out of time: " + BT + "live.r1.solve_rate" + BT + "."),
    ("gen.w2_gitdir", "every pytest unit read most of the package, so few units were skipped, and tracing plus per-unit startup cost more than they saved (wave 3 fixed it with coverage: " + BT + "gen.v3_sessions" + BT + ")."),
]


LABEL8 = {"warm.vitest_cov_p95": "Coverage-selected tests, slowest 5% of edits",
          "gen.w2_gitdir": "pydantic (Python), keel unchanged: per-file pytest units",
          "live.r1.tool_wait": "10 live Claude Code agents (Haiku): time waiting on Bash calls",
          "sub.clone_vs_process": "node -e 1 in a microVM clone vs a plain process"}


def render(readme, out, built, SHORT, fmt, aliases):
    C = {c["id"]: c for c in out if c.get("status") == "measured"}
    for a, o in aliases.items():
        if o in C:
            C.setdefault(a, C[o])

    def code(s):
        return BT + s + BT

    def need(*ids):
        for i in ids:
            if i not in C:
                raise KeyError(i)

    def num(i, k):
        return fmt(C[i][k])

    def bk(i):
        c = C[i]
        return f"{fmt(c['baseline'])} -> {fmt(c['ours'])} {c.get('unit', '')}".strip()

    def by(i):
        r = C[i].get("ratio")
        if not r:
            return "-"
        return f"{r:.2f}x less" if r >= 1 else f"{1 / r:.2f}x more"

    def eqs(i):
        m = re.search(r"\d+/\d+", str(C[i].get("equal_outputs", "")))
        return m.group(0) if m else "-"

    def ids(*xs):
        return ", ".join(code(aliases.get(x, x)) for x in xs)

    def pct(i):
        c = C[i]
        return f"{100 * (1 - c['ours'] / c['baseline']):.0f}%"

    TOP = []

    def row(layer, fn, *cids, show=None):
        try:
            need(*cids)
            TOP.append((layer, fn(), ids(*(show or cids))))
        except Exception as e:
            TOP.append((layer, f"[pending: {e}]", ids(*(show or cids))))

    def wl():
        t = C["wl.tool_share"]["claim"]
        g = lambda k: re.search(k + r" (\d+)%", t).group(1)
        return f"Tool calls are {g('tool execs')}% of agent session wall time. Of tool time: tests {g('test')}%, typecheck {g('typecheck')}%, lint {g('lint')}%, format {g('format')}%."
    row("Where the time goes", wl, "wl.tool_share")
    row("Tests, selected by coverage", lambda: f"Run only the test files whose coverage touches the edit. Median edit: {bk('warm.vitest_cov')} ({by('warm.vitest_cov')} time; {eqs('warm.vitest_cov')} same per-test verdicts). Slowest 5% of edits: {bk('warm.vitest_cov_p95')} ({by('warm.vitest_cov_p95')} time).", "warm.vitest_cov", "warm.vitest_cov_p95")
    row("Typecheck: warm tsc, tsgo", lambda: f"tsc kept in memory, body edit: {bk('warm.tsc_body')}; exported-type edit: {bk('warm.tsc_api')}. tsgo where its output equals tsc's: {bk('native.tsgo')} ({eqs('native.tsgo')} equal).", "warm.tsc_body", "warm.tsc_api", "native.tsgo")
    row("Lint", lambda: f"keel-lint (Rust; warm ESLint for what it cannot prove), first call after an edit, 307 mutants: {bk('rw.lint_oracle')}, {eqs('rw.lint_oracle')} equal to ESLint.", "rw.lint_oracle")
    row("Read-set tracer", lambda: f"Recording what a full ESLint run reads: strace {num('trace.vs_strace', 'baseline')} s, eBPF keel-trace {num('trace.vs_strace', 'ours')} s, no tracer {num('trace.overhead', 'baseline')} s. Paths strace saw and keel-trace missed: 0 ({C['trace.reads']['equal_outputs'].split(' ')[0]} commands).", "trace.vs_strace", "trace.overhead", "trace.reads")
    row("microVM clone vs boat fork", lambda: f"A fresh isolated machine that runs true: boat fork {num('sub.clone', 'baseline')} ms, Firecracker memory clone inside a sandbox {num('sub.clone', 'ours')} ms. Nested paging: a clone's first write to a 4 KiB page costs {num('sub.native_touch_overhead', 'baseline')}x the host's own write on Boat, {num('sub.native_touch_overhead', 'ours')}x on bare metal.", "sub.clone", "sub.native_touch_overhead")
    row("Remote fork", lambda: f"First result from a warm template on a machine that has nothing: boat fork + celld restart + first clone {num('mesh.first_contact', 'baseline')} ms, pages pulled on demand over IPv6 {num('mesh.first_contact', 'ours')} ms. A local clone takes {num('mesh.vs_local', 'baseline')} ms.", "mesh.first_contact", "mesh.vs_local")
    row("Second stack: pydantic", lambda: f"Wave 2, keel unchanged (per-file pytest units memoized by read-set): {bk('gen.w2_gitdir')}, a loss. Wave 3, coverage-selected test files: {bk('gen.v3_sessions')} ({by('gen.v3_sessions')} time; {C['gen.v3_sessions']['equal_outputs']}); cost {bk('gen.v3_cost')}.", "gen.w2_gitdir", "gen.v3_sessions", "gen.v3_cost")

    def races():
        fin100 = re.search(r"keel (\d+/\d+)", C["race.n100_6large"]["claim"]).group(1)
        s = [f"(1) 10 agents, keel on 1 xlarge, no handlers yet: {bk('race.n10_xlarge')} ({by('race.n10_xlarge')} time).",
             f"(2) 10 agents, all handlers, keel on 6 large: {bk('race.n10_clean')} ({C['race.n10_clean']['verdict']}); cost {bk('race.n10_clean_cost')}.",
             f"(3) 100 agents, keel on 6 large: {bk('race.n100_6large')} ({by('race.n100_6large')} time), CPU {bk('race.n100_6large_cpu')} ({by('race.n100_6large_cpu')}), cost {bk('race.n100_6large_cost')} ({pct('race.n100_6large_cost')} less); keel finished {fin100} sessions."]
        if "live.r1.tool_wait" in C and "live.r1.solve_rate" in C:
            ls = C["live.r1.solve_rate"]
            s.append(f"(4) 10 live Claude Code agents (Haiku), keel on 6 large: {bk('live.r1.tool_wait')} ({by('live.r1.tool_wait')} time); bugs solved {fmt(ls['baseline'])} vs {fmt(ls['ours'])} of 10.")
        if "memo.micro_w3_14" in C:
            s.append(f"(5) The same 10 recorded sessions as (2), wave-3 build, keel on 14 large (112 vCPU against 40): {bk('memo.micro_w3_14')} ({by('memo.micro_w3_14')} time; {C['memo.micro_w3_14']['verdict']}: {(re.search(r'\d+/\d+', str(C['memo.micro_w3_14'].get('equal_outputs'))) or re.search('.*', '-')).group(0)} calls equal after fs metadata).")
        if "live.s1.wall" in C and "live.s1.solve_rate" in C:
            ss = C["live.s1.solve_rate"]
            s.append(f"(6) 10 live Claude Code agents (Haiku, 5 bugs x 2), wave-3 keel on 14 large: wall {bk('live.s1.wall')} ({by('live.s1.wall')} time), tool-wait {bk('live.s1.tool_wait')}; bugs solved {fmt(ss['baseline'])} vs {fmt(ss['ours'])} of 10; cost {bk('live.s1.cost')}.")
        if "memo.micro_w3_20" in C:
            s.append(f"(7) The same 10 recorded sessions, final fleet, keel on 20 large (160 vCPU against 40): {bk('memo.micro_w3_20')} ({by('memo.micro_w3_20')} time; {C['memo.micro_w3_20']['verdict']}: {(re.search(r'\d+/\d+', str(C['memo.micro_w3_20'].get('equal_outputs'))) or re.search('.*', '-')).group(0)} calls equal after fs metadata).")
        if "race.final" in C:
            f = C["race.final"]
            fin = re.search(r"keel (\d+/\d+)", f["claim"])
            extra = []
            if "race.final_cpu" in C:
                extra.append(f"CPU {bk('race.final_cpu')} ({by('race.final_cpu')})")
            if "race.final_cost" in C:
                extra.append(f"cost {bk('race.final_cost')} ({by('race.final_cost')})")
            s.append(f"(8) Final, 100 agents, keel on 20 large (160 vCPU against 400), memo emptied first: {bk('race.final')} ({by('race.final')} time; {f['verdict']}: {f.get('equal_outputs')})" + (", " + ", ".join(extra) if extra else "") + (f"; keel finished {fin.group(1)} sessions." if fin else "."))
        else:
            s.append("(8) Final, 100 agents, final fleet: [race.final: pending, due by 15:00 UTC].")
        return "<br>".join(s)
    row("End to end, in time order", races, "race.n10_xlarge", "race.n10_clean", "race.n100_6large", show=("race.n10_xlarge", "race.n10_clean", "race.n100_6large", "live.r1.tool_wait", "memo.micro_w3_14", "live.s1.wall", "memo.micro_w3_20", "race.final"))

    blocks = {}

    # the edit-then-verify loop: one check after an edit, plain sandbox vs keel
    L = ["| check after an edit | plain Boat sandbox (default, 4 vCPU), cold | same command cold, in keel's own measurement | keel | claim ids |", "|---|---|---|---|---|"]
    try:
        wc = C["wl.cold"]["claim"]
        g = lambda cmd: re.search(re.escape(cmd) + r" ([\d.]+)/", wc).group(1)
        L.append(f"| full test suite ({code('pnpm test:app')}) | {g('pnpm test:app --watch=false')} s | {fmt(C['warm.vitest_cov']['baseline'] / 1000)} s (16 vCPU) | {fmt(C['warm.vitest_cov']['ours'] / 1000)} s median (16 vCPU): only the test files whose coverage touches the edit ({eqs('warm.vitest_cov')} same per-test verdicts) | {ids('wl.cold', 'warm.vitest_cov')} |")
        L.append(f"| typecheck ({code('pnpm test:typecheck')}) | {g('pnpm test:typecheck')} s | {fmt(C['warm.tsc_body']['baseline'] / 1000)} s (16 vCPU) | {fmt(C['warm.tsc_body']['ours'] / 1000)} s median: tsc already loaded ({eqs('warm.tsc_body')} byte-identical) | {ids('wl.cold', 'warm.tsc_body')} |")
        L.append(f"| lint ({code('pnpm test:code')}), first call after an edit | {g('pnpm test:code')} s | {fmt(C['rw.lint_first_call']['baseline'] / 1000)} s | {fmt(C['rw.lint_first_call']['ours'] / 1000)} s median: answers what is proven unchanged, warm ESLint on edited files ({eqs('rw.lint_first_call')} equal to ESLint) | {ids('wl.cold', 'rw.lint_first_call')} |")
        tp = float(g('pnpm test:app --watch=false')) + float(g('pnpm test:typecheck')) + float(g('pnpm test:code'))
        tk = (C['warm.vitest_cov']['ours'] + C['warm.tsc_body']['ours'] + C['rw.lint_first_call']['ours']) / 1000
        L += ["", f"One full verify after an edit (tests + typecheck + lint, the rows above added up): {fmt(round(tp, 1))} s on a plain sandbox, {fmt(round(tk, 1))} s on keel."]
        pt = (aliases or {}).get("live.pair.time")
        pw = (aliases or {}).get("live.pair.tool_wait")
        if pt in C and pw in C:
            L += ["", f"With real agents: the demo pair (two Claude Code terminals, Haiku, a queue of 3 small tickets, all three checks after every edit) took {bk(pt)} to done and {bk(pw)} waiting on tools ({code(pt)}, {code(pw)}; one pair, details and caveats in the Demo section)."]
    except Exception as e:
        L.append(f"| [pending: {e}] | | | | |")
    blocks["loop"] = L

    # how is that possible: one number per layer, top to bottom of the stack
    DEPTH = [
        ("Router", "finds the one heavy tool call inside the agent's shell line (timeout, pipes, > /tmp/x) and runs the rest for real", "memo.pipe", "5 real agent command shapes"),
        ("Tests chosen by coverage", "warm Vitest runs only the test files whose v8 coverage touches the edit (p50 2 of 161 files)", "warm.vitest_cov", None),
        ("Type checker kept loaded", "tsc keeps the program in memory; body edit", "warm.tsc_body", None),
        ("Native type checker", "tsgo (TypeScript 7 preview) where its output equals tsc's, cold", "native.tsgo", None),
        ("Lint proven unchanged", "keel-lint (Rust) certifies unchanged files and the import graph; warm ESLint on the rest", "rw.lint_first_call", None),
        ("Read sets, eBPF", "keel-trace records what a command reads; full ESLint run traced, strace -> keel-trace", "trace.vs_strace", None),
        ("Firecracker inside a Boat sandbox", "a fresh machine cloned with its memory, vs boat fork", "sub.clone", None),
        ("Many clones", "300 clones, 32 at a time, per isolated copy, vs boat fork", "sub.clone_vs_fork", None),
        ("Remote fork", "a warm template answers on a machine that holds nothing: userfaultfd pages over IPv6, vs boat fork + restart + clone", "mesh.first_contact", None),
        ("Resume from a checkpoint", "unmodified vitest, full suite, resumed mid-run after an edit to a file it reads late (best case; the median edit gains nothing: res.w2_full_median)", "res.w2_full_source_edit", None),
    ]
    L = ["| layer, top to bottom | what it does | baseline -> keel | claim id |", "|---|---|---|---|"]
    for layer, what, i, note in DEPTH:
        if i in C:
            L.append(f"| {layer} | {what} | {bk(i)}{(' (' + note + ')') if note else ''} | {code(C[i]['id'])} |")
        else:
            L.append(f"| {layer} | {what} | pending | {code(i)} |")
    L += ["", "Live, below the process: " + code("DEMO_FORK=0 bash substrate/demo.sh") + " (clones in a sandbox), " + code("bash mesh/demo.sh") + " (remote fork)."]
    blocks["depth"] = L
    R = [f"Built {built} by {code('python3 claims/build.py')} from the result files. Time ratios: baseline / keel.", "",
         "| layer | result (baseline -> keel) | claim ids |", "|---|---|---|"]
    R += [f"| {l} | {t} | {i} |" for l, t, i in TOP]
    blocks["top"] = R
    lead = []
    for mi, mw in (("memo.micro_w3_20", "the final fleet, 20 large machines"), ("memo.micro_w3_14", "wave-3 keel on 14 large machines")):
        if mi in C:
            c_ = C[mi]
            lead.append(f"- Same 10 recorded agent sessions, {mw}: {bk(mi)} ({fmt(c_['ratio'])}x less; {C[mi]['verdict']}: {(re.search(r'\d+/\d+', str(c_.get('equal_outputs'))) or re.search('.*', '-')).group(0)} calls equal after fs metadata) ({code(mi)}).")
            break
    for i, w in (("race.n100_6large_cpu", "CPU"), ("race.n100_6large_cost", "cost")):
        if i in C:
            lead.append(f"- 100 agents, {w}: {bk(i)} ({code(i)}).")
    if "race.final" in C:
        f_ = C["race.final"]
        lead.insert(0, f"- Final run, 100 agents, keel on 20 large machines (160 vCPU against 400), memo emptied first: {bk('race.final')} ({by('race.final')} time; {f_['verdict']}: {f_.get('equal_outputs')})" + (f"; CPU {bk('race.final_cpu')} ({by('race.final_cpu')})" if 'race.final_cpu' in C else "") + (f"; cost of the whole fleet incl. idle {bk('race.final_cost')} ({by('race.final_cost')})" if 'race.final_cost' in C else "") + (f"; cost per use {bk('race.final_cost_per_use')} ({by('race.final_cost_per_use')})" if 'race.final_cost_per_use' in C else "") + (f"; per agent session {bk('race.final_per_agent')}" if 'race.final_per_agent' in C else "") + (f"; run span {bk('race.final_span')} ({by('race.final_span')})" if 'race.final_span' in C else "") + f" ({ids('race.final', 'race.final_cpu', 'race.final_cost', 'race.final_cost_per_use', 'race.final_per_agent', 'race.final_span')}).")
    if "gen.v3_sessions" in C:
        lead.append(f"- Second stack, pydantic (Python), coverage-selected test files: {bk('gen.v3_sessions')} ({code('gen.v3_sessions')}); cost {bk('gen.v3_cost')} ({code('gen.v3_cost')}).")
    blocks["scale"] = lead + ["", "Every race, in time order, losses included (tool-wait = seconds agents waited on tool calls, summed; cost = Boat list price):", ""] + [("- " + x) for x in TOP[-1][1].split("<br>")] + ["", "Claim ids: " + TOP[-1][2] + "."]

    LOSE5 = [
        ("warm.vitest_cov_p95", "Edits to code that many tests import: coverage selects many test files, and on the slowest 5% of edits that is slower than one cold run"),
        ("cfgtc.first_call", "Config edits: the first call under a new config is the real command (tsgo may answer first when its rule allows); only later calls are served warm with the new settings"),
        ("race.n100_6large", "Cold whole suites on a small shared fleet queue: 100 agents on 48 vCPU against 400"),
        ("race.final_cost", "Paying for a whole fleet, idle time included: 20 large machines for 100 agents cost more than 100 default sandboxes at list price (priced per use, keel costs less: " + BT + "race.final_cost_per_use" + BT + ")"),
        ("sub.clone_vs_process", "A microVM clone per call pays copy-on-write page faults under nested paging, against a plain process"),
        ("wl.memo_ceiling", "A memo of whole commands alone: agents rarely repeat a heavy call on the same files"),
    ]
    R = []
    for i, text in LOSE5:
        if i is None:
            R.append(f"- {text}.")
        elif i in C and C[i].get("baseline") is None:
            R.append(f"- {text}: {fmt(C[i]['ours'])} {C[i].get('unit', '')} ({code(C[i]['id'])}).")
        elif i in C:
            R.append(f"- {text}: {bk(i)} ({code(C[i]['id'])}).")
        else:
            R.append(f"- {text} ({code(i)}: pending).")
    blocks["lose5"] = R

    import json as _json, os as _os, glob as _glob
    card = "live/demo/card.json"
    if not _os.path.exists(card):
        cands = sorted((p for p in _glob.glob("live/demo/card*.json") if "abort" not in p), key=_os.path.getmtime)
        card = cands[-1] if cands else card
    if _os.path.exists(card):
        try:
            d = _json.load(open(card))
            if "time_plain" in d and "time_keel" in d:
                ms, pk = d.get("machines", {}), d.get("per_1000", {})
                g2 = lambda k, s: (d.get(k) or {}).get(s, "-")
                rows = [
                    ("time to done (s)", d.get("time_plain"), d.get("time_keel")),
                    ("ticket solved (cold recheck)", {True: "yes", False: "no"}.get(d.get("solved_plain"), d.get("solved_plain")), {True: "yes", False: "no"}.get(d.get("solved_keel"), d.get("solved_keel"))),
                    ("checks run", g2("checks", "plain"), g2("checks", "keel")),
                    ("Bash calls", g2("calls", "plain"), g2("calls", "keel")),
                    ("seconds waited on tools", g2("tool_wait", "plain"), g2("tool_wait", "keel")),
                    ("machine-seconds", g2("machine_seconds", "plain"), f"{g2('machine_seconds', 'keel_whole')} whole run, {g2('machine_seconds', 'keel_in_use')} in use"),
                    ("cost of the pair ($, Boat list price)", d.get("cost_plain"), f"{d.get('cost_keel_whole')} whole run, {d.get('cost_keel_per_use')} in use"),
                    ("scaled to 1,000 tasks ($)", pk.get("plain"), f"{pk.get('keel_whole')} whole run, {pk.get('keel_per_use')} in use"),
                ]
                t = d.get("time_plain"), d.get("time_keel")
                L = [f"Recorded demo pair {code(d.get('run', card))} ({code(card)}): ticket {d.get('ticket')}, model {d.get('model')}, plain on one {ms.get('plain', '?')} sandbox, keel on one {ms.get('keel', '?')} machine; how keel answered its calls: {', '.join(f'{k} {v}' for k, v in (d.get('keel_by_how') or {}).items())}.", "",
                     "| | plain Boat sandbox | keel |", "|---|---|---|"] + [f"| {a} | {fmt(b) if isinstance(b, float) else b} | {fmt(c) if isinstance(c, float) else c} |" for a, b, c in rows]
                if all(isinstance(x, (int, float)) for x in t) and t[1]:
                    L += ["", f"keel finished {fmt(round(t[0] / t[1], 2))}x sooner on this pair (one pair: a demonstration, not a statistic)."]
                pairs = sorted({k.split(".")[1] for k in C if re.match(r"live\.pair\d+\.time$", k)}, key=lambda x: int(x[4:]))
                if pairs:
                    L.append("All recorded demo pairs, same ticket: " + "; ".join(f"{p_} {bk('live.' + p_ + '.time')} ({fmt(C['live.' + p_ + '.time']['ratio'])}x)" for p_ in pairs) + " (" + ", ".join(code('live.' + p_ + '.time') for p_ in pairs) + ").")
                for n_ in d.get("notes") or []:
                    L.append(f"- Note from live: {n_}")
                blocks["demo"] = L
            else:
                flat = []
                def walk(p, v):
                    if isinstance(v, dict):
                        for k, x in v.items():
                            walk(f"{p}.{k}" if p else k, x)
                    else:
                        flat.append((p, v))
                walk("", d)
                blocks["demo"] = [f"Numbers of the recorded demo pair ({code(card)}):", "", "| field | value |", "|---|---|"] + [f"| {k} | {v} |" for k, v in flat]
        except Exception as e:
            blocks["demo"] = [f"[{card} unreadable: {e}]"]
    else:
        blocks["demo"] = [f"[demo pair numbers: pending, {code(card)} not written yet]"]

    R = ["| what | baseline -> keel | keel took | why | claim id |", "|---|---|---|---|---|"]
    for i, why in LOSE8:
        if i in C:
            R.append(f"| {LABEL8.get(i) or SHORT.get(C[i]['id']) or C[i]['claim']} | {bk(i)} | {by(i)} time | {why} | {code(C[i]['id'])} |")
        else:
            R.append(f"| {i} | pending | | {why} | {code(i)} |")
    blocks["lose8"] = R

    ask = []

    def item(fn, *cids):
        try:
            need(*cids)
            ask.append(fn())
        except Exception as e:
            ask.append(f"[pending: {e}]")
    item(lambda: f"1. **A fork that carries memory.** boat fork copies the disk: a fresh machine that runs true takes {num('sub.clone', 'baseline')} ms by boat fork and {num('sub.clone', 'ours')} ms as a memory clone inside a sandbox ({code('sub.clone')}). Inside a sandbox every clone pays nested paging: its first write to a 4 KiB page costs {num('sub.native_touch_overhead', 'baseline')}x the host's own write on Boat and {num('sub.native_touch_overhead', 'ours')}x on bare metal, {num('sub.native_touch_overhead', 'ratio')}x more ({code('sub.native_touch_overhead')}, {code('sub.native_first_touch')}). The platform could do this natively.", "sub.clone", "sub.native_touch_overhead", "sub.native_first_touch")
    item(lambda: f"2. **Fork from the live disk.** boat fork starts from the sandbox's latest snapshot (boat docs, llms-full.txt line 10375), so a template written after that snapshot is not on the fork. Moving a warm template by boat fork + celld restart + first clone took {num('mesh.first_contact', 'baseline')} ms; pulling its pages over IPv6 took {num('mesh.first_contact', 'ours')} ms ({code('mesh.first_contact')}).", "mesh.first_contact")
    item(lambda: f"3. **Snapshots that restore on every CPU model.** {C['mesh.cpu_model']['claim'].split(': ', 1)[1]} ({code('mesh.cpu_model')}; celld now boots every template with these args: substrate/results/cross-host-restore-20261203T1236.json).", "mesh.cpu_model")
    ipv6 = (re.search(r"([\d.]+) ms p50", C.get("memo.transport", {}).get("claim", "")) or re.search("(-)", "-")).group(1)
    item(lambda: f"4. **A cheaper exec transport.** boat exec of {code('true')} from our box: {num('memo.transport', 'baseline')} ms p50; keel's own client between two sandboxes over direct IPv6: {ipv6} ms p50 ({code('memo.transport')}).", "memo.transport")
    ask.append(f"5. **Sandboxes of one user reachable from each other by default.** Every keel service needed {code('sudo ufw allow <port>/tcp')} on its sandbox before another sandbox could call it (memo/deploy.sh, mesh/publish.sh, burst/setup-worker.sh). A setup step, not a measurement: no claim id.")
    blocks["ask"] = ask

    order = {p: n for n, (p, _) in enumerate(GROUPS)}
    groups = {}
    for c in out:
        groups.setdefault(c["id"].split(".")[0], []).append(c)
    R = [f"Built {built} by {code('python3 claims/build.py')}. Claim text, result files and repro commands: [claims/table.md](claims/table.md). keel better by = baseline / keel for time (above 1 = keel faster), keel / baseline for throughput.", ""]
    title = dict(GROUPS)
    for p in sorted(groups, key=lambda p: order.get(p, 99)):
        R += [f"**{title.get(p, p)}**", "", "| id | what | baseline | keel | unit | keel better by | outputs equal | verdict |", "|---|---|---|---|---|---|---|---|"]
        for c in groups[p]:
            if c["status"] == "not attempted":
                R.append(f"| {code(c['id'])} | {c['claim']} | - | - | - | - | - | **not attempted** |")
                continue
            if c["status"] != "measured":
                R.append(f"| {code(c['id'])} | {SHORT.get(c['id']) or c.get('claim', '')} | - | - | - | - | - | **pending** |")
                continue
            what = (SHORT.get(c["id"]) or c["claim"]).replace("|", "/")
            R.append("| " + " | ".join([code(c["id"]), what, fmt(c.get("baseline")), fmt(c.get("ours")), str(c.get("unit", "-")).replace("|", "/"),
                                        f"{c['ratio']:.2f}x" if c.get("ratio") else "-", str(c.get("equal_outputs", "-")).replace("|", "/"),
                                        "**" + c["verdict"] + "**"]) + " |")
        R.append("")
    blocks["claims"] = R

    R = []
    for c in out:
        if c["status"] == "measured" and not c["verdict"].startswith(("win", "info")):
            R.append(f"- {code(c['id'])} ({c['verdict']}): {c['claim']}: {fmt(c.get('baseline'))} -> {fmt(c.get('ours'))} {c.get('unit', '')}.")
        elif c["status"] == "not attempted":
            R.append(f"- {code(c['id'])} (not attempted): {c['claim']}")
    blocks["losses"] = R

    t = open(readme).read()
    for name, lines in blocks.items():
        a, b = f"<!-- {name}:begin -->", f"<!-- {name}:end -->"
        if a in t and b in t:
            t = t[:t.index(a) + len(a)] + "\n" + "\n".join(lines) + "\n" + t[t.index(b):]
    open(readme, "w").write(t)
    missing = [c["id"] for c in out if c.get("status") == "measured" and c["id"] not in SHORT]
    return missing
