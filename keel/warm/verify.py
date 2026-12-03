#!/usr/bin/env python3
"""Correctness harness: cold command vs warm driver on the same base+delta, per mutant.
usage: python3 verify.py tc|vt <mutants_dir> [first] [last]    (run on the sandbox, drivers already started)
For each mutant: warm = POST driver (writes delta to the worktree), cold = the real pnpm command on that same
worktree, then the driver restores base. Compares exit code and normalised output. Writes verify-<tool>.jsonl.
"""
import json, os, re, subprocess, sys, time, urllib.request
tool, mdir = sys.argv[1], sys.argv[2]
ids = sorted(d for d in os.listdir(mdir) if os.path.exists(os.path.join(mdir, d, 'delta.json')))
first = int(sys.argv[3]) if len(sys.argv) > 3 else 0
last = int(sys.argv[4]) if len(sys.argv) > 4 else len(ids)
REPO = os.environ.get('REPO') or os.path.expanduser('~/excalidraw')
PORT = {'tc': 7701, 'vt': 7702}[tool]
CMD = {'tc': 'pnpm test:typecheck', 'vt': 'pnpm test:app --watch=false'}[tool]
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from frame import pnpm_frame, normalize, verdict
VOUT = os.path.expanduser('~/warm/vout'); os.makedirs(VOUT, exist_ok=True)

def post(url, body):
    return json.loads(urllib.request.urlopen(urllib.request.Request(url, data=json.dumps(body).encode()), timeout=900).read())

CELLD = os.environ.get('CELLD')  # e.g. http://127.0.0.1:7070 -> warm side = memory clone of template warm-<tool>
TOKEN = open(os.path.expanduser('~/.keel-token')).read().strip() if CELLD else None

def warm_celld(delta):
    body = {'template': os.environ.get('TPL') or {'tc': 'warm-tsc', 'vt': 'warm-test'}[tool], 'files': delta, 'message': json.dumps({'paths': list(delta)}), 'timeout': 600}
    req = urllib.request.Request(CELLD + '/run', data=json.dumps(body).encode(), headers={'Authorization': 'Bearer ' + TOKEN})
    t = time.time(); r = json.loads(urllib.request.urlopen(req, timeout=900).read()); ms = (time.time() - t) * 1000
    line = [l for l in r['stdout'].split('\n') if l.startswith('{')][0]
    w = json.loads(line); w['detail']['celld'] = r.get('timings'); w['detail']['pages_dirtied'] = r.get('pages_dirtied')
    return w, ms

def apply_host(delta):  # celld mode: the cold run needs the delta on the host worktree too
    old = {}
    for rel, c in delta.items():
        p = os.path.join(REPO, rel); old[rel] = open(p).read() if os.path.exists(p) else None
        if c is None:
            os.path.exists(p) and os.unlink(p)
        else:
            open(p, 'w').write(c)
    return old

out = open(os.path.expanduser('~/warm/verify-%s%s.jsonl' % (tool, '-celld' if CELLD else '')), 'a')
ok = bad = 0
for mid in ids[first:last]:
    delta = json.load(open(os.path.join(mdir, mid, 'delta.json')))
    if CELLD:
        w, wms = warm_celld(delta); old = apply_host(delta)
    else:
        t = time.time(); w = post('http://127.0.0.1:%d/check' % PORT, {'delta': delta}); wms = (time.time() - t) * 1000
    t = time.time(); c = subprocess.run(['bash', '-lc', CMD], cwd=REPO, capture_output=True, text=True); cms = (time.time() - t) * 1000
    if CELLD:
        apply_host(old)
    else:
        post('http://127.0.0.1:%d/restore' % PORT, {})
    st = subprocess.run(['git', 'status', '--porcelain', '--untracked-files=no'], cwd=REPO, capture_output=True, text=True).stdout.strip()
    wso, wse = pnpm_frame(tool, w['stdout'], w['exit'])
    cn = normalize(tool, c.stdout) + '\n--stderr--\n' + normalize(tool, c.stderr)
    wn = normalize(tool, wso) + '\n--stderr--\n' + normalize(tool, wse)
    match = (c.returncode == w['exit']) and cn == wn
    vmatch = (c.returncode == w['exit']) and verdict(tool, cn) == verdict(tool, wn)
    open(os.path.join(VOUT, '%s.%s.cold.txt' % (tool, mid)), 'w').write(cn)
    open(os.path.join(VOUT, '%s.%s.warm.txt' % (tool, mid)), 'w').write(wn)
    ok += match; bad += (not match); vok = globals().get('vok', 0) + vmatch; globals()['vok'] = vok
    rec = {'id': mid, 'match': match, 'verdict_match': vmatch, 'cold_exit': c.returncode, 'warm_exit': w['exit'], 'cold_ms': round(cms), 'warm_ms': round(wms),
           'warm_detail': w.get('detail'), 'dirty_after_restore': st}
    if not match:
        rec['cold_norm'] = cn[-4000:]; rec['warm_norm'] = wn[-4000:]
    out.write(json.dumps(rec) + '\n'); out.flush()
    print(mid, 'MATCH' if match else 'MISMATCH', 'verdict=' + ('same' if vmatch else 'DIFF'), c.returncode, w['exit'], round(cms), round(wms), flush=True)
print('matches', ok, 'mismatches', bad, 'verdict matches', globals().get('vok', 0))
