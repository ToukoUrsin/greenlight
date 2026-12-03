#!/usr/bin/env python3
"""Every lint STEP agents typed, cut verbatim out of the command lines of a trace set.
  python3 rewrite/lint_steps.py [traces dir] > steps.json   -> [{"step","n","cmds","launcher","args"}]
A command line is split into steps like workload/shapes.py does (; && || & newline); a step whose head runs eslint or
pnpm test:code is a lint step. Unbalanced '(' / ')' left by the split are dropped; pipes and redirects stay."""
import collections, glob, json, os, re, shlex, sys
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "workload"))
import shapes
d = sys.argv[1] if len(sys.argv) > 1 else "/home/ubuntu/work/keel/workload/traces-good-plus"
steps = collections.Counter(); ncmd = 0; exact = 0; cmds = set()
for p in sorted(glob.glob(d + "/*.jsonl")):
    for l in open(p):
        r = json.loads(l)
        if r.get("kind") != "exec":
            continue
        hit = False
        for st in shapes.split_steps(r["cmd"]):
            s = shapes.step_shape(st)
            if not s or s[0] != "eslint":
                continue
            st = st.strip()
            while st.count("(") > st.count(")") and st.startswith("("):
                st = st[1:].strip()
            while st.count(")") > st.count("(") and st.endswith(")"):
                st = st[:-1].strip()
            if st.count("(") != st.count(")"):
                continue
            steps[st] += 1; hit = True
        if hit:
            ncmd += 1; cmds.add(r["cmd"]); exact += r["cmd"].strip() == "pnpm test:code"
out = []
for st, n in steps.most_common():
    head = re.split(r"(?<!\|)\|(?!\|)", st)[0]
    head = re.sub(r"^\(?\s*", "", head); head = re.sub(r"\btimeout\s+\d+\s*", "", head)
    try: toks = shlex.split(re.sub(r"\d?>\s*\S+", " ", head.replace("2>&1", " ")).replace(")", " "))
    except ValueError: toks = head.split()
    if "test:code" in head: launcher, args = "pnpm test:code", ["--max-warnings=0", "--ext", ".js,.ts,.tsx", "."] + toks[toks.index("test:code") + 1:]
    else:
        i = next(i for i, t in enumerate(toks) if t.endswith("eslint")); launcher, args = " ".join(toks[:i + 1]), toks[i + 1:]
    out.append(dict(step=st, n=n, launcher=launcher, args=args))
json.dump(dict(traces=d, lint_command_lines=ncmd, distinct_command_lines=len(cmds), command_lines_exactly_pnpm_test_code=exact,
               lint_steps=sum(steps.values()), distinct_steps=len(out), steps=out), sys.stdout, indent=1)
