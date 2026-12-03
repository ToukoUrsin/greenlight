#!/usr/bin/env python3
"""deck2/build.py: the ONE build step. Reads claims/claims.json (+ deck/charts/manifest.json, live/demo/card.json when present)
and writes deck2/js/data.js. No figure is typed in the deck: every number on a slide comes from here.
    python3 deck2/build.py            # numbers only (fast)
    python3 deck2/build.py --bundle   # also rebuild js/three.bundle.js from vendor/three (needs esbuild)
Repo URL on the end card: env KEEL_REPO_URL, else deck2/config.json {"repo_url": ...}, else git remote."""
import json, os, re, subprocess, sys, glob
from decimal import Decimal, ROUND_HALF_UP
HERE = os.path.dirname(os.path.abspath(__file__)); ROOT = os.path.dirname(HERE)

def load(p):
    try: return json.load(open(os.path.join(ROOT, p)))
    except Exception: return None
CJ = load('claims/claims.json') or {'claims': [], 'aliases': {}}
C = {c['id']: c for c in CJ['claims']}; AL = CJ.get('aliases', {})
MAN = {m['id']: m for m in (load('deck/charts/manifest.json') or [])}
CARD = load('live/demo/card.json')
CFG = {}
try: CFG = json.load(open(os.path.join(HERE, 'config.json')))
except Exception: pass

def claim(i):
    c = C.get(AL.get(i, i))
    return c if c and c.get('status') == 'measured' else None
def num(c, k):
    v = c.get(k) if c else None
    return v if isinstance(v, (int, float)) else None

def q(x, places):
    return Decimal(str(x)).quantize(Decimal(1).scaleb(-places), rounding=ROUND_HALF_UP)
def sig(x, n=3):
    d = Decimal(str(x))
    if d == 0: return '0'
    e = d.adjusted(); d = d.quantize(Decimal(1).scaleb(e - n + 1), rounding=ROUND_HALF_UP)
    s = '{:,f}'.format(d)
    return s.rstrip('0').rstrip('.') if '.' in s else s
def secs(x):
    if x >= 100: return sig(x, 3)
    if x >= 1: return '{:,f}'.format(q(x, 1))
    return '{:,f}'.format(q(x, 2))
def millis(x):
    return sig(x, 2) if x < 100 else sig(x, 3)
def to_ms(v, unit):
    u = (unit or '').strip().split(' ')[0]
    return v * 1000.0 if u == 's' else v
def pair_ms(b, o):
    """same unit on both sides: seconds unless keel's side is under 0.1 s"""
    vals = [v for v in (b, o) if v is not None]
    if not vals: return None
    if min(vals) >= 100: f = lambda v: None if v is None else secs(v / 1000.0) + ' s'
    else: f = lambda v: None if v is None else millis(v) + ' ms'
    return {'base': f(b), 'ours': f(o)}
def pair(i):
    c = claim(i)
    if not c: return None
    b, o = num(c, 'baseline'), num(c, 'ours')
    return pair_ms(None if b is None else to_ms(b, c['unit']), None if o is None else to_ms(o, c['unit']))
def frac(i):
    c = claim(i); m = re.match(r'\s*(\d+/\d+)', (c or {}).get('equal_outputs') or '')
    return m.group(1) if m else None
def nice(v): return '{:,}'.format(int(v)) if float(v).is_integer() else '{:,}'.format(v)
def proof(*ids):
    out = []
    for i in ids:
        c = C.get(AL.get(i, i))
        if not c: continue
        if c.get('status') != 'measured':
            out.append({'id': i, 'fig': 'pending', 'eq': ''}); continue
        b, o, u = c.get('baseline'), c.get('ours'), c.get('unit') or ''
        if isinstance(b, (int, float)) and isinstance(o, (int, float)): fig = '{:,} → {:,} {}'.format(b, o, u)
        elif isinstance(o, (int, float)): fig = '%s %s' % (nice(o), u)
        else: fig = (c.get('claim') or '')
        eq = (c.get('equal_outputs') or '').split(';')[0]
        out.append({'id': c['id'], 'fig': fig[:120], 'eq': '' if eq in ('-', 'n/a') else eq[:70], 'verdict': c.get('verdict', '')})
    return out

steps = []
def add(**k): steps.append(k)

# 1 title
add(id='title', kind='title', head='keel', sub='The tool call is the unit, not the VM.', proof=[])

