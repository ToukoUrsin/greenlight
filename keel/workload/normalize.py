#!/usr/bin/env python3
"""normalize(tool, text): canonical form of a tool's stdout+stderr so outputs from
different executors (cold sandbox, warm clone, memo, rewrite) can be compared byte for byte.

Stable API (keel/workload owns it):
    normalize(tool: str, text: str) -> str
    tool_for_cmd(cmd: str) -> str      # "typecheck" | "test" | "lint" | "format" | "install" | "other"
CLI:  python3 normalize.py <tool|auto> [cmd...] < raw.txt  > normalised.txt

What is removed or rewritten (never anything that carries a verdict):
  - ANSI escapes, carriage-return progress redraws, trailing spaces, blank-line runs
  - durations and clock times (12ms, 1.3s, "Duration ...", "Start at ...", "Done in ...")
  - absolute paths up to the repo root -> <ROOT> (any checkout location, /tmp dirs -> <TMP>)
  - vitest: per-file result lines and FAIL blocks are sorted (workers finish in any order); console output
    blocks ("stdout | file > test", "stderr | ...") are dropped; "slow test" lines (a passing test listed
    with its time, only when over the threshold) are dropped
  - pnpm: progress lines, postinstall chatter
Checked: two cold runs of each heavy call on the base commit normalise to identical text (workload/cold.md).
  - pnpm: progress lines
"""
import re
import sys

ANSI = re.compile(r"\x1b\[[0-9;?]*[ -/]*[@-~]|\x1b\][^\x07]*\x07|\x1b[()][A-Z0-9]")
# repo-root prefix: anything absolute followed by a known top-level dir of the repo
ROOT_DIRS = r"(?:packages|excalidraw-app|examples|node_modules|scripts|public|dev-docs|firebase-project|setupTests\.ts|vitest\.config\.mts|tsconfig\.json|package\.json)"
# The regex this replaces:  ROOT_RE = (?:file://)?/(?:SEG/)*?(?=ROOT_DIRS(?:[/\s:'")\],]|$))  with SEG = [^\s:'"()\[\]<>,]+ .
# SEG may contain "/", so a long slash-heavy token that does not match backtracked exponentially (hung warm/rw on m045, m054,
# m059, m101 outputs). Same matches in linear time: a lazy loop over SEG/ tries 0 segments, then 1 segment longest-first, and
# every end reachable with k>=2 segments is reachable with one, so a match is either "/" + lookahead, or "/" + the LAST "/"
# of the same token run that is followed by the lookahead. Proof: python3 workload/normalize_check.py.
ROOT_RE = re.compile(r"(?:file://)?/(?:[^\s:'\"()\[\]<>,]+/)*?(?=" + ROOT_DIRS + r"(?:[/\s:'\")\],]|$))")  # reference only
_RUN = re.compile(r"[^\s:'\"()\[\]<>,]+")
_LA = re.compile(ROOT_DIRS + r"(?:[/\s:'\")\],]|$)")


class _Root:
    pattern = ROOT_RE.pattern

    def sub(self, repl, text):
        n = len(text)
        la = lambda i: i <= n and _LA.match(text, i) is not None
        run_end = [0] * (n + 1)      # for a position inside a token run: end of that run
        last_good = {}               # run start -> last "/" in the run followed by the lookahead
        run_of = [-1] * (n + 1)
        for m in _RUN.finditer(text):
            s, e = m.span()
            g = -1
            for q in range(e - 1, s - 1, -1):
                if text[q] == "/" and la(q + 1):
                    g = q
                    break
            last_good[s] = g
            for k in range(s, e):
                run_of[k] = s
                run_end[k] = e
        def at_slash(p):  # end of a match whose "/" is at p, or -1
            if p >= n or text[p] != "/":
                return -1
            if la(p + 1):
                return p + 1
            if p + 1 < n and run_of[p + 1] == run_of[p] and run_of[p] >= 0:
                g = last_good[run_of[p]]
                if g >= p + 2:
                    return g + 1
            return -1
        out, i, last = [], 0, 0
        while i < n:
            e = -1
            if text.startswith("file://", i):
                e = at_slash(i + 7)
            if e < 0:
                e = at_slash(i)
            if e >= 0:
                out.append(text[last:i]); out.append(repl); last = i = e
            else:
                i += 1
        out.append(text[last:])
        return "".join(out)


