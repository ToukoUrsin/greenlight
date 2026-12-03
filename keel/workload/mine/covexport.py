#!/usr/bin/env python3
"""~/cov (covmap.sh output) -> covmap.jsonl.gz: one line per test file
{"test": "packages/x/tests/y.test.ts", "exit": 0, "files": {"packages/x/src/z.ts": [[start, end], ...]}}
line ranges (1-based, inclusive) = union of the lines of statements executed at least once by that test file alone."""
import gzip, json, os, sys
COV, ROOT = os.path.expanduser(os.environ.get("COV", "~/cov")), os.environ.get("COVROOT", "/home/user/excalidraw/")
out = gzip.open(sys.argv[1], "wt")
for l in open(f"{COV}/index.tsv"):
    n, test, ex = l.rstrip("\n").split("\t")
    p = f"{COV}/{n}/coverage-final.json"
    files = {}
    if os.path.exists(p):
        for path, fc in json.load(open(p)).items():
            lines = set()
            for sid, cnt in fc["s"].items():
                if cnt > 0:
                    st = fc["statementMap"][sid]
                    lines.update(range(st["start"]["line"], st["end"]["line"] + 1))
            if not lines:
                continue
            rng, ls = [], sorted(lines)
            for x in ls:
                if rng and x == rng[-1][1] + 1:
                    rng[-1][1] = x
                else:
                    rng.append([x, x])
            files[path.replace(ROOT, "")] = rng
    out.write(json.dumps({"test": test, "exit": int(ex), "files": files}, sort_keys=True) + "\n")
out.close()