# 2 problem
ts = claim('wl.tool_share')
add(id='problem', kind='hero', hero=('%d%%' % ts['toolpct']) if ts and 'toolpct' in ts else None,
    sub="of an agent's time is waiting for checks.", proof=proof('wl.tool_share'))

# 3 headline: one verify loop (plain sandbox cold vs keel), tests + typecheck + lint added up
loop = None
vt, tc, li = claim('warm.vitest_cov'), claim('warm.tsc_body'), claim('rw.lint_first_call')
plain = None
m = MAN.get('verify-loop')
if m and 'plain' in m.get('values', {}): plain = sum(m['values']['plain'].values())
else:
    wc = claim('wl.cold')
    if wc:
        got = [re.search(k + r'[^;]*? ([\d.]+)/', wc['claim']) for k in ('test:typecheck', 'test:app', 'test:code')]
        if all(got): plain = sum(float(g.group(1)) for g in got)
if plain and vt and tc and li:
    ours_ms = sum(to_ms(num(c, 'ours'), c['unit']) for c in (vt, tc, li))
    loop = pair_ms(plain * 1000.0, ours_ms)
THESIS = 'The tool call is the unit, not the VM.'   # the script's 0:30 line; the pair number sits under it
# the headline is the REAL pair of agents on one ticket (claims live.pair.*, same numbers as live/demo/card.json); the per-tool sum is only the fallback
real = pair('live.pair.time')
if not real and CARD and isinstance(CARD.get('time_plain'), (int, float)) and isinstance(CARD.get('time_keel'), (int, float)):
    real = pair_ms(CARD['time_plain'] * 1000.0, CARD['time_keel'] * 1000.0)
# the recorded pair is NOT a slide (the live pair runs on the desktop): it is the fallback card behind key P. Newest live/demo/card.json first.
paircard = None
if CARD and isinstance(CARD.get('time_plain'), (int, float)) and isinstance(CARD.get('time_keel'), (int, float)):
    run = str(CARD.get('run') or ''); pc = pair_ms(CARD['time_plain'] * 1000.0, CARD['time_keel'] * 1000.0)
    pp = proof('live.%s.time' % run, 'live.%s.tool_wait' % run, 'live.%s.cost_whole' % run)
    if not pp: pp = [{'id': 'live/demo/card.json ' + run, 'fig': '%s → %s s' % (nice(CARD['time_plain']), nice(CARD['time_keel'])), 'eq': 'solved: plain %s, keel %s' % (CARD.get('solved_plain'), CARD.get('solved_keel'))}]
    if CARD.get('notes'): pp.append({'id': 'card.json note', 'fig': '', 'eq': str(CARD['notes'][0])[:150]})
    first = next((v for k, v in CARD.items() if isinstance(v, (int, float)) and not isinstance(v, bool) and re.search(r'first|cold', k) and 'keel' in k and 'cost' not in k), None)
    ft = CARD.get('first_time') if isinstance(CARD.get('first_time'), dict) else None
    if ft and isinstance(ft.get('time_keel'), (int, float)): first = ft['time_keel']
    paircard = {'pair': pc, 'sub': 'Same ticket, two real agents.', 'first': (secs(first) + ' s') if first else None, 'run': run, 'proof': pp}
elif real: paircard = {'pair': real, 'sub': 'Same ticket, two real agents.', 'first': None, 'run': '', 'proof': proof('live.pair.time', 'live.pair.tool_wait')}

# 4 THE ZOOM: one scene, five camera stops; each stop = at most 5 words and one number
fr = claim('warm.files_run'); cl = pair('sub.clone'); rf = pair('mesh.first_contact')
# real terminal takes, behind key V only (never in the main path): copied next to the deck so it runs offline
TAKES = os.path.join(os.path.dirname(ROOT), 'keel-video', 'takes'); CLIPS = {}
try:
    import shutil
    for t in json.load(open(os.path.join(TAKES, 'manifest.json'))):
        src = os.path.join(TAKES, os.path.basename(t.get('file', '')))
        if t.get('id') in ('clone', 'mesh-true', 'res', 'cfgtc') and os.path.isfile(src):
            os.makedirs(os.path.join(HERE, 'clips'), exist_ok=True); shutil.copyfile(src, os.path.join(HERE, 'clips', t['id'] + '.mp4')); CLIPS[t['id']] = 'clips/' + t['id'] + '.mp4'
except Exception: pass
def stop(sid, head, cid=None, numtxt=None, pids=(), clip=None):
    add(id=sid, kind='stop', head=head, num=numtxt, pair=pair(cid) if cid else None, proof=proof(*pids), clips=[CLIPS[clip]] if clip in CLIPS else [])
