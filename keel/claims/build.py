#!/usr/bin/env python3
"""Build claims/claims.json and claims/table.md from the owners' result files.

    python3 claims/build.py            # from the repo root or anywhere

Every number here is read from a result file at build time; nothing is typed in by hand.
A claim whose file is missing or unreadable is emitted with status "pending" and no numbers.
ratio = baseline / ours for times (above 1 = keel faster), so a loss has ratio below 1.
"""
import datetime, glob, json, os, re, statistics, sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
os.chdir(ROOT)
BT = chr(96)


def mtime(p):
    return datetime.datetime.fromtimestamp(os.path.getmtime(p), datetime.timezone.utc).strftime("%Y-%m-%dT%H:%MZ")


def jl(p):
    return [json.loads(l) for l in open(p) if l.strip().startswith("{")]


def med(xs):
    return statistics.median(xs) if xs else None


def latest(pattern):
    fs = sorted(glob.glob(pattern))
    return fs[-1] if fs else None


def md_rows(path, first_cell_re=None):
    """Rows of every markdown table in a file, as lists of stripped cells."""
    rows = []
    for line in open(path):
        if line.startswith("|") and not re.match(r"^\|[-| ]+\|$", line.strip()):
            cells = [c.strip().strip("*") for c in line.strip().strip("|").split("|")]
            if first_cell_re is None or re.search(first_cell_re, cells[0]):
                rows.append(cells)
    return rows


CLAIMS = []


def claim(cid, layer, repro, cost_note=""):
    def deco(fn):
        CLAIMS.append((cid, layer, repro, cost_note, fn))
        return fn
    return deco


# ---------------------------------------------------------------- race (end to end)
RACE_RUN = "race/results/20261203T103304Z"


def race_table():
    p = RACE_RUN + "/table.md"
    return p, open(p).read()


@claim("race.queue", "end-to-end", "python3 race/report.py race/results/20261203T103304Z --keel-machines xlarge:1")
def _():
    p, t = race_table()
    rows = [r for r in md_rows(p, r"^s\d+#\d+$") if len(r) >= 8 and r[1] == "test" and r[5] != "-"]
    run = sum(float(r[5]) for r in rows); q = sum(float(r[6]) for r in rows)
    return dict(claim=f"Same race, the {len(rows)} slowest keel test calls: seconds running (baseline column) vs seconds waiting in keeld's queue (keel column)",
                baseline=round(run, 1), ours=round(q, 1), unit="s run | s queue", equal_outputs="-",
                result_file=p, measured_at="2026-12-03T10:33Z", ratio_kind="info")


def race_runs(agents):
    """table.md of full race runs newer than the first one, with <agents> baseline sandboxes ('10 x default' in the machines row)."""
    out = []
    for d in sorted(glob.glob("race/results/2026*/table.md")):
        if os.path.basename(os.path.dirname(d)) <= os.path.basename(RACE_RUN):
            continue
        t = open(d).read()
        mm = re.search(r"Traces: (\S+), sessions per side: (\d+)", t)
        if mm and mm.group(1).rstrip("/").endswith("workload/traces") and int(mm.group(2)) == agents:
            out.append(d)
    return out


def race_claim(p, agents):
    t = open(p).read()
    m = re.search(r"\*\*total tool-wait s\*\* \| \*\*([\d.]+)\*\* \| \*\*([\d.]+)\*\*", t)
    n = re.search(r"Calls finished on both sides \((\d+)\)", t)
    ident = re.search(r"normalised output identical: \*\*(\d+) / (\d+)\*\*", t)
    kp = os.path.join(os.path.dirname(p), "keel-machines.txt")
    mach = open(kp).read().strip() if os.path.exists(kp) else "?"
    fin = re.search(r"Sessions finished: baseline (\d+)/(\d+), keel (\d+)/(\d+)", t)
    fintxt = f"; sessions finished: baseline {fin.group(1)}/{fin.group(2)}, keel {fin.group(3)}/{fin.group(4)}" if fin else ""
    return dict(claim=f"Race run {os.path.basename(os.path.dirname(p))}: {agents} recorded agent sessions replayed, {n.group(1)} like-for-like calls (finished on both sides), keel on {mach} vs one default sandbox per agent{fintxt}",
                baseline=float(m.group(1)), ours=float(m.group(2)), unit="s tool-wait (sum)",
                equal_outputs=(f"{ident.group(1)}/{ident.group(2)} normalised-identical" if ident else "-"), result_file=p, measured_at=mtime(p))


N100_RUN = "race/results/20261203T121503Z/table.md"


def race_cpu_cost(p, what):
    t = open(p).read()
    run = os.path.basename(os.path.dirname(p))
    if what == "cpu":
        m = re.search(r"\| CPU-s of the tool processes \(rusage\) \| ([\d.]+) \| ([\d.]+) \|", t)
        return dict(claim=f"CPU-s of the tool processes (rusage), run {run}: work keel removed (memo, warm, selection) minus work it added",
                    baseline=float(m.group(1)), ours=float(m.group(2)), unit="CPU-s", equal_outputs="see the run's tool-wait row", result_file=p, measured_at=mtime(p), ratio_kind="work")
    m = re.search(r"\$ with real think time \| \$([\d.]+) \| \$([\d.]+)", t)
    mach = re.search(r"\| machines \| ([^|]+) \| ([^|]+) \|", t)
    return dict(claim=f"Boat list-price cost of the agent sessions with their recorded think time, run {run}: {mach.group(1).strip()} vs keel on {mach.group(2).strip()}",
                baseline=float(m.group(1)), ours=float(m.group(2)), unit="$ per run", equal_outputs="see the run's tool-wait row", result_file=p, measured_at=mtime(p))


def race_final():
    runs = [r for r in race_runs(100) if r != N100_RUN]
    # pin to the run race marked as the cold-memo final (FINAL file = n100_final_cold); a later warm-memo rerun is its own claim
    cold = [r for r in runs if os.path.exists(os.path.join(os.path.dirname(r), "FINAL")) and open(os.path.join(os.path.dirname(r), "FINAL")).read().strip() == "n100_final_cold"]
    runs = cold or runs
    if not runs:
        raise FileNotFoundError("final N=100 keel rerun not written yet (race/results/<run>-keelrerun/table.md, due ~14:15)")
    return runs[-1]


@claim("race.final", "end-to-end", "python3 race/report.py <final run dir> --keel-machines <machines>   # keel side rerun against the recorded N=100 baseline")
def _():
    return race_claim(race_final(), 100)


@claim("race.final_cpu", "end-to-end", "python3 race/report.py <final run dir> --keel-machines <machines>")
def _():
    return race_cpu_cost(race_final(), "cpu")


@claim("race.final_cost", "end-to-end", "python3 race/report.py <final run dir> --keel-machines <machines>")
def _():
    return race_cpu_cost(race_final(), "cost")


@claim("race.final_cost_per_use", "end-to-end", "python3 race/report.py <final run dir> --keel-machines <machines>")
def _():
    p = race_final()
    t = open(p).read()
    m = re.search(r"\| \$ per use \(([^|]*)\) \| \$([\d.]+) \(([\d.]+) s\) \| \$([\d.]+) \(([\d.]+) s\) \|", t)
    return dict(claim=f"FINAL N=100, Boat list-price $ per use, calls only ({m.group(1).strip()}), run {os.path.basename(os.path.dirname(p))}: {m.group(3)} default-s vs {m.group(5)} large-s",
                baseline=float(m.group(2)), ours=float(m.group(4)), unit="$ per run, per use", equal_outputs="see race.final", result_file=p, measured_at=mtime(p))


@claim("race.final_per_agent", "end-to-end", "python3 race/report.py <final run dir> --keel-machines <machines>")
def _():
    p = race_final()
    t = open(p).read()
    m = re.search(r"tool-wait per agent session, the (\d+) sessions finished on both sides: baseline mean ([\d.]+) s \(median ([\d.]+)\) vs keel mean ([\d.]+) s \(median ([\d.]+)\)", t)
    return dict(claim=f"FINAL N=100, tool-wait per agent session, mean over the {m.group(1)} sessions finished on both sides (medians {m.group(3)} vs {m.group(5)} s), run {os.path.basename(os.path.dirname(p))}",
                baseline=float(m.group(2)), ours=float(m.group(4)), unit="s tool-wait per session, mean", equal_outputs="see race.final", result_file=p, measured_at=mtime(p))


def micro_sections():
    p = "race/results/micro-log.md"
    secs = re.split(r"\n## (\d\d:\d\d UTC micro-\S+)", open(p).read())
    out, seen = [], set()
    for head, body in [(secs[i], secs[i + 1]) for i in range(1, len(secs) - 1, 2)][::-1]:
        run = head.split()[-1]
        if run in seen:      # micro_summary.py appends again when a run is re-summarised: keep the newest section per run
            continue
        seen.add(run); out.append((head, body))
    return p, out


def micro_tool(tool):
    """rows for one tool summed by 'how' over every micro run made with the handlers registered (single runs swing both ways)."""
    p, secs = micro_sections()
    agg, heads = {}, []
    for head, body in secs:
        if not body.lstrip().startswith("handlers:"):
            continue
        per = re.findall(r"^\| " + tool + r" \| (\S+) \| (\d+) \| ([\d.]+) \| ([\d.]+) \|", body, re.M)
        if per:
            heads.append(head.split()[0])
        for h, c, x, y in per:
            a = agg.setdefault(h, [0, 0.0, 0.0]); a[0] += int(c); a[1] += float(x); a[2] += float(y)
    if not agg:
        raise ValueError("no rows for " + tool)
    per = [(h, str(a[0]), f"{a[1]:.1f}", f"{a[2]:.1f}") for h, a in sorted(agg.items())]
    return p, f"{len(heads)} micro runs with handlers: {', '.join(heads)} UTC", per


@claim("race.micro", "end-to-end",
       "KEEL_MACHINES=large:3 bash race/micro.sh s016,s502,s012   # keel side only vs recorded baseline calls, ~6 min, no new sandboxes")
def _():
    p, secs = micro_sections()
    for head, body in secs:
        m = re.search(r"\*\*total tool-wait s\*\* \| \*\*([\d.]+)\*\* \| \*\*([\d.]+)\*\*", body)
        if not m:
            continue
        n = re.search(r"Calls finished on both sides \((\d+)\)", body)
        ident = re.search(r"Identical after also dropping fs metadata[^*]*\*\*(\d+) / (\d+)\*\*", body)
        per = re.findall(r"^\| (typecheck|test|lint|other|install) \| (\S+) \| (\d+) \| ([\d.]+) \| ([\d.]+) \|", body, re.M)
        pertxt = "; ".join(f"{a} {h} x{c}: {b_} -> {k_} s" for a, h, c, b_, k_ in per)
        return dict(claim=f"Latest micro race ({head}; 3 recorded sessions, {n.group(1)} like-for-like calls, keel on 3 large): {pertxt}",
                    baseline=float(m.group(1)), ours=float(m.group(2)), unit="s tool-wait (sum)",
                    equal_outputs=(f"{ident.group(1)}/{ident.group(2)} identical after fs-metadata" if ident else "-"),
                    result_file=p, measured_at=re.search(r"(\d\d:\d\d)", head).group(1) + " UTC")
    raise ValueError("no micro section with totals")


@claim("race.micro_all", "end-to-end",
       "KEEL_MACHINES=large:3 bash race/micro.sh s016,s502,s012   # each run appends a section to race/results/micro-log.md")
