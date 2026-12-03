#!/usr/bin/env python3
"""What do agents actually ask the heavy tools for? Normalised command shapes of heavy exec calls.
  python3 workload/shapes.py [trace glob]   -> markdown tables (also used by summary.py)
A command line is split on ; && || & and newlines into steps; a step that runs vitest / tsc / eslint / prettier /
pnpm install is a heavy step. Its shape = tool[scope] via launcher + flags + what the output is piped into:
  scope   vitest: full | 1 file | N files | dir (package dir) ; +t (-t name filter) ; +u (update snapshots)
          eslint/prettier: all (".") | N files ; tsc: project
  pipe    | tail | head | grep | sed(ansi) | sort/uniq | wc ; ">file" when written to a file"""
import collections, glob, json, os, re, shlex, sys

HERE = os.path.dirname(os.path.abspath(__file__))
BT = chr(96)
TOOL = [("vitest", r"\bvitest\b|\btest:app\b|\btest:update\b|\bpnpm (run )?test\b(?![:\w])|\byarn test\b|\btest:coverage\b"),
        ("tsc", r"\btsc\b|\btest:typecheck\b"), ("eslint", r"\beslint\b|\btest:code\b"), ("prettier", r"\bprettier\b|\btest:other\b"),
        ("install", r"\b(pnpm|npm|yarn) (install|i)\b")]


def launcher(s):
    for k, p in [("pnpm script", r"\bpnpm (run )?test(:\w+)?\b|\byarn test"), ("pnpm exec", r"\bpnpm exec\b"), ("npx", r"\bnpx\b"),
                 ("node_modules/.bin", r"node_modules/\.bin/"), ("pnpm <bin>", r"\bpnpm (vitest|tsc|eslint|prettier)\b"), ("node <path>", r"\bnode \S*(vitest|tsc|eslint)")]:
        if re.search(p, s):
            return k
    return "pnpm" if re.search(r"\bpnpm\b", s) else "bare"


def split_steps(cmd):
    return [x.strip() for x in re.split(r"\s*(?:;|&&|\|\||\n|(?<![>&|])&(?![>&]))\s*", cmd) if x.strip()]


def step_shape(step):
    parts = [p.strip() for p in re.split(r"(?<!\|)\|(?!\|)", step)]
    head, tail = parts[0], parts[1:]
    tool = next((t for t, p in TOOL if re.search(p, head)), None)
    if tool is None or re.match(r"^(cat|grep|sed|ls|echo|head|tail|which|rg|find|python3?)\b", head.lstrip("( ")):
        return None
    head_ = re.sub(r"^\(?\s*(cd \S+\s*)?", "", head)
    head_ = re.sub(r"\btimeout\s+\d+\s*", "", head_)
    first = re.sub(r"^(env\s+)?(\w+=\S*\s+)*", "", head_.strip()).split(" ")[0]
    if not re.match(r"^(npx|pnpm|yarn|npm|node|\.?/?node_modules/\.bin/\w+|vitest|tsc|eslint|prettier)$", first):
        return None  # mentions a tool name but does not run it (readlink, import lines of heredocs, sed on a log...)
    try:
        toks = shlex.split(re.sub(r"[()]", " ", head_.replace("2>&1", " ")))
    except ValueError:
        toks = head_.split()
    files = [t for t in toks if re.search(r"(^|/)(packages|excalidraw-app|src|tests?)(/|$)|\.(t|j)sx?$", t) and not t.startswith("-") and not t.startswith("/tmp")]
    flags = []
    if tool == "vitest":
        isfile = [bool(re.search(r"\.\w+$", f)) for f in files]
        scope = "full" if not files else ("dir" if not any(isfile) else ("1 file" if len(files) == 1 else f"{len(files) if len(files) < 5 else '5+'} files"))
        if re.search(r"(^|\s)(-t|--testNamePattern)\b", head):
            scope += " +t"
        if re.search(r"\s-u\b|--update|test:update", head):
            scope += " +u"
        for f, p in [("dot", r"--reporter[= ]dot"), ("json", r"--reporter[= ]json"), ("verbose", r"--reporter[= ]verbose"), ("coverage", r"--coverage|test:coverage"),
                     ("bail", r"--bail")]:
            if re.search(p, head):
                flags.append(f)
    elif tool in ("eslint", "prettier"):
        scope = "all" if (not files or re.search(r"\s\.(\s|$)", head) or "test:code" in head or "test:other" in head) else (f"{len(files)} files" if len(files) > 1 else "1 file")
    elif tool == "tsc":
        scope = "project"
    else:
        scope = "frozen" if "frozen" in head else "plain"
    pipe = []
    for t in tail:
        w = t.split()[0] if t.split() else ""
        if w == "sed" and "x1b" in t:
            pipe.append("sed(ansi)")
        elif w in ("tail", "head", "grep", "egrep", "sort", "uniq", "wc", "sed", "awk", "cut", "tee", "cat", "less"):
            pipe.append(w)
        else:
            pipe.append("other")
    redir = bool(re.search(r"(^|[^2&])>\s*[/\w]", head.replace("2>&1", "")))
    shape = f"{tool}[{scope}]" + (" " + ",".join(flags) if flags else "") + f" via {launcher(head)}" + (" >file" if redir else "") + "".join(" | " + p for p in pipe)
    return tool, scope, pipe, shape, redir