stop('tests', ('%s of %s tests run' % (sig(fr['ours']), sig(fr['baseline']))) if fr else 'Only affected tests run', 'warm.vitest_cov', None, ['warm.vitest_cov', 'warm.files_run'])
stop('types', 'Checker stays loaded', 'warm.tsc_body', None, ['warm.tsc_body', 'cfgtc.second_call', 'rw.lint_first_call'], 'cfgtc')
# machine + other host: ONE press, two short sentences; the camera glides from the clone row to the far host inside the press
add(id='machine', kind='stop2', heads=[{'head': ('A machine in %s.' % cl['ours']) if cl else 'A machine, cloned.', 'num': cl and cl['ours']},
                                       {'head': ('On another host in %s.' % rf['ours']) if rf else 'On another host.', 'num': rf and rf['ours']}],
    proof=proof('sub.clone', 'sub.clone_vs_fork', 'mesh.first_contact'), clips=[c for c in (CLIPS.get('clone'), CLIPS.get('mesh-true')) if c])
stop('resume', 'Resumed mid-run', 'res.w2_full_source_edit', None, ['res.w2_full_source_edit', 'res.w2_full_median'], 'res')
tiles = {'n': int(fr['baseline']), 'lit': int(fr['ours'])} if fr else {'n': 160, 'lit': 3}

# 5 scale + honesty: ONE chart (tool-wait per agent, plain vs keel) and one grey line; unmeasured numbers are absent
def per_agent(i, n):
    c = claim(i)
    if not c or num(c, 'baseline') is None or num(c, 'ours') is None: return None
    return {'base': c['baseline'] / n, 'ours': c['ours'] / n, 'id': c['id']}
def direct(i):
    c = claim(i)
    if not c or num(c, 'baseline') is None or num(c, 'ours') is None: return None
    return {'base': c['baseline'], 'ours': c['ours'], 'id': c['id']}
# 10 agents: the run on the final fleet when claims carry it, else the 14-machine run. 100 agents: the FINAL race only.
def verified(i):
    c = claim(i); return bool(c) and 'unverified' not in str(c.get('verdict', '')).lower()
# 10 agents: the final-fleet run only once its claim is verified, else the 14-machine run. 100 agents: a second final race (race.final2_*) when claims carry it.
g10 = (per_agent('memo.micro_w3_20', 10) if verified('memo.micro_w3_20') else None) or per_agent('race.n10_14large', 10) or per_agent('memo.micro_w3_20', 10)
g100 = direct('race.final2_per_agent') or per_agent('race.final2', 100) or direct('race.final_per_agent') or per_agent('race.final', 100)
F2 = 'race.final2' if (claim('race.final2_cost') or claim('race.final2_cost_per_use')) else 'race.final'
cu, cw = claim(F2 + '_cost_per_use'), claim(F2 + '_cost'); costlines = []
if cu and num(cu, 'baseline') and num(cu, 'ours') is not None: costlines.append('Cheaper per second used.' if cu['ours'] < cu['baseline'] else 'Dearer per second used.')
if cw and num(cw, 'baseline') and num(cw, 'ours') is not None:
    dd = (cw['ours'] / cw['baseline'] - 1) * 100
    costlines.append('%s%% %s counting the idle fleet.' % (sig(abs(dd), 2), 'dearer' if dd > 0 else 'cheaper'))
def ratio(g):
    if not g: return None
    return (sig(g['base'] / g['ours'], 2) + '×') if g['ours'] <= g['base'] else (sig(g['ours'] / g['base'], 2) + '× slower')
groups = []
for label, g in (('10 agents', g10), ('100 agents', g100)):
    groups.append({'label': label, 'base': g and g['base'], 'ours': g and g['ours'], 'base_t': g and secs(g['base']) + ' s', 'ours_t': g and secs(g['ours']) + ' s', 'ratio': ratio(g)})
wins = [g for g in (g10, g100) if g and g['ours'] < g['base']]
if g10 and g100 and len(wins) == 2: chead = 'Faster at 10 and at 100 agents.'
elif len(wins) == 1 and wins[0] is g10: chead = 'Faster at 10 agents.'
elif len(wins) == 1: chead = 'Faster at 100 agents.'
else: chead = 'Waiting per agent'
wide = pair('warm.vitest_cov_p95')
line = ('Wide edits lose: %s becomes %s.' % (wide['base'], wide['ours'])) if wide else 'Loses on edits that many tests import.'
add(id='scale', kind='chart', head=chead, lines=costlines + [line], groups=groups,
    proof=proof(*[g['id'] for g in (g10, g100) if g], F2 + '_cost_per_use', F2 + '_cost', F2 + '_cpu', 'warm.vitest_cov_p95'))