def _():
    p, secs = micro_sections()
    tot, tools, runs, won = [0.0, 0.0], {}, [], 0
    for head, body in secs:
        if not body.lstrip().startswith("handlers:"):
            continue
        m = re.search(r"\*\*total tool-wait s\*\* \| \*\*([\d.]+)\*\* \| \*\*([\d.]+)\*\*", body)
        if not m:
            continue
        b_, k_ = float(m.group(1)), float(m.group(2))
        tot[0] += b_; tot[1] += k_; runs.append(head.split()[0]); won += k_ < b_
        for a, h, c, x, y in re.findall(r"^\| (typecheck|test|lint|other|install) \| (\S+) \| (\d+) \| ([\d.]+) \| ([\d.]+) \|", body, re.M):
            t = tools.setdefault(a, [0, 0.0, 0.0]); t[0] += int(c); t[1] += float(x); t[2] += float(y)
    if not runs:
        raise ValueError("no micro runs with handlers")
    pertxt = "; ".join(f"{a} x{t[0]}: {t[1]:.0f} -> {t[2]:.0f} s" for a, t in sorted(tools.items()))
    return dict(claim=f"All {len(runs)} micro races since the warm handlers were registered ({', '.join(runs)} UTC; 3 recorded sessions each, keel on 3 large), summed; keel faster in {won} of {len(runs)} runs. {pertxt}",
                baseline=round(tot[0], 1), ours=round(tot[1], 1), unit="s tool-wait (sum over runs)", equal_outputs="per run: see race/results/micro-log.md",
                result_file=p, measured_at=runs[0] + " UTC")


@claim("race.micro_typecheck", "end-to-end", "KEEL_MACHINES=large:3 bash race/micro.sh s016,s502,s012")
def _():
    p, head, per = micro_tool("typecheck")
    return dict(claim=f"Typecheck calls, summed over the micro races ({head}): " + ", ".join(f"{x[0]} x{x[1]}: {x[2]} -> {x[3]} s" for x in per),
                baseline=round(sum(float(x[2]) for x in per), 1), ours=round(sum(float(x[3]) for x in per), 1), unit="s tool-wait (sum)",
                equal_outputs="see race.micro", result_file=p, measured_at=re.search(r"(\d\d:\d\d)", head).group(1) + " UTC")


@claim("race.micro_test", "end-to-end", "KEEL_MACHINES=large:3 bash race/micro.sh s016,s502,s012")
def _():
    p, head, per = micro_tool("test")
    return dict(claim=f"Test calls, summed over the micro races ({head}): " + ", ".join(f"{x[0]} x{x[1]}: {x[2]} -> {x[3]} s" for x in per),
                baseline=round(sum(float(x[2]) for x in per), 1), ours=round(sum(float(x[3]) for x in per), 1), unit="s tool-wait (sum)",
                equal_outputs="see race.micro", result_file=p, measured_at=re.search(r"(\d\d:\d\d)", head).group(1) + " UTC")


@claim("race.micro_small", "end-to-end", "KEEL_MACHINES=large:3 bash race/micro.sh s016,s502,s012")
def _():
    p, head, per = micro_tool("other")
    return dict(claim=f"Small calls (ls, sed, grep, git), summed over the micro races ({head}): " + ", ".join(f"{x[0]} x{x[1]}: {x[2]} -> {x[3]} s" for x in per) + ". keel adds transport, queueing and checks to calls that take 10 ms alone",
                baseline=round(sum(float(x[2]) for x in per), 1), ours=round(sum(float(x[3]) for x in per), 1), unit="s tool-wait (sum)",
                equal_outputs="see race.micro", result_file=p, measured_at=re.search(r"(\d\d:\d\d)", head).group(1) + " UTC")


# ---------------------------------------------------------------- workload facts
@claim("wl.memo_ceiling", "workload", "python3 workload/summary.py   # rewrites workload/summary.md from workload/traces")
def _():
    p = "workload/summary.md"
    t = open(p).read()
    m = re.search(r"Exact repeats[^:]*: \*\*(\d+)\*\* calls, (\d+) s \((\d+)% of heavy time\)", t)
    h = re.search(r"heavy calls \([^)]*\): (\d+), (\d+) s", t)
    inv = re.search(r"Same tool invocation[^:]*: \*\*(\d+)\*\* calls, (\d+) s \((\d+)%\)", t)
    return dict(claim=f"Recorded agents rarely repeat a heavy call on the same state: exact repeats {m.group(1)} call / {m.group(2)} s ({m.group(3)}%); same invocation, pipes stripped: {inv.group(1)} calls / {inv.group(2)} s ({inv.group(3)}%). Upper bound of a pure memo: heavy time before vs after",
                baseline=float(h.group(2)), ours=float(h.group(2)) - float(inv.group(2)), unit="s heavy tool time", verdict="loss (memo alone)",
                equal_outputs="-", result_file=p, measured_at=mtime(p))


@claim("wl.tool_share", "workload", "python3 workload/summary.py")
def _():
    p = "workload/summary.md"
    rows = [r for r in md_rows(p, r"^(test|typecheck|lint|other|format|install)$") if len(r) == 6]
    t = open(p).read()
    sp = re.search(r"tool execs \*\*(\d+)%\*\*", t)
    ns = re.search(r"sessions recorded: \*\*(\d+)\*\*", t)
    test = [r for r in rows if r[0] == "test"][0]
    return dict(claim=f"Where recorded agent sessions spend wall time: tool execs {sp.group(1)}% of session wall; by tool: " + ", ".join(f"{r[0]} {r[4]}" for r in rows),
                sessions=int(ns.group(1)), toolpct=int(sp.group(1)), testpct=int(test[4].rstrip("%")),
                baseline=None, ours=None, unit="-", equal_outputs="-", result_file=p, measured_at=mtime(p), ratio_kind="info")


@claim("wl.cold", "workload",
       "boat scp workload/cold.sh <id>:/home/user/ && boat exec <id> --timeout 3000 -- bash -lc 'bash ~/cold.sh 2'")
def _():
    p = "workload/cold.md"
    rows = md_rows(p, r"^pnpm ")
    return dict(claim="Cold baseline, one default sandbox (4 vCPU), page cache dropped, run 1/run 2: " + "; ".join(f"{r[0].split(' (')[0]} {r[1]}/{r[2]} s" for r in rows[:4]),
                baseline=None, ours=None, unit="s", equal_outputs="run 1 == run 2 after normalize.py",
                result_file=p, measured_at=mtime(p), ratio_kind="info")


# ---------------------------------------------------------------- substrate
SUBREP = "substrate/results/report-latest.md"


def sub_row(cmd, how):
    for r in md_rows(SUBREP):
        if len(r) > 3 and r[0] == cmd and r[1].startswith(how):
            return r
    raise KeyError((cmd, how))


@claim("sub.clone", "microVM clones", "bash substrate/bench.sh <sub-dev sandbox id>   # tables -> substrate/results/report-latest.md")
def _():
    r = sub_row("true", "clone, nothing pooled")
    forks = [float(x[0]) for x in md_rows(SUBREP) if x and re.match(r"^\d+$", x[0]) and len(x) == 7]
    return dict(claim=f"A fresh isolated machine that runs 'true': Firecracker memory clone inside a Boat sandbox vs boat fork --wait ({len(forks)} forks, median)",
                baseline=med(forks), ours=float(r[2]), unit="ms", equal_outputs="same exit; clock and kernel RNG reset per job",
                result_file=SUBREP, measured_at=mtime(SUBREP))


@claim("sub.clone_vs_process", "microVM clones", "bash substrate/bench.sh <sub-dev sandbox id>")
def _():
    out = [(c, float(sub_row(c, "BASELINE plain fork+exec")[2]), float(sub_row(c, "clone, nothing pooled")[2]))
           for c in ("true", "node -e 1", "tsc --version")]
    return dict(claim="Price of isolation per call vs a plain process on the same sandbox (" + "; ".join(f"{c}: {b} -> {k} ms" for c, b, k in out) + "): every first write to a guest page is a copy-on-write fault under nested paging",
                baseline=out[1][1], ours=out[1][2], unit="ms (node -e 1)", equal_outputs="same output",
                result_file=SUBREP, measured_at=mtime(SUBREP))


@claim("sub.density", "microVM clones", "bash substrate/bench.sh <sub-dev sandbox id>")
def _():
    t = open(SUBREP).read()
    m = re.search(r"RAM per parked clone: ([\d.]+) MB", t)
    rows = [r for r in md_rows(SUBREP) if len(r) == 5 and re.match(r"^\d+$", r[0])]
    big = max(rows, key=lambda r: int(r[1]))
    return dict(claim=f"Idle isolated machines: {big[1]} parked clones on one 16-vCPU sandbox (filled in {big[2]} s), RAM each vs the 8 GB of one default sandbox per agent",
                baseline=8192.0, ours=float(m.group(1)), unit="MB per idle machine", equal_outputs="-", ratio_kind="info",
                result_file=SUBREP, measured_at=mtime(SUBREP))


@claim("sub.throughput", "microVM clones", "bash substrate/bench.sh <sub-dev sandbox id>")
def _():
    rows = [r for r in md_rows(SUBREP) if len(r) == 7 and r[0] in ("cold", "pool_prefault")]
    best = max(rows, key=lambda r: float(r[2]))
    cold = max((r for r in rows if r[0] == "cold"), key=lambda r: float(r[2]))
    return dict(claim=f"Clones per second on one 16-vCPU sandbox (cmd true): cold {cold[2]}/s at {cold[1]} callers; prefaulted pool {best[2]}/s at {best[1]} callers",
                baseline=None, ours=float(best[2]), unit="clones/s", equal_outputs="-", result_file=SUBREP, measured_at=mtime(SUBREP), ratio_kind="info")


@claim("sub.fanout", "remote fork", "bash substrate/fanout.sh <sub-dev sandbox id> 3   # 3 boat forks = 3 starts")
def _():
    p = latest("substrate/results/fanout-*.json")
    d = json.load(open(p))
    cpus = sorted(set(x["cpu_model"] for x in d["together"]))
    return dict(claim=f"Remote fork: the clone template snapshotted on one sandbox restores on boat forks on other hosts ({', '.join(cpus)}); clones/s of the parent alone (baseline) vs parent + {d['sandboxes'] - 1} forks together",
                baseline=d["parent_alone"]["clones_per_s"], ours=d["sum_clones_per_s"], unit="clones/s", equal_outputs="guest check output on every fork",
                result_file=p, measured_at=mtime(p), ratio_kind="throughput")


# ---------------------------------------------------------------- warm
@claim("warm.tsc_body", "warm tsc", "warm/verify.py on an xlarge (40 body edits, cold vs warm) -> warm/results/verify-tc-proc-xlarge.jsonl")
def _():
    p = "warm/results/verify-tc-proc-xlarge.jsonl"
    rows = jl(p)
    return dict(claim=f"pnpm test:typecheck after an edit: warm in-process tsc driver (program kept in memory) vs cold tsc, median of {len(rows)} edits (16 vCPU)",
                baseline=med([r["cold_ms"] for r in rows]), ours=med([r["warm_ms"] for r in rows]), unit="ms",
                equal_outputs=f"{sum(1 for r in rows if r.get('match'))}/{len(rows)} byte-identical", result_file=p, measured_at=mtime(p))


