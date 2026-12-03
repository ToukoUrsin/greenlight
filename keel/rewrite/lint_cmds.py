#!/usr/bin/env python3
"""Every lint invocation in a trace set: python3 rewrite/lint_cmds.py [traces dir] -> JSON lines {cmd, n, sessions}."""
import collections, glob, json, os, re, sys
d = sys.argv[1] if len(sys.argv) > 1 else "/home/ubuntu/work/keel/workload/traces-good-plus"
LINT = re.compile(r"\beslint\b|\btest:code\b")
c = collections.Counter(); ms = collections.Counter(); ss = collections.defaultdict(set)
for p in sorted(glob.glob(d + "/*.jsonl")):
    for l in open(p):
        r = json.loads(l)
        if r.get("kind") != "exec" or not LINT.search(r["cmd"]):
            continue
        c[r["cmd"]] += 1; ms[r["cmd"]] += r.get("ms", 0); ss[r["cmd"]].add(os.path.basename(p)[:-6])
for cmd, n in c.most_common():
    print(json.dumps({"n": n, "ms": ms[cmd], "sessions": sorted(ss[cmd])[:4], "cmd": cmd}))