# losses (Q&A overlay only, never a slide)
loss = []
if wide: loss.append({'what': 'Wide edits', 'pair': wide})
cg = claim('memo.config_guard')
if cg and num(cg, 'ours') is not None: loss.append({'what': 'Config edits run cold', 'pair': pair_ms(None, to_ms(cg['ours'], cg['unit']))})
p = pair('race.n100_6large')
if p: loss.append({'what': 'Small shared fleet', 'pair': p})

# 6 live, then the end card
add(id='live', kind='live', head='Now live.', proof=[])
repo = os.environ.get('KEEL_REPO_URL') or CFG.get('repo_url') or ''
if not repo:
    try: repo = subprocess.run(['git', '-C', ROOT, 'remote', 'get-url', 'origin'], capture_output=True, text=True, timeout=5).stdout.strip()
    except Exception: repo = ''
repo = re.sub(r'^git@([^:]+):', r'\1/', repo); repo = re.sub(r'^https?://', '', repo); repo = re.sub(r'\.git$', '', repo)
add(id='end', kind='end', head='keel', sub='Boat: a fork that carries memory.', url=repo, proof=proof('sub.clone', 'mesh.first_contact'))

# Q&A cards (key Q): question + at most 3 rows, all from claims
def row(what, p=None, text=None): return {'what': what, 'pair': p, 'text': text}
qa = []
def card(qn, rows, ids):
    rows = [r for r in rows if r and (r.get('pair') or r.get('text'))]
    if rows: qa.append({'q': qn, 'rows': rows, 'proof': proof(*ids)})
card('Is the answer the same?', [row('Tests', text=frac('warm.vitest_cov')), row('Types', text=frac('warm.tsc_body')), row('Lint', text=frac('rw.lint_first_call'))], ['warm.vitest_cov', 'warm.tsc_body', 'rw.lint_first_call'])
def money(i):
    c = claim(i)
    return {'base': '$' + sig(c['baseline'], 3), 'ours': '$' + sig(c['ours'], 3)} if c and num(c, 'baseline') is not None else None
def raw(i, unit):
    c = claim(i)
    return {'base': sig(c['baseline'], 3) + unit, 'ours': sig(c['ours'], 3) + unit} if c and num(c, 'baseline') is not None else None
n100 = claim('race.n100_6large'); fin = re.search(r'keel (\d+/\d+)', (n100 or {}).get('claim', ''))
card('What does it cost?', [row('100 agents, per run', money('race.final_cost') or money('race.n100_6large_cost')), row('CPU', raw('race.final_cpu', ' CPU-s') or raw('race.n100_6large_cpu', ' CPU-s')), row('Sessions finished', text=fin.group(1) if fin and not claim('race.final') else None)], ['race.final_cost', 'race.n100_6large_cost', 'race.n100_6large_cpu', 'race.n10_clean_cost'])
card('Lint?', [row('First call after an edit', pair('rw.lint_first_call')), row('Equal to ESLint', text=frac('rw.lint_first_call')), row('Router, agent shell lines', pair('memo.pipe'))], ['rw.lint_first_call', 'memo.pipe'])
card('What should Boat change?', [row('A fork that carries memory', pair('sub.clone')), row('Fork from the live disk', pair('mesh.first_contact')), row('Cheaper first page write', raw('sub.native_touch_overhead', '×'))], ['sub.clone', 'mesh.first_contact', 'sub.native_touch_overhead'])
card('Another stack?', [row('pydantic, 10 sessions', pair('gen.v3_sessions')), row('Cost', money('gen.v3_cost')), row('Verdicts equal', text=frac('gen.v3_sessions'))], ['gen.v3_sessions', 'gen.v3_cost'])
card('Why not a bigger sandbox?', [row('Same machine, cold', pair('warm.vitest_cov')), row('CPU, 100 agents', raw('race.n100_6large_cpu', ' CPU-s'))], ['warm.vitest_cov', 'race.n100_6large_cpu'])
card('Live agents?', [row('Waiting, 10 agents', pair('live.tool_wait')), row('Bugs solved', raw('live.solve_rate', ''))], ['live.tool_wait', 'live.solve_rate', 'live.cost'])
card('Why a clone, not a process?', [row('Clone vs boat fork', pair('sub.clone')), row('Clone vs process', pair('sub.clone_vs_process')), row('Warm tsc per clone', pair('warm.tsc_clone'))], ['sub.clone', 'sub.clone_vs_process', 'warm.tsc_clone'])
card('Where does it lose?', [row(r['what'], r['pair']) for r in loss], ['warm.vitest_cov_p95', 'memo.config_guard', 'race.n100_6large'])
# Q&A cards (key Q): the question + at most 3 big numbers with a short label. No sentences. Questions are the script's, numbers are claims.
def big(label, p=None, text=None): return {'what': label, 'pair': p, 'text': text} if (p or text) else None
def usd(i):
    c = claim(i)
    return {'base': '$' + sig(c['baseline'], 3), 'ours': '$' + sig(c['ours'], 3)} if c and num(c, 'baseline') is not None and num(c, 'ours') is not None else None
