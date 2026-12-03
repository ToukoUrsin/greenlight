#!/usr/bin/env python3
"""deck/build.py: bakes every number of the deck from claims/claims.json (by claim id) into deck/js/data.js and
writes deck/NOTES.md from the same strings. Re-run after claims change (under a second):

    python3 deck/build.py            # data.js + NOTES.md (+ copies live/demo/pair.mp4 and reads live/demo/card.json when they exist)
    python3 deck/tools/shoot.py      # build + screenshots + contact.png + keel-deck.pdf

No number is typed in this file: text uses pair()/sig()/x() on claim fields. Slide words live in the S(...) calls below.
One number format: 'A unit → B unit', the same unit both sides, 3 significant digits. A slide holds a win or a loss, never both.
A pending claim is not shown at all."""
import json, math, os, re, shutil, sys, time
from decimal import Decimal, ROUND_HALF_UP

HERE = os.path.dirname(os.path.abspath(__file__)); ROOT = os.path.dirname(HERE)
doc = json.load(open(os.environ.get('KEEL_CLAIMS') or ROOT + '/claims/claims.json'))      # KEEL_CLAIMS, KEEL_DEMO: test files only
C = {c['id']: c for c in doc['claims']}
for a, b_ in (doc.get('aliases') or {}).items():
    if b_ in C: C.setdefault(a, C[b_])
USED = []


def c(i):
    if i not in USED: USED.append(i)
    return C[i]


def ok(i): return i in C and C[i].get('status') != 'pending' and C[i].get('baseline') is not None and C[i].get('ours') is not None


def sig(v, d=3):      # 3 significant digits, half up
    if v is None: return '?'
    if v == 0: return '0'
    p = d - 1 - int(math.floor(math.log10(abs(v))))
    q = float(Decimal(repr(float(v))).quantize(Decimal(1).scaleb(-p), rounding=ROUND_HALF_UP))
    if p <= 0: return '{:,.0f}'.format(q)
    return (('%.' + str(p) + 'f') % q).rstrip('0').rstrip('.')


def x(r): return ('%.0f' if r >= 99.5 else '%.1f' if r >= 9.95 else '%.2f') % r + 'x'      # a multiple
def U(i): return (((c(i).get('unit') or '').split(' (')[0].split() or [''])[0]).strip(',')
def vals(i):      # baseline, ours, unit: one unit both sides (seconds when both are 100 ms or more)
    k = c(i); bv, ov, un = k['baseline'], k['ours'], U(i)
    if un == 'ms' and min(bv, ov) >= 100: bv, ov, un = bv / 1000.0, ov / 1000.0, 's'
    return bv, ov, un
def fmt(v, un): return ('$' + sig(v)) if un in ('$', 'USD') else ('%s %s' % (sig(v), un)).strip()
def pair(i): bv, ov, un = vals(i); return fmt(bv, un) + ' → ' + fmt(ov, un)
def one(i, f='ours'): bv, ov, un = vals(i); return fmt(bv if f == 'baseline' else ov, un)
def bars(bv, ov): m = float(max(bv, ov)); return [max(0.4, round(100.0 * bv / m, 2)), max(0.4, round(100.0 * ov / m, 2))]
def bar(i): return bars(c(i)['baseline'], c(i)['ours'])
def less(i): return x(c(i)['baseline'] / c(i)['ours'])      # keel took this many times less
def more(i): return x(c(i)['ours'] / c(i)['baseline'])      # keel took this many times more
def pct_less(i): return '%.0f%%' % (100 * (1 - c(i)['ours'] / c(i)['baseline']))
def win(i, tol=0.03): return c(i)['ours'] < c(i)['baseline'] * (1 - tol)
def lost(i, tol=0.03): return c(i)['ours'] > c(i)['baseline'] * (1 + tol)
def frac(i):
    m = re.match(r'\s*(\d+)\s*/\s*(\d+)', c(i).get('equal_outputs') or ''); return m.group(1) + '/' + m.group(2) if m else ''
def spk(v, un):      # spoken, in the natural unit
    if un == 'ms': return (sig(v / 1000.0) + ' seconds') if v >= 1000 else (sig(v) + ' milliseconds')
    if un == 's': return (sig(v) + ' seconds') if v >= 1 else (sig(v * 1000) + ' milliseconds')
    if un in ('$', 'USD'): return sig(v) + ' dollars'
    if un == 'CPU-s': return sig(v) + ' CPU-seconds'
    return (sig(v) + ' ' + un).strip()
def sb(i): return spk(c(i)['baseline'], U(i))
def so(i): return spk(c(i)['ours'], U(i))
def of(f): return f.replace('/', ' of ')
def g(i, pat, tpl='%s'):      # words for the small grey line under a number, taken from the claim text
    m = re.search(pat, c(i).get('claim') or ''); return (tpl % m.groups()) if m else ''
def at(i): t = c(i).get('measured_at') or ''; return ('measured %s UTC' % t[11:16]) if len(t) >= 16 else ''
def src(*parts): return ' · '.join(p for p in parts if p)
try: VARS = json.load(open(HERE + '/vars.json'))      # {"repo_url": "...", "demo_task": "one line on how the demo task was chosen"}
except Exception: VARS = {}


def S(id, ch, kind, title, secs, label, head, proofs, say, do='One press.', **kw):
    d = dict(id=id, ch=ch, kind=kind, title=title, secs=secs, label=label, head=head, proofs=[p for p in dict.fromkeys(proofs)], say=[q for q in say if q], do=do); d.update(kw); return d


# ---- 1. the verify loop: typecheck + lint + tests after one edit, plain Boat sandbox (wl.cold) vs keel ----
TS = c('wl.tool_share'); WC = c('wl.cold').get('claim') or ''
def cold(pat, fb):
    m = re.search(pat, WC); return float(m.group(1)) if m else c(fb)['baseline'] / 1000.0
LOOPS = [('tests', cold(r'test:app --watch=false ([\d.]+)/', 'warm.vitest_cov'), 'warm.vitest_cov'), ('typecheck', cold(r'test:typecheck ([\d.]+)/', 'warm.tsc_body'), 'warm.tsc_body'),
         ('lint', cold(r'test:code ([\d.]+)/', 'rw.lint_first_call'), 'rw.lint_first_call')]
