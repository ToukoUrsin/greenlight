#!/usr/bin/env python3
"""gen/sessions.py: 10 synthetic agent sessions on pydantic v2.12.5, run two ways. Python stdlib only; runs ON a Boat sandbox.
  python3 sessions.py units                      -> units.txt: test files pytest collects in base (one unit per file)
  python3 sessions.py cold S0-S1 OUT.json        -> baseline: this sandbox = one session's own sandbox, every call cold, sequential sessions
  python3 sessions.py keel S0-S1 OUT.json        -> same calls through keeld (memo/keeld.py, unchanged) on localhost:8780, sessions concurrent
  python3 sessions.py keelwarm OUT.json          -> run the base state once through keel (fleet memo of base; cost reported separately)
Session i edits with mutants m(2i) then m(2i+1): apply -> TEST, TYPECHECK, LINT; revert -> TEST, TYPECHECK, LINT.
TEST in keel = every unit (pytest on one test file) as its own keeld /exec; keeld memoizes each by its traced read set.
The only pytest knowledge: how to list units (--collect-only) and how to merge -q summaries (counts + FAILED/ERROR ids)."""
import json, os, re, sys, time, hashlib, threading, subprocess, urllib.request, resource
from concurrent.futures import ThreadPoolExecutor
HERE = os.path.dirname(os.path.abspath(__file__)); REPO = '/home/user/pydantic'
MUT = os.path.join(HERE, 'mutants')
# keeld marks any /tmp access uncacheable except /tmp/keel-* (scratch); Python's tempfile probes /tmp at import -> point TMPDIR there
ENV = 'mkdir -p /tmp/keel-gen && TMPDIR=/tmp/keel-gen PYTHONDONTWRITEBYTECODE=1 ' + os.environ.get('GEN_EXTRA', '')
# GEN_EXTRA='GIT_DIR=/nonexistent ': pytest-benchmark runs 'git describe --dirty' at session start, which lstat()s every tracked file,
# so without it every unit's read set is the whole repo. With it the plugin records a git error (not printed; verdicts unchanged).
PY = '.venv/bin/python -m pytest -q -p no:cacheprovider -p no:pretty -rfE '
CMDS = dict(test=ENV + PY + 'tests', typecheck=ENV + 'PATH=/home/user/pydantic/.venv/bin:$PATH VIRTUAL_ENV=/home/user/pydantic/.venv PYRIGHT_PYTHON_IGNORE_WARNINGS=1 pyright pydantic', lint='.venv/bin/ruff check pydantic tests')
URL = os.environ.get('KEEL', 'http://localhost:8780'); TOKEN = open(os.path.join(HERE, 'token')).read().strip() if os.path.exists(os.path.join(HERE, 'token')) else ''
P = int(os.environ.get('GEN_PAR', '8'))   # unit workers per session (each a keeld sub-session: keeld runs one call at a time per session)

def mut(i): return json.load(open(os.path.join(MUT, 'm%02d.json' % i)))
def blob(h): return open(os.path.join(MUT, 'blobs', h), 'rb').read()
def steps(i):
    out = []
    for k in (2 * i, 2 * i + 1):
        m = mut(k)
        out.append(('apply ' + m['id'], {m['file']: m['sha_mut']}))
        out.append(('revert ' + m['id'], {m['file']: m['sha_base']}))
    return out

SUM_RE = re.compile(r'(\d+) (passed|failed|skipped|xfailed|xpassed|errors?|deselected)\b')
def verdict(text, exit):
    lines = text.strip().split('\n'); last = lines[-1] if lines else ''
    counts = {}
    for n, k in SUM_RE.findall(last): k = 'error' if k.startswith('error') else k; counts[k] = counts.get(k, 0) + int(n)
    bad = sorted(set(l.split(' - ')[0] for l in lines if l.startswith(('FAILED ', 'ERROR '))))
    return dict(exit=exit, counts=counts, bad=bad)
def merge(vs):
    c, bad, ex = {}, [], 0
    for v in vs:
        for k, n in v['counts'].items(): c[k] = c.get(k, 0) + n
        bad += v['bad']; ex = max(ex, v['exit'])
    return dict(exit=ex, counts=c, bad=sorted(bad))
def cpu(): # whole machine busy CPU-seconds (all processes: tools, keeld, strace)
    f = open('/proc/stat').readline().split()[1:]; t = [int(x) for x in f]
    return (sum(t) - t[3] - t[4]) / os.sysconf('SC_CLK_TCK')

def units():
    r = subprocess.run(ENV + PY + '--collect-only tests', shell=True, cwd=REPO, capture_output=True, text=True)
    us = sorted(set(l.split('::')[0] for l in r.stdout.split('\n') if '::' in l))
    open(os.path.join(HERE, 'units.txt'), 'w').write('\n'.join(us) + '\n'); print(len(us), 'units'); return us
def unit_list(): return open(os.path.join(HERE, 'units.txt')).read().split()

# ---------------- cold baseline ----------------
def run_cold(cmd):
    r0 = resource.getrusage(resource.RUSAGE_CHILDREN); t = time.time()
    p = subprocess.run(cmd, shell=True, cwd=REPO, capture_output=True, text=True)
    r1 = resource.getrusage(resource.RUSAGE_CHILDREN)
    return dict(ms=(time.time() - t) * 1000, cpu_s=r1.ru_utime + r1.ru_stime - r0.ru_utime - r0.ru_stime, exit=p.returncode, out=p.stdout + p.stderr)