ROOT = _Root()
TMP = re.compile(r"/tmp/[^\s:'\"()]+")
DUR = re.compile(r"(?<![\w.])\d+(?:\.\d+)?\s?(?:ms|s|m|µs|us)\b")
CLOCK = re.compile(r"\b\d{1,2}:\d{2}:\d{2}(?:\.\d+)?\b")
VITEST_FILE_LINE = re.compile(r"^\s*(?:✓|❯|×|↓|✗|√|FAIL|PASS)\s+\S+\.(?:test|spec)\.[tj]sx?\b")


RUNNER = re.compile(r"^\s*\(*\s*(?:(?:timeout\s+\S+|env(?:\s+\w+=\S+)*|\w+=\S+|time|exec|cd\s+\S+\s*&&)\s+)*(?:\S*/)?(pnpm|npx|npm|yarn|node|tsc|eslint|vitest|prettier)\b")


def tool_for_cmd(cmd: str) -> str:
    """Class of the heaviest tool a shell line runs; only segments that start with a JS runner count
    (so `grep lint package.json` is "other")."""
    segs = [s for s in re.split(r"&&|\|\||;|\||\n", cmd) if RUNNER.match(s)]
    c = " ".join(" ".join(segs).split())
    if not c:
        return "other"
    if re.search(r"test:typecheck|\btsc\b", c):
        return "typecheck"
    if re.search(r"test:code|\beslint\b|\blint\b", c):
        return "lint"
    if re.search(r"test:other|\bprettier\b|\bformat\b", c):
        return "format"
    if re.search(r"test:app|\bvitest\b|pnpm (run )?test\b|\btest:", c):
        return "test"
    if re.search(r"\b(pnpm|npm|yarn) (i|install|add)\b", c):
        return "install"
    return "other"


def _common(text: str) -> str:
    text = ANSI.sub("", text)
    # keep only the final redraw of carriage-return progress lines
    text = "\n".join(l.rsplit("\r", 1)[-1] for l in text.replace("\r\n", "\n").split("\n"))
    text = ROOT.sub("<ROOT>/", text)
    text = TMP.sub("<TMP>", text)
    text = CLOCK.sub("<T>", text)
    text = DUR.sub("<D>", text)
    return text


def _vitest(text: str) -> str:
    out = []
    lines = text.split("\n")
    drop = re.compile(r"^\s*(Duration|Start at|Test Files|Tests)\s|^\s*RUN\s+v|^\s*(Note:|JSDOM|<ROOT>/\s*$)")
    keep = []
    for l in lines:
        if re.match(r"^\s*(Duration|Start at)\s", l):
            continue
        # vitest lists a passing test on its own line only when it was slow (timing dependent): drop those
        if re.match(r"^\s{3,}(✓|√) .*<D>\s*$", l):
            continue
        keep.append(l)
    lines = keep
    # 0) console output blocks ("stdout | file > test" / "stderr | ..." up to a blank line) arrive in
    #    worker order: lift them out, sort them, append them after everything else
    rest, blocks, cur = [], [], None
    for l in lines:
        if re.match(r"^(stdout|stderr) \| \S", l):
            cur = [l]; blocks.append(cur)
        elif cur is not None:
            # a block ends at the next structural vitest line (a stack trace inside may hold blank lines)
            if VITEST_FILE_LINE.match(l) or re.match(r"^\s*(⎯|Test Files|Tests |JSON report|RUN |FAIL |Snapshots )", l):
                cur = None
                rest.append(l)
            elif l.strip() != "":
                cur.append(l)
        else:
            rest.append(l)
    lines = rest
    # console output of tests carries no verdict and is not even deterministic (history.test.tsx
    # "image insertion" logs an Image cache error in some runs only), so it is dropped
    tail_blocks = []
    # 1) sort the per-file summary lines (one contiguous run at a time)
    i = 0
    while i < len(lines):
        if VITEST_FILE_LINE.match(lines[i]):
            j = i
            block = []
            while j < len(lines) and (VITEST_FILE_LINE.match(lines[j]) or (block and lines[j].startswith("   ") and not lines[j].strip() == "")):
                if VITEST_FILE_LINE.match(lines[j]):
                    block.append([lines[j]])
                else:
                    block[-1].append(lines[j])
                j += 1
            block.sort(key=lambda b: b[0].strip())
            for b in block:
                out.extend(b)
            i = j
        else:
            out.append(lines[i])
            i += 1
    text = "\n".join(out)
    # 2) sort FAIL detail blocks under the "Failed Tests" separator
    m = re.search(r"(⎯+ Failed Tests? \d+ ⎯+\n)", text)
    if m:
        head, rest = text[: m.end()], text[m.end():]
        tail = ""
        t = re.search(r"\n(?=⎯+\[\d+/\d+\]⎯*\n?\s*$)|\n(?=\s*Test Files )", rest)
        parts = re.split(r"(?m)^(?= FAIL )", rest)
        pre, blocks = parts[0], parts[1:]
        if blocks:
            # last block may carry the trailing summary; split it off at "Test Files"
            last = blocks[-1]
            k = last.find("\n Test Files ")
            if k >= 0:
                blocks[-1], tail = last[: k + 1], last[k + 1:]
            blocks = [re.sub(r"⎯+\[\d+/\d+\]⎯+\n*$", "", b).rstrip("\n") + "\n" for b in blocks]
            blocks.sort()
            text = head + pre + "\n".join(blocks) + "\n" + tail
    return text + "\n".join(tail_blocks)


