#!/usr/bin/env python3
"""gen/mutate.py REPO OUTDIR [N=40] [SEED=7]: language-light mutants for a Python repo (same idea as workload/mine/mutate.py).
Picks lines in REPO/pydantic/**/*.py (not v1/, deprecated/), applies one textual operator flip, keeps it if it still parses.
Writes OUTDIR/mNN.json = {"id","file","line","before","after","sha_mut","sha_base"} and OUTDIR/blobs/<sha>."""
import ast, hashlib, json, os, random, re, sys
repo, out = sys.argv[1], sys.argv[2]
N = int(sys.argv[3]) if len(sys.argv) > 3 else 40
rnd = random.Random(int(sys.argv[4]) if len(sys.argv) > 4 else 7)
OPS = [(r' == ', ' != '), (r' != ', ' == '), (r' is not None', ' is None'), (r' is None', ' is not None'),
       (r'\bif not ', 'if '), (r' and ', ' or '), (r' or ', ' and '), (r' < ', ' <= '), (r' > ', ' >= '),
       (r'return True\b', 'return False'), (r'return False\b', 'return True'), (r' \+ 1\b', ' + 2'), (r' - 1\b', ' - 2'),
       (r'\bin ', 'not in ')]
files = []
for d, _, fs in os.walk(os.path.join(repo, 'pydantic')):
    rel = os.path.relpath(d, repo)
    if '/v1' in '/' + rel or 'deprecated' in rel or '__pycache__' in rel: continue
    files += [os.path.join(rel, f) for f in fs if f.endswith('.py')]
files.sort()
os.makedirs(os.path.join(out, 'blobs'), exist_ok=True)
def put(b):
    h = hashlib.sha256(b).hexdigest(); open(os.path.join(out, 'blobs', h), 'wb').write(b); return h
seen, made, tries = set(), 0, 0
while made < N and tries < 20000:
    tries += 1
    f = rnd.choice(files); src = open(os.path.join(repo, f)).read(); lines = src.split('\n')
    i = rnd.randrange(len(lines)); ln = lines[i]; s = ln.strip()
    if not s or s.startswith(('#', '"', "'", 'import', 'from', 'def ', 'class ', '@')) or 'TYPE_CHECKING' in ln: continue
    cands = [(a, b) for a, b in OPS if re.search(a, ln) and not (a == r'\bin ' and (' for ' in ln or 'not in' in ln))]
    if not cands: continue
    a, b = rnd.choice(cands); new = re.sub(a, b, ln, count=1)
    if (f, i) in seen or new == ln: continue
    lines2 = list(lines); lines2[i] = new; src2 = '\n'.join(lines2)
    try: t2 = ast.parse(src2)
    except SyntaxError: continue
    strs = lambda t: sorted(n.value for n in ast.walk(t) if isinstance(n, ast.Constant) and isinstance(n.value, str))
    if strs(t2) != strs(ast.parse(src)): continue   # mutation landed inside a string/docstring: not a code change
    seen.add((f, i)); mid = 'm%02d' % made; made += 1
    json.dump(dict(id=mid, file=f, line=i + 1, before=ln, after=new, sha_mut=put(src2.encode()), sha_base=put(src.encode())),
              open(os.path.join(out, mid + '.json'), 'w'), indent=1)
print('made', made, 'mutants from', len(files), 'files')