loop_b = sum(v for _, v, _ in LOOPS); loop_o = sum(c(i)['ours'] for _, _, i in LOOPS) / 1000.0
LOOPHERO = '%s s → %s s' % (sig(loop_b), sig(loop_o))
HEAD = S('head', 1, 'num', 'The verify loop', 20, '01 · The verify loop', 'One verify loop: %s s becomes %s s.' % (sig(loop_b), sig(loop_o)), ['wl.cold'] + [i for _, _, i in LOOPS] + ['wl.tool_share'],
         ['Coding agents wait. In %s recorded Claude Code sessions, %s percent of the time was tool calls.' % (TS['sessions'], TS['toolpct']),
          'The agent edits, then checks: typecheck, lint, tests. That is one verify loop.',
          'On a plain Boat sandbox the loop takes %s seconds. On keel it takes %s seconds.' % (sig(loop_b), sig(loop_o)),
          'Same commands. Same outputs. The agent is not changed.'], do='Open on this slide. No press.',
         hero=LOOPHERO, cls='win', bar=bars(loop_b, loop_o), cap='typecheck + lint + tests after one edit · plain Boat sandbox, cold → keel',
         rows=[[nm, '%s s → %s s' % (sig(v), sig(c(i)['ours'] / 1000.0))] for nm, v, i in LOOPS])

V_, T_, L_, TR_, M_, RZ_ = 'warm.vitest_cov', 'warm.tsc_body', 'rw.lint_first_call', 'trace.vs_strace', 'mesh.first_contact', 'res.w2_full_source_edit'
HEAD.update(zoom='fade', src=src('three checks, measured one by one and added', g('wl.cold', r'\((\d+) vCPU\)', 'plain: one default sandbox (%s vCPU), cold, first run'), g(V_, r'(\d+) vCPU', 'keel: medians, %s vCPU'), at(V_)),
            card=dict(t='fleet', n=100, pct=TS['toolpct'], a='each agent: %s%% of a session is waiting on tool calls' % TS['toolpct'], b='%s recorded Claude Code sessions' % TS['sessions']))

# ---- 2. the stack: one tool call, top to bottom, one number per layer ----
mclo = re.search(r'(\d+) clones', c('sub.clone_vs_fork').get('claim') or '')
FORK = 'boat fork --wait' if '--wait' in (c('sub.clone').get('claim') or '') else 'boat fork'
def eqrow(i, label):
    f = frac(i); return [[label, f]] if f else []
LAY = [
    dict(k='router', id='memo.pipe', head='The router finds the tool call inside the shell line.', cap='5 real agent shell lines with pipes and redirects, summed · run as typed → routed',
         rows=eqrow('memo.pipe', 'outputs byte-identical'), proofs=['memo.pipe'],
         say=['How is that possible? Follow one tool call down the stack.', 'A router reads the shell line the agent typed and finds the tool call inside it.', 'The rest of the line runs for real. Five agent lines: %s becomes %s.' % (sb('memo.pipe'), so('memo.pipe'))]),
    dict(k='tests', id='warm.vitest_cov', head='After an edit, %s of %s test files run.' % (sig(c('warm.files_run')['ours']), sig(c('warm.files_run')['baseline'])), cap='the test suite after an edit, median · full cold run → files chosen by coverage',
         rows=eqrow('warm.vitest_cov', 'per-test verdicts equal'), proofs=['warm.vitest_cov', 'warm.files_run'],
         say=['Tests. We record which test files cover each line.', 'After an edit, %s of %s files run. That is the median.' % (sig(c('warm.files_run')['ours']), sig(c('warm.files_run')['baseline'])), '%s instead of %s.' % (so('warm.vitest_cov'), sb('warm.vitest_cov'))]),
    dict(k='type checker', id='warm.tsc_body', head='The type checker stays loaded between calls.', cap='typecheck after an edit, median · cold tsc → the program kept in memory',
         rows=eqrow('warm.tsc_body', 'outputs byte-identical') + [['cold start: tsc → native tsgo', pair('native.tsgo')]], proofs=['warm.tsc_body', 'native.tsgo'],
         say=['Typecheck. The checker stays loaded, with the program in memory.', '%s instead of %s.' % (so('warm.tsc_body'), sb('warm.tsc_body')), 'When it must start cold we use the native tsgo: %s instead of %s.' % (so('native.tsgo'), sb('native.tsgo'))]),
    dict(k='lint', id='rw.lint_first_call', head='Lint answers what is proven unchanged.', cap='lint after an edit, first call, median · real ESLint → keel-lint',
         rows=eqrow('rw.lint_first_call', 'outputs byte-identical to ESLint'), proofs=['rw.lint_first_call'],
         say=['Lint. Each file has a certificate of what its answer depends on.', 'If the edit is outside that, the answer is proven unchanged. Only edited files are linted.', '%s instead of %s.' % (so('rw.lint_first_call'), sb('rw.lint_first_call'))]),
    dict(k='read sets', id='trace.vs_strace', head='An eBPF tracer records every file a command reads.', cap='one full lint run, traced · strace → eBPF',
         rows=[['the same run, not traced', one('trace.overhead', 'baseline')]], proofs=['trace.vs_strace', 'trace.overhead'],
         say=['How do we know what an answer depends on? A tracer in the kernel records every file a command reads.', 'Under strace the lint run takes %s. Under our eBPF tracer, %s.' % (sb('trace.vs_strace'), so('trace.vs_strace')), 'Not traced at all: %s.' % sb('trace.overhead')]),
    dict(k='microVM clone', id='sub.clone', below=1, head='A new machine is a memory clone: %s.' % one('sub.clone'), cap='a new isolated machine · %s → Firecracker clone inside a Boat sandbox' % FORK,
         rows=([['%s clones on one sandbox' % mclo.group(1), '%s s' % sig(int(mclo.group(1)) * c('sub.clone_vs_fork')['ours'])]] if mclo else []), proofs=['sub.clone', 'sub.clone_vs_fork'],
         say=['Now below the process. Boat sandboxes have KVM, so we run Firecracker inside them.', 'A new isolated machine is a clone of a warm one, memory included: %s. %s takes %s.' % (so('sub.clone'), FORK, sb('sub.clone')),
              ('%s clones on one sandbox take %s seconds.' % (mclo.group(1), sig(int(mclo.group(1)) * c('sub.clone_vs_fork')['ours']))) if mclo else ''], do='One press. Live backup: DEMO_FORK=0 bash substrate/demo.sh'),
    dict(k='remote fork', id='mesh.first_contact', below=1, head='A warm process answers on another machine in %s.' % one('mesh.first_contact'), cap='first answer on a machine that holds nothing · boat fork of the template → remote fork',
         rows=[['4 machines at once, the slowest', one('mesh.demo')]], proofs=['mesh.first_contact', 'mesh.demo'],
         say=['The warm machine can move. A page server sends each memory page when it is first touched.', 'First answer on a machine that holds nothing: %s. With boat fork: %s.' % (so('mesh.first_contact'), sb('mesh.first_contact'))], do='One press. Live backup: bash mesh/demo.sh'),
    dict(k='checkpoint', id='res.w2_full_source_edit', below=1, head='An unmodified vitest resumes from a checkpoint.', cap='best case: full suite after an edit to a file that is read late · cold run → resumed',
         rows=eqrow('res.w2_full_source_edit', 'runs with equal output') + ([['the median of 6 edits: no gain', pair('res.w2_full_median')]] if ok('res.w2_full_median') else []), proofs=['res.w2_full_source_edit', 'res.w2_full_median'],
         say=['Last layer. We checkpoint a test run while it runs.', 'After an edit, vitest continues from the last checkpoint before that file was read. vitest is not modified.', 'Best case, a file that is read late: %s instead of %s. The median edit gains nothing yet.' % (so('res.w2_full_source_edit'), sb('res.w2_full_source_edit'))]),
]
SRCS = {
    'router': src(g('memo.pipe', r'\((\d+) cases', '%s agent command lines, summed'), at('memo.pipe'), 'memo.pipe'),
    'tests': src(g(V_, r'\((\d+) cases', '%s edits'), g(V_, r'(\d+) vCPU', '%s vCPU both sides'), at(V_), V_),
    'type checker': src(g(T_, r'median of (\d+) edits', 'median of %s edits'), g(T_, r'\((\d+) vCPU\)', '%s vCPU both sides'), at(T_), T_),
    'lint': src(g(L_, r'median of (\d+) mutants', 'median of %s seeded edits'), at(L_), L_),
    'read sets': src(g(TR_, r'median of (\d+) vs (\d+) runs', 'eBPF: median of %s runs · strace: %s run'), 'the same sandbox', at(TR_), TR_),
    'microVM clone': src(g('sub.clone', r'\((\d+) forks, median\)', 'median of %s forks'), 'both run the command true', at('sub.clone'), 'sub.clone'),
    'remote fork': src(g(M_, r'\(B, ([\d.]+) ms\)', 'target machine %s ms away'), at(M_), M_),
    'checkpoint': src(g(RZ_, r'(\d+)-vCPU microVM', '%s-vCPU microVM both sides'), at(RZ_), RZ_)}
