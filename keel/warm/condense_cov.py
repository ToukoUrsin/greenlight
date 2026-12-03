#!/usr/bin/env python3
"""Condense per-test-file v8 coverage (covmap.sh output) into warm/covmap.json:
 exec[test][src] = sorted executed lines (statement count > 0), stmts[src] = lines that carry any statement,
 loaded[test] = source files the test loaded (any entry in its coverage). Paths relative to the repo."""
import json, os, sys
repo = os.path.realpath(sys.argv[1] if len(sys.argv) > 1 else os.path.expanduser('~/excalidraw'))
cov = os.path.expanduser(sys.argv[2] if len(sys.argv) > 2 else '~/cov')
out = sys.argv[3] if len(sys.argv) > 3 else os.path.expanduser('~/warm/covmap.json')
ex, stm, bad = {}, {}, []
for line in open(os.path.join(cov, 'index.tsv')):
    n, tf, code = line.rstrip('\n').split('\t')
    p = os.path.join(cov, n, 'coverage-final.json')
    if code != '0' or not os.path.exists(p):
        bad.append([tf, code]); continue
    d = json.load(open(p)); m = {}
    for absf, fc in d.items():
        rel = os.path.relpath(absf, repo)
        lines_all = stm.setdefault(rel, set()); lines_ex = set()
        for sid, loc in fc['statementMap'].items():
            a, b = loc['start']['line'], loc['end']['line']
            for l in range(a, b + 1):
                lines_all.add(l)
                if fc['s'].get(sid, 0) > 0: lines_ex.add(l)
        m[rel] = sorted(lines_ex)
    ex[tf] = m
res = dict(repo=repo, exec=ex, stmts={k: sorted(v) for k, v in stm.items()}, failed=bad)
json.dump(res, open(out, 'w'))
print(json.dumps(dict(tests=len(ex), srcs=len(stm), failed=bad, bytes=os.path.getsize(out))))
