#!/usr/bin/env python3
"""Mutant miner. Runs on a Boat sandbox with ~/excalidraw (base commit, pnpm install done) and
~/cov (per-test-file coverage from covmap.sh). Injects single-site bugs into covered lines of
packages/** sources, keeps a mutant when (1) at least one of the tests that execute that line
fails and (2) `tsc` (pnpm test:typecheck) still passes.

  python3 mutate.py --workers 6 --target 130 --per-file 1 --seed 1
Writes ~/mut/kept/<n>.json (one per kept mutant) and ~/mut/log.tsv (every candidate + verdict).
Resumable: candidates already in log.tsv are skipped.
"""
import argparse, glob, json, os, random, re, shutil, subprocess, threading, time, hashlib, collections

HOME = os.path.expanduser("~")
BASE = f"{HOME}/excalidraw"
OUT = f"{HOME}/mut"

OPS = [
    ("eq-flip", r" === ", " !== "), ("eq-flip", r" !== ", " === "),
    ("eq-flip", r" == ", " != "), ("eq-flip", r" != ", " == "),
    ("rel-boundary", r" < ", " <= "), ("rel-boundary", r" <= ", " < "),
    ("rel-boundary", r" > ", " >= "), ("rel-boundary", r" >= ", " > "),
    ("rel-flip", r" < ", " > "), ("rel-flip", r" > ", " < "),
    ("logic-flip", r" && ", " || "), ("logic-flip", r" \|\| ", " && "),
    ("arith-flip", r" \+ ", " - "), ("arith-flip", r" - ", " + "),
    ("arith-flip", r" \* ", " / "), ("arith-flip", r" / ", " * "),
    ("math-swap", r"Math\.min\(", "Math.max("), ("math-swap", r"Math\.max\(", "Math.min("),
    ("math-swap", r"Math\.floor\(", "Math.ceil("), ("math-swap", r"Math\.ceil\(", "Math.floor("),
    ("wrong-return", r"return true\b", "return false"), ("wrong-return", r"return false\b", "return true"),
    ("off-by-one", r" - 1\b", ""), ("off-by-one", r" \+ 1\b", ""), ("off-by-one", r"\[0\]", "[1]"),
    ("off-by-one", r"\.length\b(?! - 1)", ".length - 1"),
    ("negation-removed", r"\(!(?=[\w.]+\))", "("),
    ("wrong-constant", r"(?<![\w.\[])([2-9]|[1-9]\d+)(?![\w.\]])", None),
    ("swapped-args", r"(\b[a-zA-Z_][\w.]*)\(([\w.]+), ([\w.]+)\)", None),
]
GUARD = re.compile(r"^\s*if \(.*\)\s*(return\b.*|continue|break);\s*$")
SKIP = re.compile(r"^\s*(import |export \* |export type |type |interface |//|\*|/\*)|console\.|throw new|`|^\s*\}?\s*from ")


def sh(cmd, cwd, timeout=600):
    t = time.time()
    p = subprocess.run(cmd, cwd=cwd, shell=True, capture_output=True, text=True, timeout=timeout)
    return p.returncode, p.stdout + p.stderr, time.time() - t


def load_cov():
    idx = [l.rstrip("\n").split("\t") for l in open(f"{HOME}/cov/index.tsv") if l.strip()]
    lines = collections.defaultdict(lambda: collections.defaultdict(set))  # file -> line -> {testfile}
    breadth = {}
    for n, tf, ex in idx:
        p = f"{HOME}/cov/{n}/coverage-final.json"
        if not os.path.exists(p):
            continue
        d = json.load(open(p))
        breadth[tf] = len(d)
        for path, fc in d.items():
            rel = os.path.relpath(path, BASE)
            if not rel.startswith("packages/") or ".test." in rel or "/tests/" in rel or "__tests__" in rel:
                continue
            for sid, cnt in fc["s"].items():
                if cnt > 0:
                    lines[rel][fc["statementMap"][sid]["start"]["line"]].add(tf)
    return lines, breadth


def candidates(rel, covered):
    src = open(f"{BASE}/{rel}").read().split("\n")
    out = []
    for ln in sorted(covered):
        i = ln - 1
        if i >= len(src):
            continue
        line = src[i]
        if SKIP.search(line) or len(line) > 160:
            continue
        code = line.split(" // ")[0]
        if GUARD.match(line):
            out.append((ln, "removed-guard", line, None))
        for op, pat, rep in OPS:
            for m in re.finditer(pat, code):
                pre = code[: m.start()]
                if pre.count('"') % 2 or pre.count("'") % 2:
                    continue
                if op == "wrong-constant":
                    v = int(m.group(1)); new = str(v + 1 if v < 10 else v * 2)
                elif op == "swapped-args":
                    if m.group(1) in ("if", "while", "for", "switch", "return", "function") or m.group(2) == m.group(3):
                        continue
                    new = f"{m.group(1)}({m.group(3)}, {m.group(2)})"
                else:
                    new = rep
                if op in ("rel-flip", "rel-boundary") and re.search(r"<\w|\w>|=>", code[m.start()-1:m.end()+1]):
                    continue
                newline = code[: m.start()] + new + code[m.end():] + line[len(code):]
                if newline != line:
                    out.append((ln, op, line, newline))
    return out


def worker_setup(k):
    w = f"{HOME}/w{k}"
    if not os.path.exists(w):
        subprocess.run(f"cp -al {BASE} {w} && rm -rf {w}/node_modules/.vite {w}/node_modules/.vitest {w}/node_modules/.cache", shell=True, check=True)
    return w