FR = c('warm.files_run'); mck = re.search(r'checkpoint (\d+)/(\d+)', c(RZ_).get('claim') or ''); mre = re.search(r'reusable ([\d.]+)', c(RZ_).get('claim') or '')
MECH = {      # before and after of the same thing; drawn in js/deck.js
    'router': dict(t='line', pre='timeout 600 ', call='pnpm test:typecheck', post=' 2>&1 | tail -40', a='the rest of the line runs for real', b='the tool call inside it: answered by keel'),
    'tests': dict(t='dots', n=int(FR['baseline']), hit=int(FR['ours']), a='plain: all %s test files run' % sig(FR['baseline']), b='keel: the %s test files that cover the edit run' % sig(FR['ours'])),
    'type checker': dict(t='loaded', calls=3, a='plain: every call starts the checker and loads the program', b='keel: loaded once, then each call is only the check'),
    'lint': dict(t='dots', n=120, hit=1, sq=1, a='plain: every file is linted again', b='keel: the edited file is linted, the rest is proven unchanged'),
    'read sets': dict(t='reads', a='files one command read, recorded in the kernel', b='an edit outside them cannot change the answer'),
    'microVM clone': dict(t='pages', a='%s: a new machine, every memory page copied' % FORK, b='clone: pages are shared, a page is copied only when written'),
    'remote fork': dict(t='pages2', a='machine A: the memory of the warm process', b='machine B: a page arrives when it is first touched'),
    'checkpoint': dict(t='timeline', ck=int(mck.group(2)) if mck else 0, pos=float(mre.group(1)) if mre else 0.9, a='plain: the run starts again from zero', b='keel: continues from the last checkpoint before the edited file was read')}
bx = lambda j, name: dict(id='l%d' % j, name=name, v=less(LAY[j - 1]['id']))
MASTER = [[dict(name='agent'), dict(name='shell line'), bx(1, 'router'), bx(2, 'tests by coverage'), bx(3, 'types kept loaded'), bx(4, 'proven lint'), bx(5, 'memo of files read'), dict(name='the real command')],
          [bx(6, 'microVM clone'), bx(7, 'remote fork'), bx(8, 'checkpoint resume'), dict(name='Boat sandboxes, KVM inside', wide=1)]]
STACK = [S('l%d' % (j + 1), 2, 'stack', 'Stack %d of %d: %s' % (j + 1, len(LAY), l['k']), 12 if l['k'] == 'microVM clone' else 8 if l['k'] == 'router' else 10,
           '02 · %s · %d of %d' % ('Below the process' if l.get('below') else 'How is that possible', j + 1, len(LAY)), l['head'], l['proofs'], l['say'], do=l.get('do', 'One press. The call drops one layer.'),
           hero=pair(l['id']), cls='win', bar=bar(l['id']), cap=l['cap'], rows=l['rows'][:2], box='l%d' % (j + 1), card=MECH[l['k']], src=SRCS[l['k']], zoom='in') for j, l in enumerate(LAY)]

# ---- 3. measured end to end ----
MI = 'race.n10_14large' if 'race.n10_14large' in C else 'memo.micro_w3_14'
f10 = frac(MI); f10b = re.search(r'(\d+)\s*/\s*(\d+) after fs metadata', c(MI).get('equal_outputs') or '')
MICRO = S('micro', 3, 'num', '10 recorded agent sessions', 14, '03 · Measured · 10 agent sessions', '10 recorded agent sessions wait %s less on tools.' % less(MI), [MI],
          ['End to end. We replay 10 recorded agent sessions, every tool call.', 'Waiting on tools: %s becomes %s. %s less.' % (sb(MI), so(MI), less(MI)),
           ('%s calls give the same output.' % of(f10)) if f10 else ''],
          hero=pair(MI), cls='win', bar=bar(MI), cap='seconds waiting on tools, summed · one sandbox per agent → keel',
          rows=eqrow(MI, 'tool calls with identical output') + ([['identical when file-system metadata is ignored', f10b.group(1) + '/' + f10b.group(2)]] if f10b else []))
