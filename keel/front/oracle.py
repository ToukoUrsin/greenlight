#!/usr/bin/env python3
"""front/oracle.py [N=1000] [seed=1]: differential oracle for keel-front's native tools and memo hits.
Every generated command is sent (a) to keel-front and (b) to keeld directly with mode=cold (a real bash -c in the session's
overlay). exit, stdout and stderr must be byte-equal. Three kinds of session state:
  fresh  : session unknown to keeld (front answers from the base tree)        vs keeld cold in a pure-base session
  delta  : session with a delta (modified + new + deleted file)               vs keeld cold in the SAME session
  dirty  : delta + files written by commands (workspace and private /tmp)     vs keeld cold in the SAME session
Run on the keeld machine: FRONT=http://127.0.0.1:8790 KEELD=http://127.0.0.1:8780 python3 oracle.py 1000"""
import os, sys, json, random, hashlib, http.client, urllib.parse, subprocess, time
N = int(sys.argv[1]) if len(sys.argv) > 1 else 1000
SEED = int(sys.argv[2]) if len(sys.argv) > 2 else 1
FRONT = os.environ.get('FRONT', 'http://127.0.0.1:8790'); KEELD = os.environ.get('KEELD', 'http://127.0.0.1:8780')
TOKEN = open(os.environ.get('KEEL_TOKEN_FILE', os.path.join(os.path.dirname(os.path.abspath(__file__)), 'token'))).read().strip()
BASE = os.environ.get('KEEL_BASE', '/var/keel/base')
class C:
    def __init__(self, url):
        u = urllib.parse.urlparse(url); self.c = http.client.HTTPConnection(u.hostname, u.port, timeout=150)
    def req(self, method, path, body=None):
        if body is not None and not isinstance(body, bytes): body = json.dumps(body).encode()
        self.c.request(method, path, body=body, headers={'Authorization': 'Bearer ' + TOKEN, 'Content-Type': 'application/json'})
        r = self.c.getresponse(); d = r.read()
        return r.status, d
    def exec(self, session, cmd, delta=None, cwd='.', mode='auto'):
        st, d = self.req('POST', '/exec', dict(session=session, cmd=cmd, cwd=cwd, delta=delta or {}, timeout_s=120, mode=mode))
        assert st == 200, (st, d[:300])
        return json.loads(d)
front, keeld = C(FRONT), C(KEELD)
rnd = random.Random(SEED)
run = '%d-%d' % (SEED, int(time.time()) % 100000)
files = subprocess.run(['git', '-C', BASE, 'ls-files'], capture_output=True, text=True).stdout.split('\n')
files = [f for f in files if f and all(ch.isalnum() or ch in '_./@+-,' for ch in f)]
src = [f for f in files if f.endswith(('.ts', '.tsx', '.json', '.md', '.mts', '.scss'))]
dirs = sorted({os.path.dirname(f) for f in files if os.path.dirname(f)}) + ['.', 'node_modules', 'node_modules/.bin', 'packages/excalidraw/node_modules']
# ---- session states ----
def put(data):
    h = hashlib.sha256(data).hexdigest(); st, _ = front.req('PUT', '/blob/' + h, data); assert st == 200; return h
mod_f, del_f, new_f = 'packages/math/src/vector.ts', 'packages/math/src/ellipse.ts', 'packages/math/src/zz_new_file.ts'
delta = {mod_f: put(b'// modified by oracle\nexport const a = 1;\nline3\nno newline at end'), del_f: None, new_f: put(b''.join(b'new line %d\n' % i for i in range(1, 400)))}
S_FRESH_K, S_DELTA, S_DIRTY = 'orc-base-' + run, 'orc-delta-' + run, 'orc-dirty-' + run
front.exec(S_DELTA, 'true', delta)                      # proxied: keeld applies the delta
front.exec(S_DIRTY, 'mkdir -p zz_dir/sub && seq 1 3000 > zz_dir/seq.txt && printf "a\\nb\\nc" > /tmp/t3.txt && seq 1 50 > /tmp/tc.log && echo x > zz_dir/sub/.hidden && rm -f README.md && echo changed >> package.json && ln -s ../package.json zz_dir/link.json && printf "\\xff\\xfe bin\\n" > zz_dir/bin.dat', delta)
special = [mod_f, del_f, new_f, 'zz_dir/seq.txt', '/tmp/t3.txt', '/tmp/tc.log', '/tmp/nope.log', 'README.md', 'package.json', 'zz_dir/link.json', 'zz_dir/bin.dat', 'zz_dir', 'zz_dir/sub',
           'nope/missing.ts', 'package.json/x', 'packages/math/src', '/home/user/excalidraw/package.json', '/home/user/excalidraw/packages/math/src/vector.ts', 'packages/../package.json', './tsconfig.json', '/etc/hostname']
