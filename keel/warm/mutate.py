#!/usr/bin/env python3
"""Deterministic single-file mutants for the warm-tool correctness harness.
usage: python3 mutate.py <repo> <outdir> [n=40] [seed=7]
Writes <outdir>/<id>/delta.json ({relpath: new_content}) and meta.json ({file, kind, description, line}).
Kinds: flip-op (=== -> !==, && -> ||, < -> <=, + -> -), const (numeric literal +1), type (: number -> : string,
: boolean -> : number), ret (drop 'return ' value -> 'return undefined as any' is NOT used; we change return expr to
a literal of another type), import (rename an imported binding). Only non-test .ts/.tsx under packages/.
"""
import json, os, random, re, sys, hashlib

repo, out = sys.argv[1], sys.argv[2]
n = int(sys.argv[3]) if len(sys.argv) > 3 else 40
rnd = random.Random(int(sys.argv[4]) if len(sys.argv) > 4 else 7)

files = []
for root, dirs, fs in os.walk(os.path.join(repo, 'packages')):
    dirs[:] = [d for d in dirs if d not in ('node_modules', 'dist', 'tests', '__snapshots__', 'types')]
    for f in fs:
        if (f.endswith('.ts') or f.endswith('.tsx')) and not f.endswith('.d.ts') and '.test.' not in f:
            files.append(os.path.relpath(os.path.join(root, f), repo))
files.sort()

MUT = [
    ('flip-op', re.compile(r' === '), ' !== '),
    ('flip-op', re.compile(r' !== '), ' === '),
    ('flip-op', re.compile(r' && '), ' || '),
    ('flip-op', re.compile(r' < '), ' <= '),
    ('flip-op', re.compile(r' > '), ' >= '),
    ('flip-op', re.compile(r' \+ '), ' - '),
    ('const', re.compile(r'(?<=[ (\[,=:])(\d+)(?=[;,)\] ])'), None),
    ('type', re.compile(r': number\b'), ': string'),
    ('type', re.compile(r': boolean\b'), ': number'),
    ('type', re.compile(r': string\b'), ': number'),
]

def skip_line(l):
    s = l.strip()
    return s.startswith('//') or s.startswith('*') or s.startswith('/*') or 'import ' in s or '`' in s

made, seen = 0, set()
os.makedirs(out, exist_ok=True)
tries = 0
while made < n and tries < 20000:
    tries += 1
    rel = rnd.choice(files)
    kind, rx, rep = rnd.choice(MUT)
    src = open(os.path.join(repo, rel), encoding='utf8').read()
    lines = src.split('\n')
    cands = [(i, m) for i, l in enumerate(lines) if not skip_line(l) for m in rx.finditer(l)]
    if not cands:
        continue
    i, m = rnd.choice(cands)
    l = lines[i]
    new = str(int(m.group(1)) + 1) if kind == 'const' else rep
    nl = l[:m.start()] + new + l[m.end():]
    key = (rel, i, kind, nl)
    if key in seen:
        continue
    seen.add(key)
    lines2 = list(lines); lines2[i] = nl
    content = '\n'.join(lines2)
    mid = 'w%03d' % made
    d = os.path.join(out, mid); os.makedirs(d, exist_ok=True)
    json.dump({rel: content}, open(os.path.join(d, 'delta.json'), 'w'))
    json.dump({'id': mid, 'file': rel, 'kind': kind, 'line': i + 1, 'before': l.strip(), 'after': nl.strip(),
               'sha256': hashlib.sha256(content.encode()).hexdigest()}, open(os.path.join(d, 'meta.json'), 'w'), indent=1)
    made += 1
print('made', made, 'mutants from', len(files), 'files')