def cold(sids, out):
    res = []
    for i in sids:
        subprocess.run('git checkout -q -- . && git clean -qfd pydantic tests', shell=True, cwd=REPO)   # = a fresh sandbox
        t0 = time.time(); c0 = cpu(); calls = []
        for name, delta in steps(i):
            for f, h in delta.items(): open(os.path.join(REPO, f), 'wb').write(blob(h))
            for tool, cmd in CMDS.items():
                r = run_cold(cmd)
                v = verdict(r['out'], r['exit']) if tool == 'test' else dict(exit=r['exit'], out_sha=hashlib.sha256(r['out'].encode()).hexdigest()[:16])
                calls.append(dict(step=name, tool=tool, ms=round(r['ms']), cpu_s=round(r['cpu_s'], 2), verdict=v))
                print(i, name, tool, round(r['ms']), v.get('counts', v), flush=True)
        res.append(dict(session=i, wall_s=time.time() - t0, machine_cpu_s=cpu() - c0, calls=calls))
        json.dump(res, open(out, 'w'), indent=1)
    subprocess.run('git checkout -q -- .', shell=True, cwd=REPO)

# ---------------- keel ----------------
def http(method, path, body=None, ctype='application/json'):
    rq = urllib.request.Request(URL + path, data=body, method=method, headers={'Authorization': 'Bearer ' + TOKEN, 'Content-Type': ctype})
    return json.loads(urllib.request.urlopen(rq, timeout=1800).read())
def kexec(session, cmd, delta):
    t = time.time(); r = http('POST', '/exec', json.dumps(dict(session=session, cmd=cmd, cwd='.', delta=delta, timeout_s=900)).encode())
    r['client_ms'] = (time.time() - t) * 1000; return r
def keel_session(i, tag, state0=None, step_list=None):
    us = unit_list(); state = dict(state0 or {}); calls = []
    for name, delta in (step_list if step_list is not None else steps(i)):
        for f, h in delta.items(): http('PUT', '/blob/' + h, blob(h), 'application/octet-stream')
        state.update(delta)
        # TEST: fan out units over P worker sub-sessions; every worker gets the full state (base + delta) on its first call this step
        t = time.time(); sent = set(); lock = threading.Lock()
        def one(k):
            w = k % P; sub = '%s-s%d-w%d' % (tag, i, w)
            # keeld's delta is the WHOLE session state over base (a path left out reverts to base), so send it on every call
            r = kexec(sub, ENV + PY + us[k], dict(state))
            return dict(unit=us[k], how=r['how'], ms=r['ms'], cpu_s=(r.get('detail') or {}).get('cpu_s', 0), v=verdict(r['stdout'] + r['stderr'], r['exit']))
        # each worker runs its units in order (keeld serializes per session anyway)
        with ThreadPoolExecutor(P) as ex:
            rs = list(ex.map(lambda w: [one(k) for k in range(w, len(us), P)], range(P)))
        rs = [x for l in rs for x in l]
        v = merge([x['v'] for x in rs]); hows = {}
        for x in rs: hows[x['how']] = hows.get(x['how'], 0) + 1
        calls.append(dict(step=name, tool='test', ms=round((time.time() - t) * 1000), verdict=v, hows=hows,
                          rerun=sorted(x['unit'] for x in rs if x['how'] != 'memo'), unit_cpu_s=round(sum(x['cpu_s'] for x in rs), 2)))
        print(tag, i, name, 'test', calls[-1]['ms'], hows, v['counts'], flush=True)
        for tool in ('typecheck', 'lint'):
            r = kexec('%s-s%d-w0' % (tag, i), CMDS[tool], dict(state))
            calls.append(dict(step=name, tool=tool, ms=round(r['client_ms']), how=r['how'], cpu_s=(r.get('detail') or {}).get('cpu_s', 0),
                              verdict=dict(exit=r['exit'], out_sha=hashlib.sha256((r['stdout'] + r['stderr']).encode()).hexdigest()[:16])))
            print(tag, i, name, tool, calls[-1]['ms'], r['how'], flush=True)
    return calls
def keel(sids, out, tag=None):
    tag = tag or 'k%d' % int(time.time()) ; c0 = cpu(); t0 = time.time(); st0 = http('GET', '/stats')
    res = {}
    def go(i):
        ts = time.time(); calls = keel_session(i, tag); res[i] = dict(session=i, wall_s=time.time() - ts, calls=calls)
    ths = [threading.Thread(target=go, args=(i,)) for i in sids]
    for th in ths: th.start()
    for th in ths: th.join()
    json.dump(dict(tag=tag, wall_s=time.time() - t0, machine_cpu_s=cpu() - c0, ncpu=os.cpu_count(), stats_before=st0, stats_after=http('GET', '/stats'),
                   sessions=[res[i] for i in sids]), open(out, 'w'), indent=1)
def keelwarm(out):
    c0 = cpu(); t0 = time.time()
    calls = keel_session(0, 'warm%d' % int(time.time()), step_list=[('base', {})])
    json.dump(dict(wall_s=time.time() - t0, machine_cpu_s=cpu() - c0, calls=calls), open(out, 'w'), indent=1)

if __name__ == '__main__':
    a = sys.argv[1]
    rng = lambda s: list(range(int(s.split('-')[0]), int(s.split('-')[-1]) + 1))
    if a == 'units': units()
    elif a == 'cold': cold(rng(sys.argv[2]), sys.argv[3])
    elif a == 'keel': keel(rng(sys.argv[2]), sys.argv[3])
    elif a == 'keelwarm': keelwarm(sys.argv[2])