def F(): return rnd.choice(special) if rnd.random() < 0.3 else rnd.choice(src)
def D(): return rnd.choice(['zz_dir', 'zz_dir/sub', 'packages/math/src', 'nope', '/tmp', 'package.json', '.']) if rnd.random() < 0.3 else rnd.choice(dirs)
def n(big=False): return rnd.choice([0, 1, 2, 3, 5, 10, 20, 40, 80, 150, 400] + ([1000, 3000, 12000] if big else []))
def rng():
    a = n(True) or 1; return '%d,%dp' % (a, a + rnd.choice([0, 1, 5, 30, 60, 120]) ) if rnd.random() < .8 else rnd.choice(['%dp' % a, '%d,$p' % a, '%d,%dp' % (a + 5, a)])
def q(s): return rnd.choice(["'%s'", '"%s"', '%s']) % s
T = [lambda: 'cat %s' % F(), lambda: 'cat -n %s' % F(), lambda: 'cat %s %s' % (F(), F()), lambda: 'cat %s | head -%d' % (F(), n()), lambda: 'cat -n %s | sed -n %s' % (F(), q(rng())),
     lambda: 'head -%d %s' % (n(), F()), lambda: 'head -n %d %s' % (n(), F()), lambda: 'head %s' % F(), lambda: 'tail -%d %s' % (n(), F()), lambda: 'tail -n %d %s' % (n(), F()),
     lambda: 'tail -n +%d %s' % (n(True), F()), lambda: 'tail %s' % F(), lambda: 'sed -n %s %s' % (q(rng()), F()), lambda: 'sed -n %s %s | head -%d' % (q(rng()), F(), n()),
     lambda: 'wc -l %s' % F(), lambda: 'wc -c %s' % F(), lambda: 'cat %s | wc -l' % F(), lambda: 'wc -l < %s' % F(), lambda: 'ls', lambda: 'ls %s' % D(), lambda: 'ls -a %s' % D(), lambda: 'ls -A %s' % D(),
     lambda: 'ls -1 %s | head -%d' % (D(), n()), lambda: 'ls %s | wc -l' % D(), lambda: 'ls %s | tail -%d' % (D(), n()), lambda: 'ls %s' % F(), lambda: 'ls -la %s' % D(),
     lambda: 'echo %s' % rnd.choice(['---', '"== file"', "'a  b' c", 'done', '-n x', '$HOME']), lambda: 'cat %s 2>/dev/null' % F(), lambda: 'cat %s 2>&1 | head -3' % F(),
     lambda: 'ls %s 2>&1 | head -5' % D(), lambda: 'head -%d %s | tail -%d' % (n(), F(), n()), lambda: 'cat -n %s | tail -%d' % (F(), n()), lambda: 'cd %s && ls | head -%d' % (D(), n()),
     lambda: 'cd %s; cat package.json | head -3' % D(), lambda: 'true', lambda: 'cat %s | sed -n %s | wc -l' % (F(), q(rng())), lambda: 'grep -n export %s | head -3' % F(),
     lambda: 'grep %s %s %s' % (GF(), GP(), F()), lambda: 'grep %s %s %s | head -%d' % (GF(), GP(), F(), n()), lambda: 'grep %s %s %s %s' % (GF(), GP(), F(), F()),
     lambda: 'sed -n %s %s | grep %s %s' % (q(rng()), F(), GF(), GP()), lambda: 'grep %s %s %s' % (GF(), GP(), F()), lambda: 'cat %s | grep %s %s | wc -l' % (F(), GF(), GP()), lambda: 'grep -nE %s %s' % (rnd.choice(EPATS), F()), lambda: 'grep -E %s %s | head -5' % (rnd.choice(EPATS), F())]