@claim("warm.tsc_api", "warm tsc", "warm/bench_proc.py on a default sandbox -> warm/results/bench_proc_4vcpu.json; baseline warm/baseline.sh")
def _():
    p = "warm/results/bench_proc_4vcpu.json"
    rows = json.load(open(p))["rows"]
    api = [r["e2e_ms"] for r in rows if r.get("api_change")]
    body = [r["e2e_ms"] for r in rows if not r.get("api_change")]
    base = [float(x) for x in re.findall(r"typecheck run \d+: (\d+) ms", open("warm/results/baseline-4vcpu-summary.txt").read())]
    return dict(claim=f"Warm tsc when the edit changes an exported type ({len(api)} of {len(rows)} edits; body edits median {med(body):.0f} ms): dependants are rechecked, little gain",
                baseline=med(base), ours=med(api), unit="ms (4 vCPU)", equal_outputs="exit codes as cold",
                result_file=p, measured_at=mtime(p))


@claim("warm.tsc_clone", "microVM clones", "python3 warm/bench_clones.py (celld on sub-dev) -> warm/results/verify-tc-clone-tsc3.jsonl")
def _():
    p = "warm/results/verify-tc-clone-tsc3.jsonl"
    rows = jl(p)
    proc = jl("warm/results/verify-tc-proc-xlarge.jsonl")
    ok = sum(1 for r in rows if r.get("verdict_match", r.get("match")))
    return dict(claim="Warm tsc served from a fresh microVM clone per call (isolated) vs the same warm tsc as one long-lived process: CoW faults on the tsc heap cost more than isolation is worth here",
                baseline=med([r["warm_ms"] for r in proc]), ours=med([r["warm_ms"] for r in rows]), unit="ms median",
                equal_outputs=f"{ok}/{len(rows)} same verdict", result_file=p, measured_at=mtime(p))


@claim("warm.vitest_graph", "selected tests", "warm/vverify.py (wave 1, import-graph selection) -> warm/results/verify-vt-proc-xlarge.jsonl")
def _():
    p = "warm/results/verify-vt-proc-xlarge.jsonl"
    rows = jl(p)
    aff = med([r["warm_detail"].get("affected_test_files", 0) for r in rows if r.get("warm_detail")])
    return dict(claim=f"Wave 1 test selection by import graph: a mutant reaches a median {aff:.0f} of 161 test files (the app imports almost everything), so the warm run is no faster than cold",
                baseline=med([r["cold_ms"] for r in rows]), ours=med([r["warm_ms"] for r in rows]), unit="ms median (16 vCPU)",
                equal_outputs=f"{sum(1 for r in rows if r.get('verdict_match'))}/{len(rows)} same verdict", result_file=p, measured_at=mtime(p))


WARM_COV = "warm/results/tests-verify-wave2-summary.json"
WARM_COV_REPRO = "python3 warm/vverify.py <cases_dir> <cold_dir> warm/results/tests-verify-wave2.jsonl   # testd vs cold full run (warm/coldrun.py) on xlarge; summary -> " + WARM_COV


@claim("warm.vitest_cov", "selected tests", WARM_COV_REPRO)
def _():
    d = json.load(open(WARM_COV))
    a = d["all"]
    return dict(claim=f"'pnpm test:app' after an edit, served by warm Vitest running only the test files whose v8 coverage touches the edit ({a['n']} cases: {d['mutants']['n']} injected bugs + {d['traces']['n']} recorded agent states; files run p50 {a['files_p50']}, max {a['files_max']} of 161) vs a cold full run, 16 vCPU",
                baseline=a["cold_ms_p50"], ours=a["warm_ms_p50"], unit="ms p50",
                equal_outputs=f"{a['tests_eq']}/{a['n']} same per-test verdicts (exit, FAIL set, totals); {a['strict']}/{a['n']} strictly equal text after normalize",
                result_file=WARM_COV, measured_at=d["at"][:16] + "Z")


@claim("warm.vitest_cov_p95", "selected tests", WARM_COV_REPRO)
def _():
    d = json.load(open(WARM_COV))
    a = d["all"]
    return dict(claim=f"Same {a['n']} cases, slowest 5%: an edit that coverage links to many test files (p95 {a['files_p95']} files) runs them on 2 warm workers, slower than a cold full run on 16 vCPU",
                baseline=a["cold_ms_p95"], ours=a["warm_ms_p95"], unit="ms p95", equal_outputs="see warm.vitest_cov",
                result_file=WARM_COV, measured_at=d["at"][:16] + "Z")


# ---------------------------------------------------------------- memo / router
MEMO_BENCH = "memo/results/bench-101136.json"


@claim("memo.small", "fleet memo", "bash memo/bench.sh   # -> memo/results/bench-<time>.json")
def _():
    d = json.load(open(MEMO_BENCH)); rows = d["rows"]
    cheap = [r for r in rows if r["cold_ms"] < 1000]
    return dict(claim=f"Fleet memo hit vs cold run, {len(cheap)} cheap commands (git status, git diff, grep -rn, cat, ls -R, node -e 1 ...), server ms, sum",
                baseline=round(sum(r["cold_ms"] for r in cheap), 1), ours=round(sum(r["hit_ms"] for r in cheap), 1), unit="ms (sum)",
                equal_outputs=f"{sum(1 for r in rows if r.get('identical'))}/{len(rows)} byte-identical", result_file=MEMO_BENCH, measured_at=d["when"])


@claim("memo.trace_cost", "read-set tracer", "bash memo/bench.sh")
def _():
    d = json.load(open(MEMO_BENCH))
    rows = [r for r in d["rows"] if r["cold_ms"] < 1000]
    return dict(claim="Price of learning a memo entry: the same cheap commands under strace --seccomp-bpf (read-set) vs plain, sum. Paid on every new state; trace/ (eBPF) exists to remove it",
                baseline=round(sum(r["cold_ms"] for r in rows), 1), ours=round(sum(r["seccomp_ms"] for r in rows), 1), unit="ms (sum)",
                equal_outputs="-", result_file=MEMO_BENCH, measured_at=d["when"])


@claim("memo.heavy", "fleet memo", "bash memo/bench.sh")
def _():
    d = json.load(open(MEMO_BENCH))
    rows = [r for r in d["rows"] if r["cold_ms"] >= 1000]
    return dict(claim="Fleet memo hit on an unchanged state, heavy commands (" + "; ".join(f"{r['cmd']}: {r['cold_ms']} -> {r['hit_ms']} ms" for r in rows) + "). Only pays when a state repeats: see wl.memo_ceiling",
                baseline=sum(r["cold_ms"] for r in rows), ours=round(sum(r["hit_ms"] for r in rows), 1), unit="ms (sum)",
                equal_outputs=f"{sum(1 for r in rows if r.get('identical'))}/{len(rows)} byte-identical", result_file=MEMO_BENCH, measured_at=d["when"])


@claim("memo.fleet", "fleet memo", "python3 memo/bench_fleet.py   # -> memo/results/bench-fleet-<time>.json")
def _():
    p = latest("memo/results/bench-fleet-*.json")
    d = json.load(open(p))
    worst = max(x["p50_ms"] for x in d["per"])
    return dict(claim=f"{d['sessions']} concurrent sessions x 5 commands from fleet memo on one machine; p50 per call up to {worst} ms at 100-way (Python GIL)",
                baseline=None, ours=d["wall_s"], unit=f"s wall for {d['calls']} calls", equal_outputs="-",
                result_file=p, measured_at=mtime(p), ratio_kind="info")


@claim("memo.pipe", "router", "python3 memo/bench_pipe.py   # -> memo/results/bench-pipe-<time>.json")
def _():
    best = None
    for f in sorted(glob.glob("memo/results/bench-pipe-*.json")):
        d = json.load(open(f))
        if best is None or len(d) >= len(best[1]):
            best = (f, d)
    p, rows = best
    heavy = [r for r in rows if r["cold_ms"] > 1000]
    return dict(claim=f"Real agent command shapes (tsc / typecheck / lint inside timeout, pipes, > /tmp): keeld serves the one tool call inside the shell text fast and runs the rest of the shell for real ({len(heavy)} cases, sum)",
                baseline=sum(r["cold_ms"] for r in heavy), ours=sum(r["ms"] for r in heavy), unit="ms (sum)",
                equal_outputs=f"{sum(1 for r in heavy if r['identical'])}/{len(heavy)} byte-identical", result_file=p, measured_at=mtime(p))


@claim("memo.lint_perfile", "native lint", "python3 memo/bench_lint.py   # -> memo/results/bench-lint-<time>.json")
def _():
    p = latest("memo/results/bench-lint-*.json")
    rows = json.load(open(p))
    fast = [r for r in rows if r["how"] != "cold"]
    return dict(claim=f"pnpm test:code after an edit, per-file lint memo ({len(fast)} edit kinds incl. a 15-file import cycle), sum",
                baseline=sum(r["cold_ms"] for r in fast), ours=sum(r["ms"] for r in fast), unit="ms (sum)",
                equal_outputs=f"{sum(1 for r in rows if r['identical'])}/{len(rows)} identical", result_file=p, measured_at=mtime(p))


@claim("memo.lint_newfile", "native lint", "python3 memo/bench_lint.py")
def _():
    p = latest("memo/results/bench-lint-*.json")
    r = [x for x in json.load(open(p)) if x["how"] == "cold"][0]
    return dict(claim=f"Lint after the agent adds a new file: full real run plus the failed check ({r['fallback']})",
                baseline=r["cold_ms"], ours=r["ms"], unit="ms", equal_outputs="identical", result_file=p, measured_at=mtime(p))


@claim("memo.hedge", "warm tsc", "memo hedge bench -> memo/results/typecheck-hedge-<time>.json (see status/memo.md)")
def _():
    p = latest("memo/results/typecheck-hedge-*.json")
    rows = json.load(open(p))
    r = max(rows, key=lambda x: x["ms"] / x["cold_ms"])
    return dict(claim=f"Hedged typecheck through keeld (warm handler, plain run starts after 1 s), worst case '{r['case']}': both compete for CPU. Other cases: " + ", ".join(f"{x['ms']} vs {x['cold_ms']} ms" for x in rows if x is not r),
                baseline=r["cold_ms"], ours=r["ms"], unit="ms", equal_outputs=f"{sum(1 for x in rows if x['identical'])}/{len(rows)} identical",
                result_file=p, measured_at=mtime(p))


@claim("memo.vitest_full", "fleet memo", "python3 memo/bench_vitest.py   # -> memo/results/bench-vitest.log")
def _():
    p = "memo/results/bench-vitest.log"
    rows = jl(p)
    hit = [r for r in rows if r["how"] in ("memo-state", "memo")]
    ded = [r for r in rows if r["how"] == "dedupe"]
    eq = sum(1 for r in rows if r.get("equal_after_normalize"))
    return dict(claim=f"Full vitest suite, same session state reached on another machine: state memo vs cold run ({len(ded)} in-flight dedupe). Output NOT equal after normalize in {len(rows)-eq}/{len(rows)} calls (unordered vitest stream); exit codes equal",
                baseline=med([r["cold_ms"] for r in hit]), ours=med([r["ms"] for r in hit]), unit="ms",
                equal_outputs=f"{eq}/{len(rows)} normalised-equal, exit {sum(1 for r in rows if r['exit'] == r['cold_exit'])}/{len(rows)}",
                verdict=("win" if eq == len(rows) else "unverified"),
                result_file=p, measured_at=mtime(p))