fin = ok('race.final')
RW, RC, RD = ('race.final', 'race.final_cpu', 'race.final_cost') if fin else ('race.n100_6large', 'race.n100_6large_cpu', 'race.n100_6large_cost')
m100 = None if fin else re.search(r'(\d+)\s*/\s*(\d+) sessions', (C[RD].get('claim') or '') + ' ' + (C[RD].get('short') or ''))
N100 = None
if win(RW):
    rows = ([['CPU of the tool processes', pair(RC)]] if ok(RC) else []) + ([['cost at Boat list price', pair(RD)]] if ok(RD) else []) + eqrow(RW, 'tool calls with equal output')
    N100 = S('n100', 3, 'num', '100 agents', 14, '03 · Measured · 100 agents', '100 agents wait %s less on tools.' % less(RW), [RW, RC, RD],
             ['100 agents at once.', 'Waiting on tools: %s becomes %s.' % (sb(RW), so(RW)), ('CPU: %s becomes %s.' % (sb(RC), so(RC))) if ok(RC) else '', ('Cost: %s becomes %s.' % (sb(RD), so(RD))) if ok(RD) else ''],
             hero=pair(RW), cls='win', bar=bar(RW), cap='seconds waiting on tools, summed · 100 sandboxes → keel', rows=rows[:3])
elif ok(RC) and win(RC):
    cw = ok(RD) and win(RD)
    rows = ([['cost at Boat list price', pair(RD)]] if cw else []) + ([['sessions keel finished in the time limit', '%s of %s' % m100.groups()]] if m100 else [])
    N100 = S('n100', 3, 'num', '100 agents', 14, '03 · Measured · 100 agents', '100 agents use %s less CPU%s.' % (less(RC), (' and cost %s less' % pct_less(RD)) if cw else ''), [RC, RD, RW],
             ['100 agents at once. keel ran them on 6 machines instead of 100.', 'CPU: %s becomes %s.' % (sb(RC), so(RC)), ('Cost at list price: %s becomes %s.' % (sb(RD), so(RD))) if cw else '',
              ('keel finished %s of %s sessions in the time limit.' % m100.groups()) if m100 else ''],
             hero=pair(RC), cls='win', bar=bar(RC), cap='CPU of the tool processes · 100 sandboxes → keel on 6 machines', rows=rows[:3])
G = 'gen.v3_sessions'
PYD = S('second', 3, 'num', 'A second stack', 12, '03 · Measured · a second stack', 'The same core on a Python repo: %s less waiting.' % less(G), [G, 'gen.v3_cost'],
        ['A second stack: pydantic, a Python repo. The same core and a small pytest plugin.', '10 agent sessions: %s becomes %s.' % (sb(G), so(G)), 'Cost at list price: %s becomes %s.' % (sb('gen.v3_cost'), so('gen.v3_cost'))],
        hero=pair(G), cls='win', bar=bar(G), cap='pydantic, 10 agent sessions, seconds waiting on tools · one sandbox per agent → keel',
        rows=[['cost at Boat list price', pair('gen.v3_cost')]] + eqrow(G, 'test verdicts equal'))
if N100 is None: MICRO['secs'] += 7; PYD['secs'] += 7
MICRO.update(zoom='out', src=src(g(MI, r'(\d+) like-for-like tool calls', 'the same %s tool calls on both sides'), g(MI, r'(\d+) x large vs (\d+) x default', 'keel: %s large machines · plain: %s default sandboxes'), g(MI, r'sessions finished baseline (\d+/\d+), keel (\d+/\d+)', 'sessions finished: plain %s, keel %s'), at(MI), MI))
if N100: N100.update(zoom='fade', src=src(g(RW, r'(\d+) x default', '%s default sandboxes') + g(RW, r'on (\d+) large \((\d+) vCPU\)', ' → %s large machines (%s vCPU)'), g(RW, r'(\d+)-min deadline', '%s-minute limit'), at(RW), N100['proofs'][0]))
PYD.update(zoom='fade', src=src(g('gen.v3_cost', r'baseline (\d+) default sandboxes, keel (\d+) large', '%s default sandboxes → %s large machine'), at(G), G))

# ---- 4. where keel loses, and the ask ----
P95 = 'warm.vitest_cov_p95'
LROWS = ([['100 agents on %s, waiting on tools' % ('the final fleet' if fin else '6 machines'), pair(RW)]] if lost(RW) else []) + [['node in a clone, against a plain process', pair('sub.clone_vs_process')], ['first race: one machine, no warm handlers', pair('race.n10_xlarge')]]
LOSS = S('loss', 4, 'num', 'Where keel loses', 10, '04 · Where keel loses', 'When one edit reaches many tests, keel is slower than a cold run.', [P95] + ([RW] if lost(RW) else []) + ['sub.clone_vs_process', 'race.n10_xlarge'],
         ['Where keel loses.', 'When one edit reaches many tests, we run them all on warm workers. The slowest 5 percent of edits: %s against %s cold.' % (so(P95), sb(P95)),
          ('100 agents on 6 machines queued: %s waiting against %s.' % (so(RW), sb(RW))) if lost(RW) else '', 'And a clone pays for its first writes.'],
         hero=pair(P95), cls='loss', bar=bar(P95), cap='tests after an edit, the slowest 5% of edits · cold run → keel', rows=LROWS[:3])
LOSS.update(zoom='fade', src=src(g(P95, r'Same (\d+) cases', '%s edits'), g(P95, r'p95 (\d+) files', 'the slowest 5%% reach %s or more test files'), g(P95, r'(\d+) warm workers', '%s warm workers') + g(P95, r'on (\d+) vCPU', ' against %s vCPU cold'), at(P95), P95))
NT = 'sub.native_touch_overhead'
ASK = S('ask', 4, 'num', 'The ask', 10, '04 · What we would ask Boat for', 'We would ask Boat for a fork that carries memory.', ['sub.clone', NT],
        ['What we would ask Boat for: a fork that carries memory.', '%s takes %s. Our clone inside the sandbox takes %s.' % (FORK, sb('sub.clone'), so('sub.clone')),
         'But inside a sandbox, nested paging makes each copy-on-write fault %s dearer than on bare metal. The platform can do this better than we can.' % less(NT)],
        hero=pair('sub.clone'), cls='win', bar=bar('sub.clone'), cap='a new isolated machine · %s → a memory clone inside the sandbox' % FORK,
        rows=[['a 4 KiB copy-on-write fault under nested paging, against bare metal', less(NT) + ' dearer']])