def plain_pair(i, unit):
    c = claim(i)
    return {'base': sig(c['baseline'], 3) + unit, 'ours': sig(c['ours'], 3) + unit} if c and num(c, 'baseline') is not None and num(c, 'ours') is not None else None
co = claim('cfgtc.oracle'); run_ = (paircard or {}).get('run') or 'pair'
card_usd = {'base': '$' + sig(CARD['cost_plain'], 3), 'ours': '$' + sig(CARD['cost_keel_whole'], 3)} if CARD and isinstance(CARD.get('cost_plain'), (int, float)) and isinstance(CARD.get('cost_keel_whole'), (int, float)) else None
QROWS = [
 ('real tool', 'Is the answer the same as the real tool?', [big('lint identical', text=frac('rw.lint_first_call')), big('typecheck identical', text=frac('warm.tsc_body')), big('test verdicts', text=frac('warm.vitest_cov'))], ['rw.lint_first_call', 'warm.tsc_body', 'warm.vitest_cov']),
 ('config', 'Config edits?', [big('next typecheck', pair('cfgtc.second_call')), big('outputs equal', text=('%d/%d' % (co['ours'], co['baseline'])) if co and num(co, 'ours') is not None and num(co, 'baseline') else None)], ['cfgtc.second_call', 'cfgtc.oracle', 'cfgtc.first_call']),
 ('cost', 'Cost at 1, 10, 100 agents?', [big('one pair', usd('live.%s.cost_whole' % run_) or card_usd or usd('live.pair.cost_whole')), big('per second used', usd(F2 + '_cost_per_use')), big('whole idle fleet', usd(F2 + '_cost'))], ['live.%s.cost_whole' % run_, 'live.pair.cost_whole', F2 + '_cost_per_use', F2 + '_cost']),
 ('bigger', 'Why not a bigger sandbox?', [big('CPU, 100 agents', plain_pair(F2 + '_cpu', ' CPU-s')), big('wait per agent', pair(F2 + '_per_agent'))], [F2 + '_cpu', F2 + '_per_agent']),
 ('firecracker', 'Why Firecracker inside the sandbox?', [big('fork, then clone', pair('sub.clone')), big('next copy', pair('sub.clone_vs_fork'))], ['sub.clone', 'sub.clone_vs_fork', 'sub.clones_1000']),
 ('stack', 'Other stacks?', [big('pydantic tool wait', pair('gen.v3_sessions')), big('test verdicts', text=frac('gen.v3_sessions')), big('cost', usd('gen.v3_cost'))], ['gen.v3_sessions', 'gen.v3_cost']),
 ('lose', 'Where does it lose?', [big('wide edits', wide), big('small fleet', pair('race.n100_6large')), big('clone per call', pair('sub.clone_vs_process'))], ['warm.vitest_cov_p95', 'race.n100_6large', 'sub.clone_vs_process']),
 ('boat', 'What should Boat change?', [big('fork with memory', pair('sub.clone')), big('from live disk', pair('mesh.first_contact'))], ['sub.clone', 'mesh.first_contact', 'sub.native_touch_overhead']),
]
# the spoken script (docs/pitch-script.md): its sentences go to the notes window per step (key N); its questions name the Q&A cards
script_order = 'no docs/pitch-script.md'; sm = ''
try:
    sm = open(os.path.join(ROOT, 'docs', 'pitch-script.md')).read()
    KW = [('91', 'problem'), ('tests', 'tests'), ('checker', 'types'), ('machine', 'machine'), ('host', 'machine'), ('resume', 'resume'), ('scale', 'scale'), ('live', 'live'), ('end', 'end'), ('ask', 'end'), ('title', 'title'), ('keel', 'title')]
    by = dict((s['id'], s) for s in steps); cur = 'title'; order = []
    hp = (paircard or {}).get('pair') or {}
    for ln in sm.split('\n'):
        if not re.match(r'^\|\s*\d+:\d\d\s*\|', ln): continue
        cells = [c.strip() for c in ln.strip().strip('|').split('|')]
        clock, screen, say = cells[0], cells[1], ' '.join(cells[2:]); sl = screen.lower()
        off_deck = sl.startswith('desktop') or 'tab' in sl or 'terminal' in sl
        sid = None if off_deck else next((v for k, v in KW if k in sl and v in by), None)
        if sid:
            cur = sid
            if not order or order[-1] != sid: order.append(sid)
        elif cur == 'scale' and 'live' in by: cur = 'live'   # desktop and the "your edit" tab after the chart: the deck rests on "Now live."
        if hp.get('base') and hp.get('ours'): say = re.sub(r'\[pair:[^\]]*\]', lambda _: '[pair: %s against %s]' % (hp['ours'], hp['base']), say)
        if cur in by: by[cur].setdefault('notes', []).append({'clock': clock, 'screen': screen, 'say': say})
    want = [s['id'] for s in steps if s['id'] in order]
    script_order = 'matches the deck' if order == want else 'MISMATCH: script %s, deck %s' % (order, want)