def collect(paths):
    shapes, scopes, pipes, nsteps, ms = collections.Counter(), collections.Counter(), collections.Counter(), collections.Counter(), collections.Counter()
    for p in paths:
        for l in open(p):
            r = json.loads(l)
            if r["kind"] != "exec":
                continue
            for st in split_steps(r["cmd"]):
                s = step_shape(st)
                if not s:
                    continue
                tool, scope, pipe, shape, redir = s
                shapes[shape] += 1
                ms[shape] += r.get("ms", 0)
                scopes[(tool, scope)] += 1
                pipes[(tool, pipe[0] if pipe else (">file" if redir else "none"))] += 1
                nsteps[tool] += 1
    return shapes, scopes, pipes, nsteps, ms


def markdown(paths, top=30):
    shapes, scopes, pipes, nsteps, ms = collect(paths)
    L = [f"Heavy steps in {len(paths)} traces: " + ", ".join(f"{t} {n}" for t, n in nsteps.most_common()) + " (one command line with a && b counts both steps).\n",
         "### What scope they ask for\n", "| tool | scope | steps | share of tool |", "|---|---|---|---|"]
    for (t, s), n in sorted(scopes.items(), key=lambda x: (-nsteps[x[0][0]], -x[1])):
        L.append(f"| {t} | {s} | {n} | {100 * n / nsteps[t]:.0f}% |")
    L += ["\n### What the output goes into (first pipe stage)\n", "| tool | output into | steps | share of tool |", "|---|---|---|---|"]
    for (t, s), n in sorted(pipes.items(), key=lambda x: (-nsteps[x[0][0]], -x[1])):
        L.append(f"| {t} | {s} | {n} | {100 * n / nsteps[t]:.0f}% |")
    L += [f"\n### Top {top} normalised heavy command shapes\n", "| # | shape | steps | summed ms of the calls holding it |", "|---|---|---|---|"]
    for i, (s, n) in enumerate(shapes.most_common(top), 1):
        L.append(f"| {i} | {BT}{s}{BT} | {n} | {ms[s]} |")
    L.append(f"\n{len(shapes)} distinct shapes in total. Launchers: pnpm script = pnpm test:app/test:typecheck/test:code/test:update; pnpm <bin> = pnpm vitest/tsc.")
    return "\n".join(L)


if __name__ == "__main__":
    print(markdown(sorted(glob.glob(sys.argv[1] if len(sys.argv) > 1 else f"{HERE}/traces/*.jsonl"))))