ASK.update(zoom='fade', src=SRCS['microVM clone'])

# ---- 5. the demo pair: live/demo/pair.mp4 (copied into deck/media) and live/demo/card.json (written by live/pair.py card) ----
def demo():      # KEEL_CARD=<file> pins another card (e.g. live/demo/card-pair3.json); the recording is pair.mp4, else <run>.mp4, else the newest pair*.mp4
    import glob as _g
    out = dict(video=None, card=None)
    DD = os.environ.get('KEEL_DEMO') or ROOT + '/live/demo'; src = DD + '/pair.mp4'
    try: out['card'] = json.load(open(os.environ.get('KEEL_CARD') or DD + '/card.json'))
    except Exception as e: sys.stderr.write('live/demo/card.json not read (%s): the headline and the last slide use the verify loop\n' % (str(e)[:80],))
    if not os.path.exists(src):
        alt = [DD + '/%s.mp4' % (out['card'] or {}).get('run')] + sorted(_g.glob(DD + '/pair*.mp4'), key=os.path.getmtime, reverse=True)
        src = next((a_ for a_ in alt if os.path.exists(a_)), src)
    dst = HERE + '/media/pair.mp4'
    if os.path.exists(src):
        os.makedirs(HERE + '/media', exist_ok=True)
        if not os.path.exists(dst) or os.path.getmtime(dst) < os.path.getmtime(src) or os.path.getsize(dst) != os.path.getsize(src): shutil.copyfile(src, dst)
        out['video'] = 'media/pair.mp4'; out['videoSrc'] = os.path.basename(src)
    elif os.path.exists(dst): out['video'] = 'media/pair.mp4'; out['videoSrc'] = 'deck/media/pair.mp4 (kept from an earlier build)'
    return out


def money(v): return '$' + (('%.2f' % v) if v >= 1 else sig(v))
DEMO = demo(); K = DEMO['card'] or {}
DEMOSTEP = S('demo', 5, 'demo', 'Demo: two Claude Code agents, one ticket', 14, '05 · Demo · same model, same ticket, same rule', 'Two Claude Code agents fix the same three bugs.', [i for _, _, i in LOOPS],
             ['Two real Claude Code agents. Same model, same ticket: three small bugs.', 'Same rule in both prompts: after every edit, run typecheck, lint and the full test suite.', 'Left: plain Boat. Right: keel.'],
             do='Switch to the two terminals (bash live/demo.sh). If the live pair fails: D plays the recording. → goes to the last slide.',
             left='plain Boat · one sandbox, every call cold', right='keel · the same agent, the same ticket', cmds=['pnpm test:typecheck', 'pnpm test:code', 'pnpm test:app --watch=false'], zoom='fade',
             line=(VARS.get('demo_task') or 'The ticket: three small bugs, fixed in order. The rule in both prompts: after every edit run typecheck, lint and the full test suite.'))
CARDPROOF = None
if K.get('time_plain') and K.get('time_keel'):
    tp, tk = K['time_plain'], K['time_keel']; w = K.get('tool_wait') or {}; p1 = K.get('per_1000') or {}; kw_ = tk < tp
    rows = []
    if w.get('plain') is not None and w.get('keel') is not None: rows.append(['waited on tools', '%s s → %s s' % (sig(w['plain']), sig(w['keel']))])
    if p1.get('plain') is not None and p1.get('keel_per_use') is not None: rows.append(['1,000 agent tasks, keel billed per use', money(p1['plain']) + ' → ' + money(p1['keel_per_use'])])
    if p1.get('plain') is not None and p1.get('keel_whole') is not None: rows.append(['1,000 agent tasks, keel billed as the whole machine', money(p1['plain']) + ' → ' + money(p1['keel_whole'])])
    unfinished = '' if (K.get('plain_done') and K.get('keel_done')) else ' · one side had not finished when this was recorded'
    END = S('end', 5, 'num', 'Time and cost', 6, '05 · Demo · time and cost', 'The same ticket: %s s on plain Boat, %s s on keel.' % (sig(tp), sig(tk)), ['live/demo/card.json', 'sub.clone'],
            ['Time to done: %s seconds against %s.' % (sig(tk), sig(tp)), ('For 1,000 agent tasks: %s against %s.' % (rows[1][1].split(' → ')[1], rows[1][1].split(' → ')[0])) if len(rows) > 1 else '',
             '100 agents forked from one commit: the opening suite runs once, not 100 times.', 'Thank you.'], do='One press after the demo.',
            hero='%s s → %s s' % (sig(tp), sig(tk)), cls='win' if kw_ else 'loss', bar=bars(tp, tk), cap='time to done · two Claude Code agents, same model, same ticket' + unfinished, rows=rows[:3],
            note='100 agents forked from one commit: the opening suite and type check run once, not 100 times.')
    CARDPROOF = dict(id='live/demo/card.json', short='The demo pair: plain Boat against keel, the same ticket', claim='Written by live/pair.py at the end of the run %s: time to done, seconds waited on tools, machine-seconds and Boat list price for both sides. Solved (cold recheck): plain %s, keel %s.%s' % (K.get('run'), K.get('solved_plain'), K.get('solved_keel'), (' Note from the card: ' + str(K['notes'][0])[:300]) if isinstance(K.get('notes'), list) and K['notes'] else ''),
                     base=sig(tp), ours=sig(tk), unit='s to done', eq='', file='live/demo/card.json', rerun='bash live/demo.sh', at=time.strftime('%Y-%m-%dT%H:%MZ', time.gmtime(K.get('written') or 0)), verdict='win' if kw_ else 'loss', status='measured')
else:
    END = S('end', 5, 'num', 'Close', 6, '05 · keel', 'The tool call is the unit. Not the VM.', ['wl.cold'] + [i for _, _, i in LOOPS],
            ['The tool call is the unit. Not the VM.', 'One verify loop: %s seconds becomes %s.' % (sig(loop_b), sig(loop_o)), 'Thank you.'], do='One press after the demo.',
            hero=LOOPHERO, cls='win', bar=bars(loop_b, loop_o), cap='one verify loop · plain Boat sandbox, cold → keel', rows=[])

END['zoom'] = 'fade'
if VARS.get('repo_url'):
    END['repo'] = VARS['repo_url']
    if os.path.exists(HERE + '/media/qr.svg'): END['qr'] = re.sub(r'<\?xml[^>]*\?>|<!DOCTYPE[^>]*>', '', open(HERE + '/media/qr.svg').read())
    elif os.path.exists(HERE + '/media/qr.png'): END['qr'] = '<img src="media/qr.png" alt="">'