@claim("memo.transport", "Boat transport", "bash memo/bench_transport.sh (from the box); python3 memo/keelclient.py bench-transport (from a 2nd sandbox)")
def _():
    p = "memo/results/transport-1013.txt"
    t = open(p).read()
    a = re.search(r"boat exec true p50 ([\d.]+) ms", t)
    b = re.search(r"direct IPv6[^\n]*memo hit p50 ([\d.]+) ms", t)
    c = re.search(r"persistent p50 ([\d.]+) ms \(memo hit\)", t)
    return dict(claim=f"Per-call overhead from the box (Helsinki): boat exec 'true' vs keel client through the on.boat.dev https proxy (memo hit). From another Boat sandbox over direct IPv6 the same keel call is {b.group(1)} ms p50 (23 ms RTT)",
                baseline=float(a.group(1)), ours=float(c.group(1)), unit="ms p50", equal_outputs="-", result_file=p, measured_at=mtime(p))


# ---------------------------------------------------------------- rewrite (native lint)
def rw_latest():
    fs = sorted(glob.glob("rewrite/results/oracle-v*-summary.json"), key=lambda f: int(re.search(r"v(\d+)", f).group(1)))
    return fs[-1]


@claim("rw.lint_oracle", "native lint", "bash rewrite/oracle.sh 520 12 1 && python3 rewrite/oracle_summary.py rewrite/results/oracle2")
def _():
    p = rw_latest()
    d = json.load(open(p)); f = d["first_call"]
    return dict(claim=f"keel-lint (Rust; native answers where it proved them, warm ESLint for the rest) vs real pnpm test:code on {d['mutants']} mutants, first call after the edit (repeat call median {d['repeat_call']['ms_median']} ms)",
                baseline=d["real_ms_median"], ours=f["ms_median"], unit="ms median",
                equal_outputs=f"{f['agree']}/{d['mutants']} first, {d['repeat_call']['agree']}/{d['mutants']} repeat agree (stdout, stderr, exit)",
                result_file=p, measured_at=mtime(p))


@claim("rw.lint_oracle_v2", "native lint", "bash rewrite/oracle.sh 520 12 1")
def _():
    p = "rewrite/results/oracle-v2-summary.json"
    d = json.load(open(p)); f = d["first_call"]
    return dict(claim=f"Wave 1 keel-lint (no warm ESLint) on {d['mutants']} mutants, first call; files answered natively {f['fast_path_file_share']:.3f}",
                baseline=d["real_ms_median"], ours=f["ms_median"], unit="ms median",
                equal_outputs=f"{f['agree']}/{d['mutants']} agree", result_file=p, measured_at=mtime(p))


@claim("rw.lint_file", "native lint", "bash rewrite/oracle.sh 520 12 1")
def _():
    p = rw_latest()
    s = json.load(open(p))["subset_invocations"]["file"]
    return dict(claim="eslint on one file (agent shape: npx eslint <file>), first call after the edit",
                baseline=s["real_ms_median"], ours=s["keel_first_ms_median"], unit="ms median",
                equal_outputs=f"{s['agree']}/{s['checked']} agree", result_file=p, measured_at=mtime(p))


@claim("rw.lint_fallback", "native lint", "bash rewrite/oracle.sh 520 12 1")
def _():
    p = rw_latest()
    d = json.load(open(p)); f = d["first_call"]
    return dict(claim=f"Where keel-lint gives up: {f['modes'].get('full', 0)}/{d['mutants']} mutants fall back to a full real run (" + ", ".join(f"{k} {v}" for k, v in f["full_fallback_reasons"].items()) + "); mean includes them",
                baseline=d["real_ms_mean"], ours=f["ms_mean"], unit="ms mean",
                equal_outputs=f"{f['agree']}/{d['mutants']}", result_file=p, measured_at=mtime(p))


# ---------------------------------------------------------------- resume
RES = "resume/out/w"


def res_verify(name):
    p = f"{RES}/{name}"
    return p, json.loads(open(p).readline())


def res_eq(s):
    return f"{s['equal_normalize_py']}/{s['pairs']} equal after normalize.py, {s['equal_min']}/{s['pairs']} after minimal normalisation"


for _cid, _file, _what in [("res.prettier", "s-prettier-verify-strict.txt", "pnpm test:other (prettier --list-different)"),
                           ("res.lua", "m-lua-verify-strict.txt", "make (lua, C) - a non-JS tool")]:
    def _mk(cid=_cid, fname=_file, what=_what):
        @claim(cid + "_best", "resume", f"bash resume/verify.sh {cid.split('.')[1]}   # on res-dev; pairs = (cold run, resumed run) with the same random edit")
        def _():
            p, s = res_verify(fname)
            return dict(claim=f"{what}: resume from the last checkpoint before the edited file was first read, BEST of {s['pairs']} random edits (2-vCPU microVM)",
                        baseline=s["cold_s_median"] * 1000, ours=s["resumed_s_best"] * 1000, unit="ms (cold median vs best resumed)",
                        equal_outputs=res_eq(s), result_file=p, measured_at=mtime(p))

        @claim(cid + "_median", "resume", f"bash resume/verify.sh {cid.split('.')[1]}")
        def _():
            p, s = res_verify(fname)
            return dict(claim=f"{what}: MEDIAN of {s['pairs']} random edits; most edited files are read early (median reusable fraction {s['plan_fraction_median']:.2f}), so the typical edit resumes from near the start",
                        baseline=s["cold_s_median"] * 1000, ours=s["resumed_s_median"] * 1000, unit="ms median",
                        equal_outputs=res_eq(s), result_file=p, measured_at=mtime(p))
    _mk()


@claim("res.pipeline", "resume", "resume/keelres.py --seq tsc,prettier-p,vt2p (see resume/verify.sh 'pipe')")
def _():
    p = f"{RES}/seq-cmp.txt"
    d = json.loads(open(p).readline())
    st = ", ".join(f"{x['id']} {x['how']}" for x in d["stages"])
    return dict(claim=f"Agent-style pipeline typecheck && prettier && vitest(51 files) after editing {d['edit']}, answered stage by stage ({st}) vs the pipeline run cold; one edit",
                baseline=d["cold_ms"], ours=d["staged_ms"], unit="ms",
                equal_outputs=f"stdout {'equal' if d['stdout_equal'] else 'DIFFERENT'}, stderr {'equal' if d['stderr_equal'] else 'DIFFERENT'}, exit {d['exit_staged']}={d['exit_cold']}",
                result_file=p, measured_at=mtime(p))


@claim("res.tsc", "resume", "bash resume/verify.sh tsc")
def _():
    p = f"{RES}/m-tsc-verify-strict.txt"
    s = json.loads(open(p).readline())
    return dict(claim=f"Resume pnpm test:typecheck: tsc reads nearly every file early (median reusable fraction {s['plan_fraction_median']:.2f}), so most edits resume from checkpoint 0 = a cold run ({s['pairs']} pairs)",
                baseline=s["cold_s_median"] * 1000, ours=s["resumed_s_median"] * 1000, unit="ms median",
                equal_outputs=f"{s['equal_normalize_py']}/{s['pairs']} equal to cold", result_file=p, measured_at=mtime(p))


@claim("res.record_cost", "resume", "bash resume/verify.sh tsc")
def _():
    p = f"{RES}/m-tsc-verify-strict.txt"
    s = json.loads(open(p).readline())
    return dict(claim="One-off cost of recording a resumable tsc run (traced + checkpointed) vs a cold run",
                baseline=s["cold_s_median"] * 1000, ours=s["recorded_wall_s"] * 1000, unit="ms", equal_outputs="-",
                result_file=p, measured_at=mtime(p))


# ---------------------------------------------------------------- trace
TRACE_SPEED = "cd ~/trace && python3 bench.py speed git-status,grep,prettier,vitest-one,tsc,eslint 5 plain,keel,strace   # on a trace- sandbox -> trace/results/<host>/speed.jsonl"


def trace_speed(name):
    """wall_s per mode for one command, pooled over every trace/results/sb*/speed.jsonl (each host ran all modes interleaved)."""
    fs = sorted(glob.glob("trace/results/sb*/speed.jsonl"))
    if not fs:
        raise FileNotFoundError("trace/results/sb*/speed.jsonl")
    by, hosts, when = {}, set(), []
    for f in fs:
        for r in jl(f):
            if r.get("name") != name or r.get("exit") != 0 or r.get("timeout"):
                continue
            by.setdefault(r["mode"], []).append(r["wall_s"])
            hosts.add(f.split("/")[2])
            when.append(mtime(f))
    if not by.get("keel") or not by.get("plain"):
        raise FileNotFoundError("no keel+plain rows for " + name)
    lost = sum(r.get("lost") or 0 for f in fs for r in jl(f) if r.get("name") == name and r.get("mode") == "keel")
    return by, sorted(hosts), max(when), lost, fs


@claim("trace.vs_strace", "read-set tracer", TRACE_SPEED)
def _():
    by, hosts, when, lost, fs = trace_speed("eslint")
    return dict(claim=f"Read-set tracing of a full ESLint run (pnpm test:code): eBPF keel-trace vs strace -f --seccomp-bpf (what memo used), wall s, median of {len(by['keel'])} vs {len(by['strace'])} runs on {', '.join(hosts)}",
                baseline=round(med(by["strace"]), 2), ours=round(med(by["keel"]), 2), unit="s",
                equal_outputs=f"lost events {lost}; read-set: see trace.reads", result_file=", ".join(f for f in fs if f.split('/')[2] in hosts), measured_at=when)


@claim("trace.overhead", "read-set tracer", TRACE_SPEED)
def _():
    by, hosts, when, lost, fs = trace_speed("eslint")
    return dict(claim=f"Price of tracing at all: full ESLint run under keel-trace vs untraced, wall s, median of {len(by['keel'])} vs {len(by['plain'])} runs on {', '.join(hosts)}",
                baseline=round(med(by["plain"]), 2), ours=round(med(by["keel"]), 2), unit="s",
                equal_outputs="exit 0 both", result_file=", ".join(f for f in fs if f.split('/')[2] in hosts), measured_at=when)


@claim("trace.overhead_small", "read-set tracer", TRACE_SPEED)
def _():
    by, hosts, when, lost, fs = trace_speed("vitest-one")
    return dict(claim=f"Price of tracing, one vitest file (pnpm vitest run point.test.ts): keel-trace vs untraced, wall s, median of {len(by['keel'])} runs on {', '.join(hosts)} (strace: {med(by['strace']):.2f} s)",
                baseline=round(med(by["plain"]), 3), ours=round(med(by["keel"]), 3), unit="s",
                equal_outputs="exit 0 both", result_file=", ".join(fs), measured_at=when)


@claim("trace.reads", "read-set tracer", "cd ~/trace && python3 bench.py diff git-status,grep,prettier,vitest-one,tsc,eslint,vitest-all   # strace runs under keel-trace, same execution")
def _():
    fs = sorted(glob.glob("trace/results/sb3/diff-*.json")) or sorted(glob.glob("trace/results/sb*/diff-*.json"))
    if not fs:
        raise FileNotFoundError("trace/results/*/diff-*.json")
    ds = [json.load(open(f)) for f in fs]
    ok = sum(1 for d in ds if d["strace_only"] == 0 and d["n_writes_strace_only"] == 0 and d["pids_missing_in_keel"] == 0)
    return dict(claim="Read-set completeness: paths strace saw that keel-trace missed, same execution, " + ", ".join(d["name"] for d in ds) + " (keel-trace sees a few more: interpreter and ELF loader opens)",
                baseline=sum(d["strace_reads"] for d in ds), ours=sum(d["keel_reads"] for d in ds), unit="paths (sum)", ratio_kind="info",
                equal_outputs=f"{ok}/{len(ds)} commands with 0 strace-only reads, writes, pids", result_file=", ".join(fs), measured_at=max(mtime(f) for f in fs))