def evaluate(w, rel, ln, op, orig, newline, tests):
    path = f"{w}/{rel}"
    original = open(path).read()
    lines = original.split("\n")
    assert lines[ln - 1] == orig
    if newline is None:
        del lines[ln - 1]
    else:
        lines[ln - 1] = newline
    mutated = "\n".join(lines)
    tmp = path + ".mut.tmp"
    open(tmp, "w").write(mutated); os.replace(tmp, path)
    res = {"verdict": "survived"}
    try:
        jf = f"/tmp/vt-{os.path.basename(w)}.json"
        if os.path.exists(jf):
            os.remove(jf)
        ex, out, tt = sh(f"timeout 300 pnpm vitest run {' '.join(tests)} --reporter=json --outputFile={jf} --pool=forks --minWorkers=1 --maxWorkers=3", w, 400)
        failing = []
        if os.path.exists(jf):
            d = json.load(open(jf))
            for r in d["testResults"]:
                tf = os.path.relpath(r["name"], w)
                for a in r["assertionResults"]:
                    if a["status"] == "failed":
                        failing.append(f"{tf} > {a['fullName']}")
                if r.get("status") == "failed" and not any(a["status"] == "failed" for a in r["assertionResults"]):
                    failing.append(f"{tf} > (suite failed to load)")
        res.update(test_exit=ex, test_s=round(tt, 1), failing=failing)
        if ex == 0 or not failing:
            return res, None
        ex2, out2, t2 = sh("timeout 300 pnpm test:typecheck", w, 400)
        res.update(tsc_exit=ex2, tsc_s=round(t2, 1))
        if ex2 != 0:
            res["verdict"] = "type-error"
            return res, None
        res["verdict"] = "kept"
        return res, mutated
    finally:
        tmp = path + ".orig.tmp"
        open(tmp, "w").write(original); os.replace(tmp, path)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--workers", type=int, default=6)
    ap.add_argument("--target", type=int, default=130)
    ap.add_argument("--per-file", type=int, default=1)
    ap.add_argument("--tries-per-file", type=int, default=4)
    ap.add_argument("--max-tests", type=int, default=8)
    ap.add_argument("--seed", type=int, default=1)
    a = ap.parse_args()
    os.makedirs(f"{OUT}/kept", exist_ok=True)
    rnd = random.Random(a.seed)
    lines, breadth = load_cov()
    done = set()
    if os.path.exists(f"{OUT}/log.tsv"):
        for l in open(f"{OUT}/log.tsv"):
            p = l.split("\t")
            done.add((p[0], int(p[1]), p[2], p[3]))
    kept_per_file = collections.Counter(json.load(open(f))["file"] for f in glob.glob(f"{OUT}/kept/*.json"))
    tries = collections.Counter(k[0] for k in done)
    queues = {}
    for rel, cov in lines.items():
        cs = candidates(rel, cov)
        rnd.shuffle(cs)
        # spread operators: interleave by op
        byop = collections.defaultdict(list)
        for c in cs:
            byop[c[1]].append(c)
        order = []
        while any(byop.values()):
            for op in list(byop):
                if byop[op]:
                    order.append(byop[op].pop())
        queues[rel] = [c for c in order if (rel, c[0], c[1], hashlib.sha1((c[3] or "").encode()).hexdigest()[:8]) not in done]
    files = [f for f in queues if queues[f]]
    rnd.shuffle(files)
    print(f"files with candidates: {len(files)}, total candidates: {sum(len(q) for q in queues.values())}", flush=True)
    lock = threading.Lock()
    state = {"kept": len(glob.glob(f"{OUT}/kept/*.json"))}

    def next_job():
        with lock:
            if state["kept"] >= a.target:
                return None
            for rel in list(files):
                if kept_per_file[rel] >= a.per_file or tries[rel] >= a.tries_per_file or not queues[rel]:
                    files.remove(rel)
                    continue
                files.remove(rel); files.append(rel)  # round robin
                tries[rel] += 1
                return rel, queues[rel].pop(0)
            return None

    def run(k):
        w = worker_setup(k)
        while True:
            job = next_job()
            if not job:
                return
            rel, (ln, op, orig, newline) = job
            tests = sorted(lines[rel][ln], key=lambda t: (breadth.get(t, 999), t))[: a.max_tests]
            try:
                res, mutated = evaluate(w, rel, ln, op, orig, newline, tests)
            except Exception as e:
                res, mutated = {"verdict": f"error:{type(e).__name__}"}, None
            h = hashlib.sha1((newline or "").encode()).hexdigest()[:8]
            with lock:
                open(f"{OUT}/log.tsv", "a").write(f"{rel}\t{ln}\t{op}\t{h}\t{res['verdict']}\t{res.get('test_s','')}\t{res.get('tsc_s','')}\t{len(res.get('failing',[]))}\n")
                if mutated is not None and state["kept"] < a.target and kept_per_file[rel] < a.per_file:
                    state["kept"] += 1
                    kept_per_file[rel] += 1
                    n = len(glob.glob(f"{OUT}/kept/*.json")) + 1
                    json.dump({"file": rel, "line": ln, "op": op, "orig": orig, "new": newline, "tests_run": tests,
                               "failing_tests": res["failing"], "test_s": res["test_s"], "tsc_s": res["tsc_s"],
                               "content": mutated}, open(f"{OUT}/kept/{n:04d}.json", "w"))
                    print(f"kept {state['kept']}: {rel}:{ln} {op} fails={len(res['failing'])}", flush=True)

    ts = [threading.Thread(target=run, args=(k,)) for k in range(a.workers)]
    [t.start() for t in ts]
    [t.join() for t in ts]
    print("done", state, flush=True)


if __name__ == "__main__":
    main()