# ---- charts drawn by the charts agent: deck/charts/manifest.json (id, file, headline, source, claim ids), inlined ----
CHARTS = []
try:
    man = json.load(open(HERE + '/charts/manifest.json')); man = (man.get('charts') or man.get('items') or []) if isinstance(man, dict) else man
    for m in man:
        f = HERE + '/charts/' + os.path.basename(m.get('file') or '')
        if os.path.exists(f): CHARTS.append(dict(id=m.get('id'), svg=re.sub(r'<\?xml[^>]*\?>|<!DOCTYPE[^>]*>', '', open(f).read()), head=m.get('headline') or m.get('headline_sentence') or '', source=m.get('source') or m.get('source_line') or '', claims=m.get('claims') or m.get('claim_ids') or []))
except Exception as e: sys.stderr.write('deck/charts/manifest.json not read (%s): number slides use the plain layout\n' % (str(e)[:60],))
GFX = {}
def gfx_for(s, main, as_slide=False, pick=None):      # G shows the measured chart of a step; a number slide can be the chart itself
    cand = [k for k in CHARTS if k['id'] == pick] if pick else sorted([k for k in CHARTS if main in k['claims']], key=lambda k: len(k['claims']))
    if not cand: return
    k = cand[0]; GFX[k['id']] = k['svg']; s['g'] = k['id']
    if as_slide:
        s.update(kind='chart', chart=k['id'])
        if pick and k['head']: s['head'] = k['head']
def chart_for(s, main):
    cand = sorted([k for k in CHARTS if main in k['claims'] and not k.get('used')], key=lambda k: len(k['claims']))
    return None
gfx_for(HEAD, 'wl.cold')
for s_, l_ in zip(STACK, LAY): gfx_for(s_, l_['id'])
gfx_for(MICRO, MI)
if N100: gfx_for(N100, N100['proofs'][0])
gfx_for(PYD, G, as_slide=True)
gfx_for(LOSS, P95, as_slide=True, pick='losses')
gfx_for(ASK, 'sub.clone')

# ---- questions for the 2 minutes after the pitch: docs/qa.md when it exists, else short cards filled from claims ----
def qa_md(p):
    out = []; cur = None
    for ln in open(p).read().split('\n'):
        t = ln.strip(); m = re.match(r'^(?:#{1,4}\s+|\*\*|Q\d*[:.)]\s*|\d+[.)]\s+)(.+?\?)\**\s*$', t)
        if m: cur = dict(q=re.sub(r'^Q\d*[:.)]\s*', '', m.group(1)).strip('* '), a=[], proofs=[]); out.append(cur)
        elif cur is not None and t and not t.startswith('#'):
            t = re.sub(r'^(?:[-*]\s+|A[:.]\s*)', '', t).replace('**', '').replace(chr(96), '')
            cur['proofs'] += [i for i in re.findall(r'\b[a-z]+\.[a-z0-9_]+\b', t) if i in C]
            t = ' '.join(p_ for p_ in re.split(r'(?<=[.;])\s+', t) if 'pending' not in p_).strip().rstrip(';')
            t = re.sub(r'\s*\(((?:[a-z]+\.[a-z0-9_]+(?:, )?)+)\)', '', t).replace(' ,', ',').replace(' .', '.')
            if t and len(cur['a']) < 5: cur['a'].append(t if t.endswith(('.', '?', '!')) else t + '.')
    return [q for q in out if q['a']]
QA = []; QASRC = 'claims (docs/qa.md not written yet)'
try:
    QA = qa_md(ROOT + '/docs/qa.md'); QASRC = 'docs/qa.md'
except Exception: pass
if not QA:
    LC = 'live.cost'
    QA = [dict(q='Is it sound?', a=['Each fast answer was compared with the real command.', 'Typecheck: %s outputs byte-identical. Lint: %s. Tests: %s per-test verdicts equal.' % (frac(T_), frac(L_), frac(V_)), 'What keel cannot prove, it runs for real.'], proofs=[T_, L_, V_]),
          dict(q='What does it cost at 1 agent?', a=([('One live agent, one ticket: %s.' % pair(LC))] if ok(LC) else []) + ['At 1 agent keel holds a whole large machine.', '100 agents: %s.' % pair(RD)], proofs=([LC] if ok(LC) else []) + [RD]),
          dict(q='What would Boat have to change?', a=['A fork that carries memory.', '%s: %s. A clone inside the sandbox: %s.' % (FORK, one('sub.clone', 'baseline'), one('sub.clone')), 'Under nested paging a copy-on-write fault is %s dearer than on bare metal.' % less(NT)], proofs=['sub.clone', NT]),
          dict(q='Does it work on another stack?', a=['pydantic, Python, the same 10 sessions: %s waiting on tools.' % pair(G), 'The core that picks tests by coverage is shared. The pytest part is a plugin.'], proofs=[G]),
          dict(q='Why not a bigger sandbox?', a=['The cold side already ran on 16 vCPU.', 'Tests: %s. Typecheck: %s.' % (pair(V_), pair(T_)), 'More cores do not remove starting and loading the tool.'], proofs=[V_, T_])]
QA = QA[:8]

# ---- terminal takes per deep layer (V on a stack step): /home/ubuntu/work/keel-video/takes, optional, never in the 3:00 path ----
TAKES = os.environ.get('KEEL_TAKES') or os.path.dirname(ROOT) + '/keel-video/takes'
CLIPS = {}
def clip_step(name):
    n = name.lower()
    for keys, sid in ((('clone', 'substrate'), 'l6'), (('mesh', 'remote', 'fork'), 'l7'), (('resume', 'checkpoint'), 'l8'), (('rout', 'memo', 'pipe', 'call'), 'l1'), (('test',), 'l2'), (('type', 'tsc'), 'l3'), (('lint',), 'l4'), (('trace',), 'l5')):
        if any(k_ in n for k_ in keys): return sid