# ---------------------------------------------------------------- spec (speculative tool calls)
@claim("spec.sim", "speculation", "python3 spec/specmodel.py loo   # -> spec/results/loo.json, leave-one-session-out over 64 traces")
def _():
    p = "spec/results/loo.json"
    d = json.load(open(p))
    s = [x for x in d["sim"] if x["scenario"].startswith("full-suite") and str(x["theta"]) == "0.5"][0]
    a = d["accuracy"]["write"]
    return dict(claim=f"SIMULATED on the recorded timelines of {d['n_traces']} sessions (no CPU contention): run the predicted next tool call before the agent asks (threshold 0.5). Heavy tool-wait, s. Costs +{s['cpu_overhead_pct']}% CPU ({s['cpu_s_per_wait_s_saved']} CPU-s per wait-s saved); after a write the top-1 guess is right {a['top1_of_targets']:.0%}",
                baseline=s["wait_base_s"], ours=s["wait_spec_s"], unit="s (sum, simulated)", ratio_kind="sim",
                equal_outputs="- (simulation; real A/B in spec/results/ab-*)", result_file=p, measured_at=mtime(p))



@claim("spec.ab", "speculation", "bash spec/run_ab.sh <round> <traces> <on-id> <on-url> <off-id> <off-url>; python3 spec/report.py <rounds>   # 2 identical large sandboxes")
def _():
    fs = glob.glob("spec/results/ab-*.json")
    if not fs:
        raise FileNotFoundError("spec/results/ab-*.json")
    p = max(fs, key=lambda f: (json.load(open(f)).get("sessions", 0), os.path.getmtime(f)))
    d = json.load(open(p))
    tw, cpu, sp, idn = d["tool_wait_s"], d["machine_cpu_s"], d["speculation"], d["identity"]
    return dict(claim=f"Real A/B, speculation on vs off, {d['sessions']} replayed session(s) ({', '.join(t for r in d['rounds'] for t in r['traces'])}), 2 identical large sandboxes, threshold {d['theta']}: tool-wait, s. Machine CPU {cpu['nospec']} -> {cpu['spec']} CPU-s; {sp['issued']} speculations issued, {sp['segments_served']} served",
                baseline=tw["nospec"], ours=tw["spec"], unit="s tool-wait",
                equal_outputs=f"{idn['equal_between_arms']}/{idn['calls_compared']} equal between arms", result_file=p, measured_at=mtime(p))



# ---------------------------------------------------------------- native (tsgo)
NATIVE = "native/results/summary.json"


@claim("native.tsgo", "native typecheck", "bash native/bench_cold.sh   # on a default keel-base sandbox; python3 native/summarize.py -> " + NATIVE + "; oracle: python3 native/eval_rule.py native/results/oracle-*.jsonl")
def _():
    d = json.load(open(NATIVE))
    b, o = d["bench_default"]["tsc-4cpu"], d["bench_default"]["tsgo-4cpu"]
    t = d["oracle_total"]
    return dict(claim=f"Typecheck with tsgo (TypeScript 7 native) instead of tsc, cold, default 4 vCPU sandbox, wall s median of {b['n']} (CPU {b['cpu_s_median']} -> {o['cpu_s_median']} CPU-s). Answered only when a safety rule on tsgo's output allows: {t['native']} of {t['n']} oracle cases (mutants, generated type-breaking edits, recorded agent states)",
                baseline=b["wall_s_median"], ours=o["wall_s_median"], unit="s",
                equal_outputs=f"{t['native_correct']}/{t['native']} answered natively byte-identical to tsc; verdict {t['verdict_equal']}/{t['n']}",
                result_file=NATIVE, measured_at=mtime(NATIVE))


@claim("native.incremental", "native typecheck", "bash native/bench_cold.sh   # tsgo-inc-body-4cpu vs tsgo-4cpu rows")
def _():
    d = json.load(open(NATIVE))["bench_default"]
    b, o = d["tsgo-4cpu"], d["tsgo-inc-body-4cpu"]
    return dict(claim=f"tsgo --incremental after a one-line body edit vs a cold tsgo run, 4 vCPU (unchanged state: {d['tsgo-inc-nochange-4cpu']['wall_s_median']} s; any edit rechecks everything)",
                baseline=b["wall_s_median"], ours=o["wall_s_median"], unit="s", equal_outputs="-", result_file=NATIVE, measured_at=mtime(NATIVE),
                verdict=None if min(b["n"], o["n"]) > 1 else "no gain (1 run each; owner: any edit = full recheck)")


# ---------------------------------------------------------------- front (Rust front for keeld)
def front_bench():
    fs = sorted(glob.glob("front/results/bench-*.jsonl"))
    if not fs:
        raise FileNotFoundError("front/results/bench-*.jsonl")
    p = fs[-1]
    return p, {r["case"]: r for r in jl(p)}


def front_oracle():
    n = eq = 0
    for f in sorted(glob.glob("front/results/oracle-seed*.log")):
        for l in open(f):
            if l.startswith("{") and '"cases"' in l:
                r = json.loads(l); n += r["native"]; eq += r["equal"]
    return eq, n


@claim("front.small", "router front", "cd /home/user/front && bash bench.sh   # on the keeld sandbox; equality: FRONT=http://127.0.0.1:8791 python3 oracle.py 1000 <seed>")
def _():
    p, c = front_bench()
    f, k = c["A small-tools front N=100"], c["A small-tools keeld-auto N=100"]
    eq, n = front_oracle()
    return dict(claim=f"Small read-only calls (cat, head, sed -n, wc, ls, echo, pipes), 100 concurrent sessions x 20 calls: keel-front (Rust) answers in-process vs keeld (Python) on its memo-hit path, server p50 ms ({f['calls_per_s']:,.0f} vs {k['calls_per_s']:,.0f} calls/s)",
                baseline=k["p50_ms"], ours=f["p50_ms"], unit="ms p50",
                equal_outputs=f"{eq}/{n} answered natively byte-equal to keeld cold (generated cases, 3 session states)", result_file=p, measured_at=mtime(p))


@claim("front.dedupe", "router front", "cd /home/user/front && bash bench.sh   # case C")
def _():
    p, c = front_bench()
    f, k = c["C dedupe front 100x same cmd"], c["C dedupe keeld 100x same cmd"]
    return dict(claim=f"100 sessions send the same command on the same state at once: keel-front runs it once and serves the other 99 (in-flight dedupe) vs keeld running all 100, p50 ms",
                baseline=k["p50_ms"], ours=f["p50_ms"], unit="ms p50", equal_outputs="-", result_file=p, measured_at=mtime(p))


@claim("front.proxy", "router front", "cd /home/user/front && bash bench.sh   # proxy-overhead rows")
def _():
    p = "front/results/proxy-overhead.log"
    rows = re.findall(r"cold true N=1 (\d+) p50 ([\d.]+)", open(p).read())
    d = {port: float(v) for port, v in rows}
    return dict(claim="A call the front cannot answer is proxied to keeld: cold call through keel-front (:8791) vs straight to keeld (:8780), 1 session, p50 ms",
                baseline=d["8780"], ours=d["8791"], unit="ms p50", equal_outputs="-", result_file=p, measured_at=mtime(p))


@claim("front.coverage", "router front", "python3 front/coverage.py <trace-cmds.json> <front-url>   # dry run of the native path on every recorded small call")
def _():
    p = "front/results/coverage.json"
    d = json.load(open(p))
    return dict(claim=f"Share of recorded agent small calls the front can answer natively: {d['small_native']} of {d['small_calls']} small calls ({d['small_native_share']:.0%}); heavy calls {d['heavy_native']} of {d['heavy_calls']}",
                baseline=d["small_calls"], ours=d["small_native"], unit="calls", ratio_kind="info", equal_outputs="-", result_file=p, measured_at=mtime(p))



# ---------------------------------------------------------------- mesh (remote fork over IPv6) and gen (second stack)
MESH = "mesh/results/RESULTS.md"


def mesh_rows():
    rows = md_rows(MESH)
    num = lambda s: float(re.sub(r"[*,]", "", s.split()[0]))
    b = [r for r in rows if r[0].startswith("B, ")][0]
    fork = [r for r in rows if r[0].startswith("boat fork of A")][0]
    local = [r for r in rows if r[0].startswith("local clone on A")][0]
    return num(b[1]), num(fork[1].split("=")[0]), num(local[1]), b[0]


@claim("mesh.first_contact", "remote fork", "python3 mesh/remote_fork.py run ...   # on a target sandbox; see mesh/demo.sh and mesh/results/final-first-contact.txt")
def _():
    b, fork, local, label = mesh_rows()
    return dict(claim=f"First result ('true') from a warm microVM template on a machine that has nothing yet ({label}): remote fork (pages on demand over IPv6 + working-set prefetch) vs boat fork of the template machine + restart celld + first clone",
                baseline=fork, ours=b, unit="ms", equal_outputs="-", result_file=MESH, measured_at=mtime(MESH))


@claim("mesh.cpu_model", "remote fork", "python3 mesh/remote_fork.py run ...   # template made on EPYC fam 26 model 2, target model 68; with and without boot args no5lvl nopcid")
def _():
    t = open(MESH).read()
    m = re.search(r"CPU model mismatch is real\.\*\*(.*?)Not tested", t, re.S)
    return dict(claim="Snapshot portability across CPU models: " + " ".join(m.group(1).split()).replace("`", ""), unit="-", equal_outputs="-",
                result_file=MESH, measured_at=mtime(MESH), ratio_kind="info")


@claim("mesh.vs_local", "remote fork", "python3 mesh/local_baseline.py   # local clone on the template machine, for scale")
def _():
    b, fork, local, label = mesh_rows()
    return dict(claim="Price of distance: first contact on another machine vs a local clone on the template machine ('true'); later clones on the target are local",
                baseline=local, ours=b, unit="ms", equal_outputs="-", result_file=MESH, measured_at=mtime(MESH))


@claim("gen.pydantic", "second stack", "python3 gen/report.py gen/results/run1   # KEELF=keel2.json WARMF=warm2.json for the GIT_DIR run")
def _():
    p = "gen/results/run1/table-gitdir.md"
    t = open(p).read()
    m = re.search(r"\| tool-wait sum s \| ([\d.]+) \| ([\d.]+)", t)
    tc = re.search(r"\| typecheck\+lint output identical \| - \| (\d+/\d+)", t)
    te = re.search(r"\| test verdict identical \| - \| ([^|]+)\|", t)
    return dict(claim="keel on a second stack, unchanged (pydantic, Python: pytest split into 84 per-file units, pyright, ruff), 10 sessions x 2 injected bugs vs one default sandbox per session cold. Every unit's read-set includes most of the package, so few units are skipped, and tracing + per-unit startup cost more than they save",
                baseline=float(m.group(1)), ours=float(m.group(2)), unit="s tool-wait (sum)",
                equal_outputs=f"pyright+ruff {tc.group(1)}; pytest verdict {te.group(1).strip()}", result_file=p, measured_at=mtime(p))


NOT_DONE = [
    ("not.prettier_port", "native format", "A native port of Prettier was not attempted: format is under 1% of recorded tool time (workload/summary.md, tool table), so it cannot move the total."),
    ("not.install", "install", "pnpm install is not accelerated: 2 calls in 64 recorded sessions."),
]


