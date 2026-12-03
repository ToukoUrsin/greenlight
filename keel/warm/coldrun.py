#!/usr/bin/env python3
"""Cold reference runs for verification: for each case (mkcases.py json), write base+delta into REPO, run the real
command cold (CI=true pnpm test:app --watch=false, separate stdout/stderr), save <out>/<id>.{out,err,json}, restore base.
Usage: python3 coldrun.py <repo> <outdir> case.json...   (resumable: skips cases already done)"""
import json, os, sys, subprocess, time
repo, out = sys.argv[1], sys.argv[2]; os.makedirs(out, exist_ok=True)
CMD = os.environ.get('COLD_CMD', 'pnpm test:app --watch=false')
for cf in sys.argv[3:]:
    c = json.load(open(cf)); cid = c['meta']['id']
    if os.path.exists(os.path.join(out, cid + '.json')): continue
    saved = {}
    for rel, content in c['delta'].items():
        p = os.path.join(repo, rel)
        saved[rel] = open(p, 'rb').read() if os.path.exists(p) else None
        if content is None:
            if os.path.exists(p): os.unlink(p)
        else:
            os.makedirs(os.path.dirname(p), exist_ok=True); open(p, 'w', encoding='utf8', errors='surrogateescape').write(content)
    t = time.time()
    r = subprocess.run(['bash', '-lc', c['meta'].get('cmd', CMD)], cwd=repo, capture_output=True, env=dict(os.environ, CI='true'))
    ms = (time.time() - t) * 1000
    open(os.path.join(out, cid + '.out'), 'wb').write(r.stdout); open(os.path.join(out, cid + '.err'), 'wb').write(r.stderr)
    for rel, b in saved.items():
        p = os.path.join(repo, rel)
        if b is None:
            if os.path.exists(p): os.unlink(p)
        else: open(p, 'wb').write(b)
    st = subprocess.run(['git', 'status', '--porcelain'], cwd=repo, capture_output=True, text=True).stdout
    json.dump(dict(id=cid, exit=r.returncode, ms=round(ms), dirty_after=st[:500]), open(os.path.join(out, cid + '.json'), 'w'))
    print(cid, r.returncode, round(ms), flush=True)