# grep -r / --include / pathname expansion (wave 3)
RDIRS = ['packages/math/src', 'packages/math', 'packages/common/src', 'packages/element/src', 'packages/math/src/', './packages/math/tests', 'zz_dir', 'zz_dir/sub', 'nope', 'packages/excalidraw/components/Stats', 'packages/utils']  # never '.': a declined case is RUN by keeld, and grep -r over node_modules prints gigabytes
def RD(): return rnd.choice(RDIRS)
def RF(): return rnd.choice(['-rn', '-rn', '-rn', '-r', '-rl', '-rln', '-rc', '-rn -A2', '-rni', '-rh', '-rnH', '-rnE', '-nr', '-rn -B1', '-rhn'])
def INC(): return rnd.choice(['', '', '--include=*.ts', '--include=*.ts --include=*.tsx', '--include="*.ts"', "--include='*.json'", '--include=*.md', '--include=*.txt --include=*.dat'])
GLOBS = ['packages/math/src/*.ts', 'packages/math/src/v*.ts', 'packages/*/package.json', 'packages/math/*/*.ts', 'zz_dir/*', 'packages/math/src/nomatch*.zz', '*.json', 'packages/common/src/*s.ts', 'packages/*/src/index.ts', 'packages/math/src/*', 'src/*.ts', '*/package.json', 'packages/element/src/*.ts']
def GL(): return rnd.choice(GLOBS)
T += [lambda: 'grep %s %s %s %s' % (RF(), GP(), INC(), RD()), lambda: 'grep %s %s %s %s | head -%d' % (RF(), GP(), RD(), INC(), n()), lambda: 'grep %s %s %s %s' % (RF(), GP(), RD(), RD()),
      lambda: 'grep %s %s %s' % (RF(), GP(), F()), lambda: 'grep %s %s %s %s' % (RF(), GP(), F(), RD()), lambda: 'cd %s && grep %s %s' % (rnd.choice(['packages/math/src', 'packages/common/src', 'zz_dir']), RF(), GP()),
      lambda: 'grep %s %s %s %s | grep -v test | head -%d' % (RF(), GP(), RD(), INC(), n()), lambda: 'grep %s %s %s 2>/dev/null | wc -l' % (RF(), GP(), RD()),
      lambda: 'grep -n %s %s' % (GP(), GL()), lambda: 'grep %s %s %s | head -%d' % (GF(), GP(), GL(), n()), lambda: 'cat %s | head -%d' % (GL(), n()), lambda: 'grep -c %s %s' % (GP(), GL()),
      lambda: 'grep -l %s %s %s' % (GP(), GL(), GL()), lambda: 'cat %s | wc -l' % GL(), lambda: 'grep %s %s %s %s' % (RF(), GP(), INC(), GL())] * 2
PATS = ['"export"', "'import'", '"const \\|let "', '"if (\\|else\\|}"', "'export const\\|export function'", '"  [a-z]*("', "'^import .* from'", '";$"', "'=> {$'", '"\\bnew\\b"', "'[0-9][0-9]*'", '"a.c"', "'\\.ts'",
        '"foo|bar"', "'(x)'", '"type \\(A\\|B\\)"', "'return\\s'", '"\\<const\\>"', "'x\\{2,\\}'", '"^$"', "'[^a-z ]'", "'TODO'", '"e\\+"', "'^ *//'", '"line1*"', "'*'", '"\\."', "'[[:space:]]$'", '"=== \\|!== "', "'a\\/b'", '"\\d"', "'ö'", '"props\\."', "'$'",
        '"private on[A-Z][a-zA-Z]* = \\|handleKey"', "'  hitElement = \\|  hitElement('", '"isLoading"', "'^export \\(const\\|function\\) [a-z]'", '"scrollY"', "'}$'", '"^}"', "'it(\"'", '"describe(\\|it("']