SHORT = {
    "race.n100_6large_cost_per_use": "100 agents, 6 large: $ per use",
    "race.n100_6large_span": "100 agents, 6 large: run span",
    "race.n10_14large_cost_per_use": "10 agents, 14 large: $ per use",
    "race.n10_14large_span": "10 agents, 14 large: run span",
    "race.n100_final_cold_cost_per_use": "FINAL: $ per use (calls only)",
    "race.n100_final_cold_span": "FINAL: run span, first call to last session end",
    "race.n100_final_cold_opening": "FINAL: opening heavy calls, tool-wait",
    "race.n100_final_warm_cost_per_use": "FINAL rerun, memo kept: $ per use",
    "race.n100_final_warm_span": "FINAL rerun, memo kept: run span",
    "race.n100_final_warm_opening": "FINAL rerun, memo kept: opening heavy calls",
    "race.final_cost_per_use": "FINAL: $ per use (calls only)",
    "race.final_per_agent": "FINAL: tool-wait per agent session, mean",
    "race.n100_final_cold": "FINAL: 100 agents, keel on 20 large, memo emptied first",
    "race.n100_final_cold_cpu": "FINAL: same, CPU-s",
    "race.n100_final_cold_cost": "FINAL: same, $ per run",
    "race.n100_final_warm": "FINAL rerun: 100 agents, 20 large, memo kept from the cold final",
    "race.n100_final_warm_cpu": "FINAL rerun, memo kept: CPU-s",
    "race.n100_final_warm_cost": "FINAL rerun, memo kept: $ per run",
    "cfgtc.base_hash_configs": "Typecheck after config edits tsc does not read",
    "cfgtc.first_call_v1": "Typecheck, first call after a config edit (v1)",
    "cfgtc.keeld_e2e": "Config-aware typecheck through keeld, end to end",
    "live.r1.wall": "Live r1 (wave 2, 6 large): wall, sum",
    "live.r1.tool_wait": "Live r1 (wave 2, 6 large): tool-wait",
    "live.r1.solve_rate": "Live r1 (wave 2, 6 large): bugs solved",
    "live.r1.cost": "Live r1 (wave 2, 6 large): $ per run",
    "live.s1.wall": "Live s1 (wave 3, 14 large): wall, sum",
    "live.s1.wall_median": "Live s1 (wave 3, 14 large): wall, median",
    "live.s1.tool_wait": "Live s1 (wave 3, 14 large): tool-wait",
    "live.s1.solve_rate": "Live s1 (wave 3, 14 large): bugs solved",
    "live.s1.cost": "Live s1 (wave 3, 14 large): $ per run",
    "live.pair1.time": "Demo pair1: time to done",
    "live.pair1.tool_wait": "Demo pair1: tool-wait",
    "live.pair1.machine_seconds": "Demo pair1: machine-seconds",
    "live.pair1.cost_per_use": "Demo pair1: $, keel priced per use",
    "live.pair1.cost_whole": "Demo pair1: $, keel priced as the whole machine",
    "live.pair3.time": "Demo pair3: time to done",
    "live.pair3.tool_wait": "Demo pair3: tool-wait",
    "live.pair3.machine_seconds": "Demo pair3: machine-seconds",
    "live.pair3.cost_per_use": "Demo pair3: $, keel priced per use",
    "live.pair3.cost_whole": "Demo pair3: $, keel priced as the whole machine",
    "live.pair4.time": "Demo pair4: time to done",
    "live.pair4.tool_wait": "Demo pair4: tool-wait",
    "live.pair4.machine_seconds": "Demo pair4: machine-seconds",
    "live.pair4.cost_per_use": "Demo pair4: $, keel priced per use",
    "live.pair4.cost_whole": "Demo pair4: $, keel priced as the whole machine",
    "cfgtest.tests_full_suite": "Full suite under a new test config, edit reaching all files",
    "cfgtest.oracle": "Tests and lint after config edits, handler vs cold",
    "cfgtest.tests_inert": "Tests after a config edit proven inert",
    "cfgtest.tests_first_call": "Tests, first call after a config edit",
    "cfgtest.tests_second_call": "Tests, second call after a config edit",
    "cfgtest.tests_cold_fallback": "Config cases not served warm (run cold)",
    "cfgtest.lint_first_call": "Lint, first call after a lint config edit",
    "cfgtest.lint_second_call": "Lint, second call after a lint config edit",
    "cfgtest.tests_full_suite_LOSS": "Full suite under a new test config",
    "cfgtest.e2e_keeld": "Config-aware tests through keeld, end to end",
    "memo.micro_w3_20": "10 recorded sessions, final fleet (20 large)",
    "cfgtc.oracle": "Typecheck after config edits, handler vs cold",
    "cfgtc.first_call": "Typecheck, first call after a config edit",
    "cfgtc.second_call": "Typecheck, second call after a config edit",
    "race.n10_14large": "End to end, 10 agents, keel on 14 large, wave-3 build",
    "race.n10_14large_cost": "Same, $ per run",
    "race.n10_14large_cpu": "Same, CPU-s",
    "race.micro_20large": "3 recorded sessions, keel on 20 large, wave-3 build",
    "race.noise_cold_vs_cold": "Noise floor: same calls cold twice",
    "race.noise_keel_vs_cold_idle": "keel vs cold on idle machines, identical outputs",
    "race.edit_typecheck": "One-line edit, then typecheck (dashboard)",
    "race.edit_lint": "One-line edit, then lint (dashboard)",
    "race.edit_test": "One-line edit, then test (dashboard)",
    "wl.traces": "Recorded agent sessions, strict ones",
    "warm.match_rate": "Trace test calls the test handler accepts",
    "warm.shapes_verdicts": "New vitest command shapes, verdicts equal to cold",
    "warm.shape_t_one_file": "vitest one file with -t pattern",
    "warm.shape_t_dir": "vitest directory with -t pattern",
    "warm.shape_reporters_base": "Other reporters on an unchanged tree",
    "warm.rw_vitest_in_worker": "rw's vitest transform cache inside a warm worker",
    "memo.micro_w3_tracer_rejected": "eBPF tracer inline in the wave-3 build (not deployed)",
    "memo.config_guard": "Config edit runs the real command",
    "memo.hangup_cancel": "Client hang-up frees the session",
    "rw.lint_shim_file_dirty_miss": "Lint of an edited file with no certificate yet",
    "rw.lint_shim_adversarial": "Lint shim, adversarial steps, batch 1",
    "rw.lint_shim_adversarial2": "Lint shim, adversarial steps, batch 2",
    "rw.shard_render_accepts": "Merged test shards render the same report",
    "rw.shard_mutant_second_pass": "Mutant x file pairs served from test shards",
    "spec.predictor": "Next heavy call predicted from session history",
    "spec.solo": "Speculation, cold tools, one session at a time",
    "spec.contended": "Speculation, cold tools, 4 sessions on one machine",
    "spec.breakeven": "Accuracy a speculation needs to pay off",
    "spec.w3_solo": "Speculation on warm handlers, one session at a time",
    "spec.w3_predicted_ready": "Calls predicted and finished before the agent asked",
    "spec.w3_contended": "Speculation on warm handlers, 4 sessions on one machine",
    "native.tsc_cold": "tsgo vs tsc, cold typecheck, wall",
    "native.tsc_cpu": "tsgo vs tsc, cold typecheck, CPU",
    "native.agent_states": "tsgo vs tsc on real agent states",
    "native.oracle": "States tsgo may answer for tsc",
    "native.rule_heldout_miss": "tsgo safety rule wrong on held-out states (fixed)",
    "native.redteam_config": "tsgo handler ignored config edits (fixed)",
    "native.config_edits_fixed": "tsgo handler ignored config edits (fixed)",
    "native.oxlint": "oxlint as a drop-in for ESLint",
    "burst.loadrule.capoff20": "20 full-suite sessions, no fork cap, verdicts",
    "burst.loadrule.capon20": "20 full-suite sessions, fork cap vs none",
    "burst.idle7": "Wave-2 verdict diffs rerun on used warm workers",
    "burst.bucket40": "40 selected test files over 3 machines",
    "burst.bucket100": "100 selected test files over 3 machines",
    "trace.guest": "Recording eslint inside a Firecracker guest: strace vs eBPF",
    "trace.inline_miss": "Memo miss for git status, traced inline: strace vs eBPF",
    "trace.fleet30": "30 sessions x 5 commands: background strace vs inline eBPF",
    "trace.tmp_eslint": "eslint for a second session: cold vs memo hit (/tmp as state)",
    "trace.hit_check": "Checking one memo hit: loop over reads vs index",
    "trace.micro_hits": "Micro race second pass: share of calls from the memo",
    "trace.shadow_cpu": "CPU of background traced re-runs vs none",
    "trace.entry_time": "Time until another session can hit a new entry",
    "trace.loss_weak_stat": "Weaker dependency for stat-only files (not built)",
    "trace.loss_inline_build": "Inline tracing puts the entry build into the response",
    "memo.pipe_tsc": "Typecheck inside an agent pipeline, warm tsc",
    "memo.pipe_lint": "Lint inside an agent command, per-file units",
    "memo.dedupe_full_suite": "Two identical full suites at once: one run, one waits",
    "memo.typecheck_api_edit": "Typecheck after an API edit: warm tsc hedged to tsgo",
    "memo.isolation": "find / in a keel session vs a fresh sandbox",
    "memo.micro_w3_14": "Micro race, 10 sessions, keel on 14 large (wave 3)",
    "memo.scaleout_replication": "Memo entry learned on one machine, hit on others",
    "rw.lint_shapes_reach": "Lint command shapes agents typed that keel-lint answers",
    "rw.lint_shim_whole_tree": "Whole-tree lint as typed, clean tree: ESLint vs shim",
    "rw.lint_shim_whole_tree_dirty": "Same, 60+ edited files",
    "rw.lint_shim_file_dirty": "Lint one edited file as typed, first call",
    "rw.lint_shim_file_clean": "Lint one unedited file as typed",
    "rw.lint_shim_file_repeat": "Lint one edited file, repeat call",
    "rw.shard_shardable": "Test files that can be split into shards",
    "rw.shard_longest15_k2": "15 longest test files as 2 shards each",
    "rw.shard_longest15_k4": "15 longest test files as 4 shards each",
    "rw.shard_longest15_k8": "15 longest test files as 8 shards each",
    "rw.shard_cpu_overhead": "CPU of 4 shards vs one whole file",
    "rw.shard_mutant_served": "Mutant x file, 4-shard result served",
    "rw.shard_failing_file_negative": "Mutant x file with a failing test: whole file rerun",
    "rw.shard_suite_floor": "Full suite lower bound on 48 vCPU: files vs shards (computed)",
    "front.small_1": "Small calls, one session: front vs keeld",
    "front.small_vs_cold": "Small calls, one session: front vs keeld cold",
    "front.small_1k": "Small calls, 1000 sessions: calls/s",
    "front.memo_hit": "Memo hits, 100 sessions: front vs keeld",
    "front.memo_1k": "Memo hits, 1000 sessions: calls/s",
    "front.fleet_1k": "3-machine fleet, 1000 sessions: calls/s",
    "front.fleet_100": "3-machine fleet, 100 sessions: p50 per call",
    "front.fleet_far": "Session on a machine that is not the entry",
    "front.real_stream": "601 recorded small calls replayed: keeld vs front",
    "front.real_served": "The 534 of them the front answers",
    "front.real_p99": "Same replay, p99 per call",
    "front.real_native": "273 recorded calls answered natively (no recursive grep)",
    "front.real_rgrep": "119 recorded recursive greps answered natively",
    "front.real_memo": "142 recorded calls from keeld's memo via the front",
    "front.real_memo_first": "Same, first time the front sees each entry",
    "front.real_vs_recorded": "Front server time vs recorded agent time (not like for like)",
    "front.micro": "Micro race: front.py vs keel-front",
    "front.micro_equal": "Micro race: calls that differ from the recorded baseline",
    "front.micro_small": "Micro race: the 15 small calls the front answers",
    "front.oracle": "Differential oracle, 11500 generated commands",
    "front.real_equal": "Recorded small commands answered natively vs keeld cold",
    "live.wall": "Live agents: wall time per session, sum",
    "live.tool_wait": "Live agents: time waiting on Bash calls, sum",
    "live.solve_rate": "Live agents: bugs fixed",
    "live.cost": "Live agents: sandbox cost",
    "live.plumbing": "keel-shell plumbing per Bash call",
    "race.queue": "First race, 10 slowest keel test calls: s running vs s queued",
    "race.micro": "Newest micro race (3 sessions)",
    "race.n10_xlarge": "End to end, 10 agents, keel on 1 xlarge, no handlers",
    "race.n10_xlarge_cost": "Cost of that run (Boat list price)",
    "race.n10_xlarge_cpu": "CPU-s of tool processes, that run",
    "race.n10_large3": "End to end, 10 agents, keel on 3 large, handlers",
    "race.n10_large3_cost": "Cost of that run",
    "race.n10_large3_cpu": "CPU-s of tool processes, that run",
    "race.n10_clean": "End to end, 10 agents, keel on 6 large, all handlers",
    "race.n10_clean_cost": "Cost of that run",
    "race.n10_clean_cpu": "CPU-s of tool processes, that run",
    "race.n100_6large": "End to end, 100 agents, keel on 6 large",
    "race.n100_6large_cost": "Cost of that run (keel finished 54/100 sessions)",
    "race.n100_6large_cpu": "CPU-s of tool processes, that run",
    "race.final": "End to end, 100 agents, final run",
    "race.final_cpu": "CPU-s of tool processes, final run",
    "race.final_cost": "Cost of the final run",
    "wl.tool_share": "Share of session time in tool calls, by tool",
    "wl.cold": "Cold run times of each tool, one default sandbox",
    "wl.vitest_share": "Share of tool time per tool",
    "wl.vitest_full_runs": "What agents ask vitest for",
    "wl.selection_oracle": "Test files whose results change per seeded bug",
    "wl.normalize_linear": "Output normaliser, old regex vs linear rewrite",
    "sub.density": "RAM per idle isolated machine",
    "sub.throughput": "Clones per second, one 16-vCPU sandbox",
    "sub.clone_vs_fork": "One more isolated copy after node -e: boat fork vs clone",
    "sub.clone_running_node": "Same, node already running in the snapshot",
    "sub.clones_1000": "1000 isolated copies on one sandbox vs platform forks",
    "sub.single_clone_thp": "One new copy until node -e 1 ran (4 KiB pages)",
    "sub.single_clone_hugetlb": "Same, 2 MiB pages",
    "sub.cold_tool_node": "Cold node -e 1: clone vs plain process",
    "sub.cold_tool_tsc": "Cold tsc --version: clone vs plain process",
    "sub.zygote_file_hugetlb": "One vitest file from a clone of a loaded worker (2 MiB pages)",
    "sub.zygote_file_thp": "Same, 4 KiB pages",
    "sub.zygote_no_graph": "Same clone without the app graph (ablation)",
    "sub.zygote_suite": "Whole suite as 161 clones vs stock vitest",
    "sub.zygote_mutants": "20 edits x covering test files, clone per file",
    "sub.hugetlb_tsc": "Warm tsc in a clone: 4 KiB vs 2 MiB pages",
    "sub.native_first_touch": "First write to a 4 KiB page in a clone: Boat vs bare metal",
    "sub.native_touch_overhead": "Same, as a multiple of the host's own write",
    "sub.native_parallel": "4 clones faulting at once, speed-up: Boat vs bare metal",
    "sub.native_node": "Cold node -e 1 in a clone: Boat vs bare metal",
    "sub.native_tsc_version": "Cold tsc --version in a clone: Boat vs bare metal",
    "sub.native_zygote": "vitest file per clone: Boat vs bare metal",
    "sub.native_warm_tsc": "Warm tsc per clone: Boat vs bare metal",
    "sub.native_node_hugetlb": "node -e 1 per clone, 2 MiB pages: Boat vs bare metal",
    "sub.native_zygote_hugetlb": "vitest file per clone, 2 MiB pages: Boat vs bare metal",
    "sub.faultscale": "First-write pages/s: plain process vs one clone",
    "memo.fleet": "Fleet memo, 100 sessions x 5 calls on one machine",
    "rw.lint_oracle_v2": "keel-lint wave 1 (no warm ESLint), 607 mutants",
    "rw.lint_first_call": "Lint after an edit, first call",
    "rw.lint_repeat": "Lint, repeat call on the same state",
    "rw.lint_first_call_mean": "Lint first call, mean incl. full fallbacks",
    "rw.lint_one_file": "eslint on one file, first call",
    "rw.lint_nocycle_cache_negative": "Lint first call when the dirty file is on an import cycle",
    "rw.vitest_one_file": "vitest one file, transform cache",
    "rw.vitest_suite": "Full suite, transform cache",
    "rw.vitest_no_isolate_negative": "vitest --no-isolate (one module graph)",
    "res.w2_full_unordered": "Full suite, the 2 edits that change vitest's file order",
    "trace.reads": "Paths strace saw that keel-trace missed",
    "mesh.cpu_model": "Snapshot made on one CPU model, restored on another",
    "gen.w2_pertest_file": "pydantic, keel unchanged, 84 per-file pytest units",
    "gen.w2_gitdir": "Same, with GIT_DIR=/nonexistent",
    "gen.unit_split_cpu": "84 traced pytest units vs one pytest run, CPU-s",
    "gen.v3_sessions": "pydantic, 10 sessions, coverage-selected test files",
    "gen.v3_sessions_fasthost": "Same, the 5 sessions on the faster baseline host",
    "gen.v3_solo": "One session alone, same idle machine",
    "gen.v3_cpu": "CPU-s, 10 sessions",
    "gen.v3_cost": "Cost, 10 sessions (Boat list price)",
    "gen.v3_units_per_edit": "Test files run per edit (of 84)",
    "gen.v3_mutant_time": "40 mutants, full run vs selected run",
    "burst.scale3": "Full suite over 3 large vs 1 large",
    "burst.scale5": "Full suite over 5 large vs 1 large",
    "burst.cpu": "CPU-s of one full suite, 1 vs 3 machines",
    "burst.cpu5": "CPU-s of one full suite, 4-5 machines",
    "burst.warm1": "Full suite in one warm worker vs cold",
    "burst.conc10": "10 agents' full suites at once: burst vs a sandbox each",
    "burst.conc20": "20 agents' full suites at once: burst vs a sandbox each",
    "race.latest": "End to end, 10 recorded agents, newest run",
    "race.n100": "End to end, 100 recorded agents",
    "race.latest_cpu": "CPU-s of tool processes, newest run",
    "race.latest_cost": "Cost of those 10 sessions (Boat list price)",
    "race.n10": "End to end, first run (1 xlarge, no handlers)",
    "race.cpu": "CPU-s of tool processes, first run",
    "race.micro_all": "All micro races with handlers, summed",
    "race.micro_typecheck": "Typecheck calls, micro races summed",
    "race.micro_test": "Test calls, micro races summed",
    "race.micro_small": "Small calls (ls, sed, grep), micro races summed",
    "wl.memo_ceiling": "Heavy tool time a memo of whole commands could remove",
    "sub.clone": "New isolated machine: microVM clone vs boat fork",
    "sub.clone_vs_process": "Isolation price: clone vs plain process (node -e 1)",
    "sub.fanout": "Clones/s, parent alone vs parent + 3 forks",
    "warm.tsc_body": "Typecheck after an edit, warm tsc",
    "warm.tsc_api": "Typecheck after an exported-API edit, warm tsc",
    "warm.tsc_clone": "Warm tsc in a clone per call vs one process",
    "warm.vitest_graph": "Tests selected by import graph (wave 1)",
    "warm.vitest_cov": "Tests after an edit, coverage-selected, warm",
    "warm.vitest_cov_p95": "Same, slowest 5% of edits",
    "warm.vitest_sum": "Tests, total over 183 edits, warm vs cold",
    "warm.vitest_files_0_0": "Tests, edits needing 0 test files",
    "warm.vitest_files_1_5": "Tests, edits needing 1-5 test files",
    "warm.vitest_files_6_20": "Tests, edits needing 6-20 test files",
    "warm.vitest_files_21_60": "Tests, edits needing 21-60 test files",
    "warm.vitest_files_61_161": "Tests, edits needing 61-161 test files",
    "warm.files_run": "Test files rerun per edit (of 161)",
    "warm.memo_hit": "Tests, repeat of a seen state (memo)",
    "mesh.first_contact": "Warm template on a fresh machine: remote fork vs boat fork",
    "mesh.vs_local": "Remote fork first contact vs local clone",
    "gen.pydantic": "Second stack (pydantic, Python), keel unchanged",
    "native.tsgo": "Typecheck with tsgo (native), when provably equal",
    "native.incremental": "tsgo --incremental after an edit",
    "front.small": "Small calls, 100 sessions: Rust front vs keeld",
    "front.dedupe": "100 identical calls at once: in-flight dedupe",
    "front.proxy": "Proxied call through the front",
    "front.coverage": "Small agent calls the front can answer",
    "memo.small": "Fleet memo hit, cheap commands",
    "memo.trace_cost": "Learning a memo entry under strace",
    "memo.heavy": "Fleet memo hit, heavy commands, same state",
    "memo.pipe": "Agent shell shapes (pipes, > /tmp), tool served fast",
    "memo.lint_perfile": "Lint after an edit, per-file memo",
    "memo.lint_newfile": "Lint after adding a new file",
    "memo.hedge": "Hedged typecheck, worst case",
    "memo.vitest_full": "Full vitest, same state on another machine",
    "memo.transport": "Per-call overhead from the box",
    "rw.lint_oracle": "Lint, keel-lint vs real ESLint, first call",
    "rw.lint_file": "eslint on one file",
    "rw.lint_fallback": "keel-lint mean incl. full fallbacks",
    "res.prettier_best": "Prettier check after an edit, resume, best of 6",
    "res.prettier_median": "Prettier check after an edit, resume, median",
    "res.w2_vitest33_median": "vitest 33 files after a test edit, resume, median of 10",
    "res.w2_vitest33_best": "Same, best of 10 (edit read last)",
    "res.w2_vitest51_median": "vitest 51 files, resume, median of 10",
    "res.w2_full_source_edit": "Full suite, edit to a late-read source file, resume",
    "res.w2_full_median": "Full suite, resume, median of 6 edits",
    "res.w2_pipeline": "typecheck + prettier + vitest after an edit, resume",
    "res.w2_keeld_handler": "Resume handler through keeld",
    "res.w2_fleet": "6 agents resume from one recording",
    "res.w2_record_cost": "Recording the full suite for resume",
    "res.w2_eslint": "ESLint after a source edit, resume",
    "res.w2_multiworker": "Resume with vitest's default workers",
    "res.lua_best": "make (C), resume, best of 8",
    "res.lua_median": "make (C), resume, median",
    "res.pipeline": "tsc && prettier && vitest pipeline, staged, 1 edit",
    "res.tsc": "Typecheck, resume",
    "spec.sim": "Speculative tool calls, simulated on recorded timelines",
    "spec.ab": "Speculative tool calls, real A/B",
    "trace.vs_strace": "Read-set tracing, ESLint run: eBPF vs strace",
    "trace.overhead": "Tracing price, ESLint run: eBPF vs untraced",
    "trace.overhead_small": "Tracing price, one vitest file",
    "res.record_cost": "Recording a resumable run",
}