def add_clip(name, path, title=''):
    sid = clip_step(name)
    if not sid or sid in CLIPS or not os.path.exists(path): return
    if path.endswith('.cast'):
        if os.path.getsize(path) > 400000: return
        raw = open(path).read()
        if re.search(r'(?i)bearer|authorization:|api[_-]?key|secret|_TOKEN=', raw): sys.stderr.write('take %s skipped: looks like it prints a credential\n' % name); return
        ev = []
        for ln in raw.split('\n')[1:]:
            try: e = json.loads(ln)
            except Exception: continue
            if len(e) == 3 and e[1] == 'o': ev.append([round(e[0], 2), e[2]])
        if ev: CLIPS[sid] = dict(name=name, title=title, cast=ev)
    elif path.endswith(('.mp4', '.webm')):
        os.makedirs(HERE + '/media/clips', exist_ok=True); dst = HERE + '/media/clips/' + os.path.basename(path)
        if not os.path.exists(dst) or os.path.getsize(dst) != os.path.getsize(path): shutil.copyfile(path, dst)
        CLIPS[sid] = dict(name=name, title=title, video='media/clips/' + os.path.basename(path))
try:
    tm = json.load(open(TAKES + '/manifest.json')); tm = (tm.get('takes') or tm.get('clips') or tm.get('items') or list(tm.values())) if isinstance(tm, dict) else tm
    for m in tm:
        if isinstance(m, dict):
            f = m.get('mp4') or m.get('video') or m.get('file') or m.get('cast') or ''
            add_clip(str(m.get('id') or m.get('name') or m.get('layer') or f), f if os.path.isabs(f) else TAKES + '/' + os.path.basename(f), m.get('title') or m.get('headline') or m.get('what') or '')
except Exception: pass
import glob as _glob
for f in sorted(_glob.glob(TAKES + '/*.cast')): add_clip(os.path.basename(f)[:-5], f)
for s_ in STACK:
    if s_['id'] in CLIPS: s_['clip'] = s_['id']

STEPS = [HEAD] + STACK + [MICRO] + ([N100] if N100 else []) + [PYD, LOSS, ASK, DEMOSTEP, END]

# ---- storyboard v4 (lead, 14:20 UTC): 6 slides. title, problem, headline, THE ZOOM (5 camera stops in one 3D scene),
# scale with one grey line on where it loses, live + end card. A slide is one headline, at most one number, the scene.
# Every figure below is taken from the steps above, so from claims.json. Tables, losses, proofs and answers live in the overlays.
L = {s_['id']: s_ for s_ in STACK}
def S2(src, sid, ch, title, secs, head, **kw):
    d = dict(id=sid, ch=ch, kind='scene', title=title, secs=secs, label=title, head=head, cls='win', proofs=list(src.get('proofs', [])), say=list(src['say']), do='One press.')
    for k_ in ('g', 'clip'):
        if src.get(k_): d[k_] = src[k_]
    d.update(kw); return d
tfm = re.search(r'(\d+) of (\d+) test files', L['l2']['head'])
T1 = S2(END, 'title', 1, 'Title', 8, 'The tool call is the unit, not the VM.', kind='title', cam='title', dim=1, proofs=[], say=['This is keel.', 'The tool call is the unit. Not the VM.'], do='Open on this slide. No press.')
T2 = S2(HEAD, 'problem', 1, 'The problem', 12, "of an agent's time is waiting on tool calls.", hero='%s%%' % HEAD['card']['pct'], big=1, cls='plain', cam='problem', dim=.9, proofs=['wl.tool_share'], say=HEAD['say'][:1])
T3 = S2(HEAD, 'head', 1, 'The verify loop', 16, 'One verify loop after an edit.', hero=HEAD['hero'], big=1, cam='head', dim=1, say=HEAD['say'][1:])
if CARDPROOF:      # lead 14:36: the headline is the real pair from live/demo/card.json; the verify loop stays in the proof (Enter) and on G
    T3 = S2(HEAD, 'head', 1, 'The real pair', 16, 'Same ticket, two real agents.', hero=END['hero'], cls=END['cls'], big=1, cam='head', dim=1, proofs=['live/demo/card.json'] + HEAD['proofs'],
            say=['The agent edits, then checks: typecheck, lint, tests.', 'Same ticket, two real agents. Plain Boat: %s seconds. keel: %s seconds.' % (sig(K['time_plain']), sig(K['time_keel'])), 'Same commands. The agent is not changed.'],
            do='One press.' + ((' If asked: ' + str(K['notes'][0])[:300]) if isinstance(K.get('notes'), list) and K['notes'] else ''))
Z = [S2(L['l2'], 'l2', 2, 'Zoom 1 of 5: tests', 16, '%s of %s test files run.' % tfm.groups(), say=L['l1']['say'][:1] + L['l2']['say'], proofs=L['l2']['proofs'] + L['l1']['proofs']),
     S2(L['l3'], 'l3', 2, 'Zoom 2 of 5: type checker', 14, 'The checker stays loaded.', say=L['l3']['say'][:2] + L['l4']['say'][:1] + L['l4']['say'][2:3], proofs=L['l3']['proofs'] + L['l4']['proofs']),
     S2(L['l6'], 'l6', 2, 'Zoom 3 of 5: a new machine', 14, 'A new machine.', say=L['l6']['say'][:2]),
     S2(L['l7'], 'l7', 2, 'Zoom 4 of 5: another host', 14, 'On another host.'),
     S2(L['l8'], 'l8', 2, 'Zoom 5 of 5: resume', 12, 'Resumed mid-run.', say=L['l8']['say'][:1] + L['l8']['say'][2:3])]
for z_ in Z: z_.update(hero=L[z_['id']]['hero'], cam=z_['id'], dim=1, do='One press. The camera flies to the next stop.')
Z[0]['viz'] = dict(k='tests', n=L['l2']['card']['n'], hit=L['l2']['card']['hit'])
def agents(t): return re.search(r'\d+', t).group(0) + ' agents'
def per_agent(i):      # the per-agent mean of the same run, read from the claim's result file (table.md, line "(a) tool-wait per agent session ...")
    try:
        m_ = re.search(r'tool-wait per agent session.*?baseline mean ([\d.]+) s.*?keel mean ([\d.]+) s', open(ROOT + '/' + C[i]['result_file']).read())
        return float(m_.group(1)), float(m_.group(2))
    except Exception: return None
def srow(name, i, summed, bar_, cpu=False):
    pa = None if cpu else per_agent(i)
    if pa: return dict(name=name, what='waiting on tools, per agent', pair='%s s → %s s' % (sig(pa[0]), sig(pa[1])), bar=bars(pa[0], pa[1]), pa=1)
    return dict(name=name, what='CPU used by tools' if cpu else 'waiting on tools, summed', pair=summed, bar=bar_)