except Exception as e: script_order = 'script not read: %s' % e
sq = re.findall(r'^- \*\*(.+?)\*\*', sm.split('## Q&A', 1)[1] if '## Q&A' in sm else '', re.M)
cards = []
for kw, dq, rows_, ids in QROWS:
    rows_ = [r for r in rows_ if r][:3]
    if rows_: cards.append({'q': next((x.strip() for x in sq if kw in x.lower()), dq), 'rows': rows_, 'proof': proof(*ids)})
if len(cards) >= 3: qa = cards

missing = [s['id'] for s in steps if (s['kind'] == 'stop2' and not all(h.get('num') for h in s['heads'])) or (s['kind'] == 'stop' and not s.get('pair') and not s.get('num')) or (s['kind'] == 'hero' and not s.get('hero'))]
data = {'claims_built': CJ.get('built'), 'steps': steps, 'qa': qa, 'paircard': paircard, 'tiles': tiles, 'missing': missing}
os.makedirs(os.path.join(HERE, 'js'), exist_ok=True)
open(os.path.join(HERE, 'js', 'data.js'), 'w').write('window.DECK = ' + json.dumps(data, ensure_ascii=False, indent=1) + ';\n')

if '--bundle' in sys.argv or not os.path.exists(os.path.join(HERE, 'js', 'three.bundle.js')):
    esb = os.environ.get('ESBUILD') or (sorted(glob.glob(os.path.expanduser('~/work/*/wt/*/node_modules/esbuild/bin/esbuild'))) or ['esbuild'])[0]
    subprocess.check_call([esb, os.path.join(HERE, 'src', 'three-entry.js'), '--bundle', '--format=iife', '--global-name=THREE', '--minify',
                           '--alias:three=' + os.path.join(HERE, 'vendor/three/build/three.module.js'), '--outfile=' + os.path.join(HERE, 'js', 'three.bundle.js'), '--log-level=warning'])
print('deck2/js/data.js: %d steps, %d Q&A cards, claims built %s%s' % (len(steps), len(qa), CJ.get('built'), ('; MISSING numbers on: ' + ', '.join(missing)) if missing else ''))
print('  script order %s; steps without words: %s' % (script_order, ', '.join(s['id'] for s in steps if not s.get('notes')) or 'none'))
for s in steps:
    p = s.get('pair') or {}
    print('  %-9s %s' % (s['id'], ' | '.join(str(x) for x in (s.get('hero'), s.get('head') or ' '.join(h['head'] for h in s.get('heads', [])), p.get('base'), p.get('ours'), ' / '.join(s.get('lines', [])), ' '.join('%s %s (%s)' % (g['base_t'], g['ours_t'], g['ratio']) for g in s.get('groups', []))) if x)))
if paircard: print('  P card    %s | %s (%s)' % (paircard['pair']['base'], paircard['pair']['ours'], paircard['run']))
for c_ in qa: print('  Q         %s: %s' % (c_['q'], '; '.join('%s %s' % ((r['pair']['base'] + ' -> ' + r['pair']['ours']) if r.get('pair') else r.get('text'), r['what']) for r in c_.get('rows', []))))