def fmt(x):
    if x is None:
        return "-"
    if isinstance(x, float):
        if x.is_integer() and abs(x) >= 10:
            return f"{int(x):,}"
        if abs(x) < 1:
            return f"{x:.4g}"
        return f"{x:,.2f}".rstrip("0").rstrip(".") if abs(x) >= 10 else f"{x:.2f}"
    return f"{x:,}" if isinstance(x, int) else str(x)


def main():
    out = []
    for cid, layer, repro, cost_note, fn in CLAIMS:
        c = dict(id=cid, layer=layer, repro=repro)
        if cost_note:
            c["repro_cost"] = cost_note
        try:
            r = fn()
            kind = r.pop("ratio_kind", "time")
            override = r.pop("verdict", None)
            c.update(r)
            b, o = c.get("baseline"), c.get("ours")
            c["ratio"], c["verdict"] = None, "info"
            if kind == "time" and b and o:
                c["ratio"] = round(b / o, 3)
                c["verdict"] = "win" if b / o > 1.05 else ("loss" if b / o < 0.95 else "even")
            elif kind == "throughput" and b and o:
                c["ratio"] = round(o / b, 3)
                c["verdict"] = "win" if o / b > 1.05 else "loss"
            elif kind == "sim" and b and o:
                c["ratio"] = round(b / o, 3)
                c["verdict"] = "win (simulated)" if b / o > 1.05 else "no gain (simulated)"
            elif kind == "work" and b and o:
                c["ratio"] = round(b / o, 3)
                c["verdict"] = "win" if b / o > 1.5 else "no gain"
            if override:
                c["verdict"] = override
            m_eq = re.search(r"(\d+)/(\d+)", str(c.get("equal_outputs", "")))
            if c["verdict"] == "win" and m_eq and int(m_eq.group(1)) < int(m_eq.group(2)) and not cid.startswith("race."):
                c["verdict"] = "unverified"
                c["note"] = "faster, but outputs were not equal in every case: not counted as a win"
            c["status"] = "measured"
        except Exception as e:
            c.update(status="pending", verdict="pending", error=f"{type(e).__name__}: {e}"[:300])
        if c.get("result_file") and os.path.exists(c["result_file"]):
            c["result_mtime"] = mtime(c["result_file"])
        out.append(c)
    # owner-reported claims: <dir>/results/claims*.json = [{id, layer, claim, baseline, ours, unit, equal_outputs, repro,
    # result_file, measured_at, ratio_kind?: time|throughput|info}] ; result_file must exist; verdict computed here.
    have = {c["id"] for c in out}
    for f in sorted(glob.glob("*/results/claims*.json")):
        try:
            rows = json.load(open(f))
            rows = rows if isinstance(rows, list) else rows.get("claims", [])
        except Exception as e:
            out.append(dict(id=f, layer="?", status="pending", verdict="pending", error=f"unreadable owner claims file: {e}"[:200]))
            continue
        for r in rows:
            c = dict(r)
            cid = c.get("id") or "?"
            if cid in have:
                continue
            c["source"] = f
            kind = c.pop("ratio_kind", "time")
            missing = [k for k in ("claim", "unit", "repro", "result_file") if not c.get(k)]
            if missing or not os.path.exists(str(c.get("result_file"))):
                c.update(status="pending", verdict="pending", error=f"owner claim in {f}: missing {missing or 'result_file on disk'}")
                out.append(c); continue
            b, o = c.get("baseline"), c.get("ours")
            c["ratio"], c["verdict"] = None, "info"
            if kind == "time" and b and o:
                c["ratio"] = round(b / o, 3); c["verdict"] = "win" if b / o > 1.05 else ("loss" if b / o < 0.95 else "even")
            elif kind == "throughput" and b and o:
                c["ratio"] = round(o / b, 3); c["verdict"] = "win" if o / b > 1.05 else "loss"
            m_eq = re.search(r"(\d+)/(\d+)", str(c.get("equal_outputs", "")))
            if c["verdict"] == "win" and m_eq and int(m_eq.group(1)) < int(m_eq.group(2)):
                c["verdict"] = "unverified"
            if str(c.get("claim", "")).startswith("LOSS") and c["verdict"] in ("info", "even", "win"):
                c["verdict"] = "loss"   # the owner calls it a loss (e.g. correctness, not time)
            c.setdefault("layer", f.split("/")[0])
            c["status"] = "measured"
            c["result_mtime"] = mtime(c["result_file"])
            out.append(c); have.add(cid)
    # wording: adversarial cases, not "red team"; one owner id renamed for the same reason (old id kept as an alias below)
    ID_RENAME = {"native.redteam_config": "native.config_edits_fixed"}
    for c in out:
        if c.get("id") in ID_RENAME:
            c["renamed_from"] = c["id"]
            c["id"] = ID_RENAME[c["id"]]
        for k in ("claim", "equal_outputs", "note"):
            if isinstance(c.get(k), str):
                v = re.sub(r"after reading status/redteam\.md", "after reading the adversarial cases", c[k])
                v = re.sub(r"[Rr]ed[- ]?team(?:ers?)? found", "adversarial cases found", v)
                v = re.sub(r"[Rr]ed[- ]?team(?:er|ers)?", "adversarial", v)
                c[k] = v
    # a win whose equality is "see <oracle id>" inherits that oracle: if the oracle (an info claim) has k/n equal with k < n, the win is unverified
    byid = {c["id"]: c for c in out if c.get("status") == "measured"}
    for c in out:
        m_see = re.match(r"see ([a-z0-9_.]+)", str(c.get("equal_outputs", "")))
        ref = byid.get(m_see.group(1)) if m_see else None
        if c.get("verdict") == "win" and ref and ref.get("verdict") == "info":
            m_eq = re.search(r"(\d+)/(\d+)", str(ref.get("equal_outputs", "")))
            if m_eq and int(m_eq.group(1)) < int(m_eq.group(2)):
                c["verdict"] = "unverified"
                c["note"] = f"equality is {ref['id']}: {m_eq.group(0)} equal, so not counted as a win"
    # a claim of mine that an owner now publishes under its own id (same result file, same numbers) is dropped; its id stays as an alias
    # the same with two owners publishing one measurement (same result file, same numbers): keep the claim of the owner whose
    # directory holds the result file, else the first owner claim
    aliases = {}
    RENAMED = {"live.tool_wait": "live.r1.tool_wait", "live.solve_rate": "live.r1.solve_rate", "live.wall": "live.r1.wall", "live.cost": "live.r1.cost"}
    ids_now = {c["id"] for c in out}
    aliases.update({a: b for a, b in RENAMED.items() if b in ids_now and a not in ids_now})
    aliases.update({a: b for a, b in ID_RENAME.items() if b in ids_now})
    for a, b in (("race.final_span", "race.n100_final_cold_span"), ("race.final_opening", "race.n100_final_cold_opening")):
        if b in ids_now:
            aliases[a] = b
    # live.pair.* = the demo pair live chose for the card (live/demo/card.json "run")
    try:
        prun = json.load(open("live/demo/card.json")).get("run")
        for s_ in ("time", "tool_wait", "machine_seconds", "cost_per_use", "cost_whole"):
            if f"live.{prun}.{s_}" in ids_now:
                aliases[f"live.pair.{s_}"] = f"live.{prun}.{s_}"
    except Exception:
        pass
    groups = {}
    for c in out:
        if c.get("status") == "measured" and c.get("baseline") is not None:
            groups.setdefault((c.get("result_file"), c.get("baseline"), c.get("ours")), []).append(c)
    drop = set()
    for key, cs in groups.items():
        if len({c.get("source", "build") for c in cs}) < 2:
            continue   # one owner publishing two views of one number (e.g. warm.memo_hit) is the owner's choice
        top = str(key[0]).split("/")[0]
        owners = [c for c in cs if c.get("source")]
        keeper = ([c for c in owners if c["source"].split("/")[0] == top] or owners or cs)[0]
        for c in cs:
            if c is not keeper:
                aliases[c["id"]] = keeper["id"]
                drop.add(id(c))
    out[:] = [c for c in out if id(c) not in drop]
    # owners' self-reported claims sit next to the claims of the same workstream (id prefix), in first-seen order
    order = {}
    for c in out:
        order.setdefault(c["id"].split(".")[0], len(order))
    out.sort(key=lambda c: order[c["id"].split(".")[0]])
    for cid, layer, text in NOT_DONE:
        out.append(dict(id=cid, layer=layer, claim=text, status="not attempted", verdict="not attempted", repro="-"))
    for c in out:
        if SHORT.get(c["id"]):
            c["short"] = SHORT[c["id"]]
        elif re.match(r"live\.pair\d+\.", c["id"]):
            p_, s_ = c["id"].split(".")[1:3]
            c["short"] = f"Demo {p_}: " + {"time": "time to done", "tool_wait": "tool-wait", "machine_seconds": "machine-seconds", "cost_per_use": "$, keel priced per use", "cost_whole": "$, keel priced as the whole machine"}.get(s_, s_)
    built = datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
    json.dump(dict(built=built, aliases=aliases, claims=out), open("claims/claims.json", "w"), indent=1)

    def code(s):
        return BT + s + BT
    L = [f"# keel claims (built {built} by {code('python3 claims/build.py')}; every number is read from the result file shown)", "",
         "ratio = baseline / keel (above 1 = keel faster or smaller). Verdict: win above 1.05, loss below 0.95, else even; info = context, no comparison.",
         f"Rerun one claim: {code('bash claims/run.sh <id>')}. Repro commands are listed below the table.", "",
         "| id | layer | claim | baseline | keel | unit | ratio | outputs equal | verdict | result file |",
         "|---|---|---|---|---|---|---|---|---|---|"]
    for c in out:
        if c["status"] != "measured":
            continue
        L.append("| " + " | ".join([
            c["id"], c["layer"], c["claim"].replace("|", "/"), fmt(c.get("baseline")), fmt(c.get("ours")), c.get("unit", "-").replace("|", "/"),
            "-" if c.get("ratio") is None else f"{c['ratio']:.2f}x", str(c.get("equal_outputs", "-")).replace("|", "/"),
            "**" + c["verdict"] + "**", code(c.get("result_file", "-"))]) + " |")
    L += ["", "## Pending (no result file yet) and not attempted", ""]
    for c in out:
        if c["status"] != "measured":
            L.append(f"- **{c['id']}** ({c['layer']}): {c.get('claim') or ''} {c.get('error', '')}".rstrip())
    L += ["", "## Repro commands (from the repo root)", ""]
    for c in out:
        if c.get("repro") and c["repro"] != "-":
            L.append(f"- {code(c['id'])}: {code(c['repro'])}" + (f" ({c['repro_cost']})" if c.get("repro_cost") else ""))
    open("claims/table.md", "w").write("\n".join(L) + "\n")
    import readme_blocks
    readme_blocks.render("README.md", out, built, SHORT, fmt, aliases)
    n = {}
    for c in out:
        n[c["verdict"]] = n.get(c["verdict"], 0) + 1
    print(json.dumps(n), "-> claims/claims.json, claims/table.md")


if __name__ == "__main__":
    main()