SROWS = [srow(agents(MICRO['title']), MI, MICRO['hero'], MICRO['bar'])]
if N100: SROWS.append(srow(agents(N100['title']), N100['proofs'][0], N100['hero'], N100['bar'], N100['cap'].startswith('CPU')))
SCSAY = MICRO['say'][:2] + (N100['say'][:2] if N100 else [])
if all(r_.get('pa') for r_ in SROWS): SCSAY = ['End to end. We replay recorded agent sessions, every tool call.'] + ['%s: each waits %s seconds on tools instead of %s.' % (r_['name'], r_['pair'].split(' → ')[1][:-2], r_['pair'].split(' → ')[0][:-2]) for r_ in SROWS]
if ok(RD) and lost(RD): LINE, LSAY, LPR = 'Where it loses: cost at 100 agents, %s per run.' % pair(RD), 'Where it loses: cost. %s per run against %s.' % (so(RD), sb(RD)), [RD]
else: LINE, LSAY, LPR = 'Where it loses: an edit that reaches many tests, %s.' % LOSS['hero'], LOSS['say'][1], [P95]
SC = S2(MICRO, 'scale', 3, 'At scale, and where it loses', 24, 'At scale.', kind='scale', rows=SROWS, cam='out', dim=0, hero='',
        line=LINE,
        proofs=MICRO['proofs'] + (N100['proofs'] if N100 else []) + [p_ for p_ in LPR + LOSS['proofs'] if p_ not in MICRO['proofs'] and not (N100 and p_ in N100['proofs'])], say=SCSAY + [LSAY], do='One press. X shows every loss, G the measured chart.')
if 'agents-time-cost' in GFX: SC['g'] = 'agents-time-cost'
LIVE = S2(DEMOSTEP, 'demo', 5, 'Now live', 38, 'Now live.', cam='title', dim=1, hero='', do=DEMOSTEP['do'])
ENDC = S2(END, 'end', 5, 'Close', 12, 'The tool call is the unit, not the VM.', kind='title', cam='head', dim=1, hero='', do='One press after the demo. Q opens the question cards, X the losses, Enter the proof.')
for k_ in ('repo', 'qr'):
    if END.get(k_): ENDC[k_] = END[k_]
STEPS = [T1, T2, T3] + Z + [SC, LIVE, ENDC]



PROOF = {}
for q_ in QA: [c(i) for i in q_['proofs']]
for i in USED:
    k = C[i]
    PROOF[i] = dict(id=i, short=k.get('short') or '', claim=(k.get('claim') or '')[:330], base=sig(k.get('baseline')) if k.get('baseline') is not None else '', ours=sig(k.get('ours')) if k.get('ours') is not None else '',
                    unit=k.get('unit') or '', eq=(k.get('equal_outputs') or '')[:150], file=k.get('result_file') or '', rerun='bash claims/run.sh ' + i,
                    at=k.get('measured_at') or '', verdict=k.get('verdict') or '', status=k.get('status') or '')
if CARDPROOF: PROOF[CARDPROOF['id']] = CARDPROOF
for s in STEPS: s['proofs'] = [p for p in s['proofs'] if p in PROOF]

total = sum(s['secs'] for s in STEPS)
data = dict(built=time.strftime('%Y-%m-%dT%H:%M:%SZ', time.gmtime()), claimsBuilt=doc.get('built'), total=total, steps=STEPS, master=MASTER, repo=VARS.get('repo_url') or '', gfx=GFX, qa=QA, qaSrc=QASRC, clips=CLIPS, proof=PROOF, demo=dict(video=DEMO['video'], card=bool(DEMO['card'])), finalMeasured=fin)
os.makedirs(HERE + '/js', exist_ok=True)
open(HERE + '/js/data.js', 'w').write('/* generated by deck/build.py from claims/claims.json (%s); do not edit */\nwindow.DECK = %s;\n' % (doc.get('built'), json.dumps(data, ensure_ascii=False, indent=1)))

# ---- NOTES.md ----
mm = lambda s: '%d:%02d' % (s // 60, s % 60)
L = ['# keel deck: speaker notes', '',
     'Generated by §python3 deck/build.py§ from claims/claims.json (claims built %s). Edit the words in deck/build.py, not here: every number is filled from a claim id.' % doc.get('built'), '',
     'Open §deck/index.html?present=1§ in Chrome (file:// works), or §cd deck && python3 -m http.server 8765§ and http://127.0.0.1:8765/?present=1.', '',
     'Keys: → or space = next step, ← = back, Enter = proof (claim id, result file, rerun command; ↑ ↓ pick the claim), Esc = close, W = notes window (timer, step, these sentences), N = notes on top, T = timer to zero, F = full screen, 1-5 = jump to a chapter, X = where keel loses (X again = back), Q = question cards for the Q&A (1-6 or ↑ ↓ pick one), G = the measured chart of this step, V = terminal take of this layer (when one exists), D = recording of the demo pair (safety net), L = open the live demo.', '',
     'Present mode shows no counter, timer or key hints on the slides. The timer is in the notes window: it starts on the first press and turns red at 3:00.', '', '| # | step | chapter | seconds | clock |', '|---|---|---|---|---|']
t = 0
for i, s in enumerate(STEPS):
    L.append('| %d | %s | %d | %d s | %s-%s |' % (i + 1, s['title'], s['ch'], s['secs'], mm(t), mm(t + s['secs']))); t += s['secs']
L += ['| | total | | %d s | %s |' % (total, mm(total)), '']
t = 0
for i, s in enumerate(STEPS):
    L += ['## %d. %s' % (i + 1, s['title']), '', 'On the slide: %s%s' % (s['head'], (' ' + s['hero']) if s.get('hero') else ''), '', 'Time: %d s (%s-%s). Claims: %s.' % (s['secs'], mm(t), mm(t + s['secs']), ', '.join('§%s§' % p for p in s['proofs']) or '-'), '']
    L += ['- ' + q for q in s['say']] + ['', 'Do: ' + s['do'], '']; t += s['secs']
open(HERE + '/NOTES.md', 'w').write('\n'.join(L).replace('§', chr(96)))
print('charts on G: %s | chart slides: %s | Q&A: %d cards from %s | takes: %s' % (len(GFX), [s['id'] for s in STEPS if s['kind'] == 'chart'], len(QA), QASRC, sorted(CLIPS) or 'none'))
print('deck/js/data.js + deck/NOTES.md: %d steps, %d s, %d claims, final race %s, demo video %s, card %s' % (len(STEPS), total, len(USED), 'measured' if fin else 'pending', DEMO['video'] or 'missing', 'read' if DEMO['card'] else 'missing'))