EPATS = ['"export|import"', "'(const|let) [a-z]+ ='", '"^\\s*//"', "'[0-9]+'", '"a{2,}"', "'x?y+'", '"\\(\\)"', "'=>|function'", '"^(import|export) "', "'foo{'"]
def GP(): return rnd.choice(PATS)
def GF():
    r = rnd.random()
    if r < 0.12: return '-E ' + rnd.choice(['-n', '-c', '-n -A2', '']) + ' ' + rnd.choice(EPATS) + ' -e x' if rnd.random() < 0.05 else '-nE'
    return rnd.choice(['-n', '-n', '-n', '', '-c', '-v', '-i', '-in', '-n -A3', '-n -A12 -B2', '-A5', '-B1 -n', '-C2 -n', '-n -A30', '-vn', '-F', '-Fn', '-l', '-H -n', '-hn', '-vc', '-n -A0', '-n -m2', '-w', '-o', '-A 4 -n'])
def gen():
    k = rnd.choice([1, 1, 1, 2, 2, 3])
    parts = [rnd.choice(T)() for _ in range(k)]
    s = parts[0]
    for p in parts[1:]: s += rnd.choice(['; ', ' && ', '; echo ---; ', ' ; ']) + p
    if rnd.random() < 0.1: s = 'cd . && ' + s
    if rnd.random() < 0.05: s += ';'
    return s
LOG = open(os.environ['ORACLE_LOG'], 'w') if os.environ.get('ORACLE_LOG') else None   # last line = the case in flight if something hangs
stats = dict(cases=0, native=0, declined=0, equal=0, mismatch=0, by_state={}); bad = []; lat_f, lat_k = [], []
front.exec('orc-warm-' + run, 'true'); keeld.exec(S_FRESH_K, 'true', mode='cold')
for i in range(N):
    cmd = gen(); state = ('fresh', 'delta', 'dirty')[i % 3]; cwd = rnd.choice(['.', '.', '.', 'packages/math', 'packages/excalidraw'])
    if LOG: LOG.write(json.dumps([i, state, cwd, cmd]) + '\n'); LOG.flush()
    if state == 'fresh': fs, ks, dl = 'orc-fresh-%s-%d' % (run, i % 7), S_FRESH_K, {}
    elif state == 'delta': fs = ks = S_DELTA; dl = delta
    else: fs = ks = S_DIRTY; dl = delta
    t = time.time(); a = front.exec(fs, cmd, dl, cwd); lat_f.append((time.time() - t) * 1000)
    stats['cases'] += 1; bs = stats['by_state'].setdefault(state, dict(native=0, declined=0))
    if a['how'] != 'native':
        stats['declined'] += 1; bs['declined'] += 1
        if state == 'fresh': front.req('POST', '/exec', dict(session='x', cmd='true', mode='memo-only'))  # nothing: fresh ids rotate below
        continue
    t = time.time(); b = keeld.exec(ks, cmd, dl, cwd, mode='cold'); lat_k.append((time.time() - t) * 1000)
    stats['native'] += 1; bs['native'] += 1
    if (a['exit'], a['stdout'], a['stderr']) == (b['exit'], b['stdout'], b['stderr']): stats['equal'] += 1
    else:
        stats['mismatch'] += 1
        if len(bad) < 20: bad.append(dict(state=state, cwd=cwd, cmd=cmd, front=[a['exit'], a['stdout'][:300], a['stderr'][:300]], real=[b['exit'], b['stdout'][:300], b['stderr'][:300]]))
lat_f.sort(); lat_k.sort()
stats['client_ms_front_p50'] = round(lat_f[len(lat_f) // 2], 3); stats['client_ms_keeld_cold_p50'] = round(lat_k[len(lat_k) // 2], 3) if lat_k else None
stats['seed'] = SEED
print(json.dumps(stats)); print(json.dumps(bad, indent=1)[:6000])
sys.exit(1 if stats['mismatch'] else 0)