def _pnpm(text: str) -> str:
    lines = [l for l in text.split("\n") if not re.match(r"^\s*(Progress: resolved|Packages: [+-]|[+-]+\s*$|Done in |Already up to date|\S*node_modules/\S+ (postinstall|install|preinstall)(:|\$| ))", l)]
    return "\n".join(lines)


def normalize(tool: str, text) -> str:
    if isinstance(text, bytes):
        text = text.decode("utf-8", "replace")
    text = _common(text)
    if tool == "test":
        text = _vitest(text)
    if tool == "install":
        text = _pnpm(text)
    lines = [l.rstrip() for l in text.split("\n")]
    text = "\n".join(lines)
    text = re.sub(r"\n{3,}", "\n\n", text).strip("\n")
    return text + "\n" if text else ""


def selfcheck(budget_s=2.0):
    """python3 normalize.py --selfcheck : pathological inputs (long slash-heavy tokens that made the old ROOT regex backtrack
    exponentially) plus fixed cases must normalise correctly within budget_s seconds in total."""
    import signal, time
    cases = [
        ("other", "at /home/user/ws/abc/excalidraw/packages/element/src/a.ts:3:1\n", "at <ROOT>/packages/element/src/a.ts:<T>\n".replace("<T>", "3:1")),
        ("other", "file:///tmp/x/y/node_modules/vitest/dist/index.js\n", "<ROOT>/node_modules/vitest/dist/index.js\n"),
        ("other", "wrote /tmp/vt.log\n", "wrote <TMP>\n"),
        ("other", "/work/ws/0123456789ab/excalidraw/excalidraw-app/App.tsx(12,3): error\n", "<ROOT>/excalidraw-app/App.tsx(12,3): error\n"),
    ]
    patho = ["/" + "/".join("seg%d" % i for i in range(3000)) + ":x",            # no repo dir anywhere: old regex never returned
             ("/a" * 20000) + "/packages/x.ts",
             "x " + "/" * 50000,
             "/" + "a/" * 5000 + "b" + " " + "/c/" * 5000]
    def boom(*_):
        raise TimeoutError("normalize.py selfcheck exceeded %.1f s" % budget_s)
    old = signal.signal(signal.SIGALRM, boom)
    signal.setitimer(signal.ITIMER_REAL, budget_s)
    t = time.time()
    try:
        for tool, inp, want in cases:
            got = normalize(tool, inp)
            assert got == want, (inp, got, want)
        for p in patho:
            for tool in ("test", "other"):
                normalize(tool, p)
    finally:
        signal.setitimer(signal.ITIMER_REAL, 0)
        signal.signal(signal.SIGALRM, old)
    return time.time() - t


if __name__ == "__main__":
    if sys.argv[1:2] == ["--selfcheck"]:
        print("normalize selfcheck ok in %.3f s" % selfcheck())
        sys.exit(0)
    tool = sys.argv[1] if len(sys.argv) > 1 else "auto"
    if tool == "auto":
        tool = tool_for_cmd(" ".join(sys.argv[2:]))
    sys.stdout.write(normalize(tool, sys.stdin.buffer.read()))
