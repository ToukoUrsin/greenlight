#!/usr/bin/env python3
"""keel-spec model: (1) find tool invocations ("segments") inside agent shell text, (2) a predictor of the next segments
learned from recorded traces, (3) leave-one-out accuracy + a trace-driven simulator of the wait/CPU trade.

  python3 spec/specmodel.py train  [--traces DIR] [--out spec/model.json]
  python3 spec/specmodel.py loo    [--traces DIR]            # leave-one-session-out accuracy table + simulator sweep
  python3 spec/specmodel.py segs                             # every heavy call in the traces with the segments found in it
"""
import argparse, collections, glob, hashlib, json, os, re, sys

HERE = os.path.dirname(os.path.abspath(__file__))
KEEL = os.path.dirname(HERE)

# ---------------------------------------------------------------- segments
LAUNCH = r'(?:npx |pnpm exec |pnpm run |pnpm |yarn |(?:\./)?node_modules/\.bin/)'
TOOLW = r'(?:test:typecheck|test:code|test:app|test:other|tsc|eslint|vitest|prettier)(?![\w:-])'
ARG = r'''(?:[A-Za-z0-9_./=:@,+*\-\[\]]+|"[^"$\x60\\!]*"|'[^']*')'''
SEG_RE = re.compile(r'(?:^|[;&|(])\s*(?:timeout\s+(?:-\S+\s+)*\d+[smh]?\s+)?(?P<seg>' + LAUNCH + TOOLW + r'(?:[ \t]+(?!\d*>)' + ARG + r')*)')
ANY_TOOL = re.compile(r'test:typecheck|test:code|test:app|test:other|\btsc\b|\beslint\b|\bvitest\b|\bprettier\b|\bpnpm (run )?test\b')
MERGED_RE = re.compile(r'^\s*(?:>\s*(?:/tmp/|/dev/null)\S*\s+)?2>&1|^\s*&>\s*(?:/tmp/|/dev/null)')
TERM_RE = re.compile(r'^\s*(?:$|[;&|)]|\d?>|&>)')
# text that may change the workspace: after it, a result computed on base+delta is not valid for this command
WRITE_IND = re.compile(r'<<|\brm\b|\bmv\b|\bcp\b|\bsed\s+(-\S+\s+)*-i|\btee\b|\bgit\s+(checkout|stash|apply|restore|reset|clean|add|commit|rm|mv)\b|\bpatch\b|\btouch\b'
                       r'|\bmkdir\b|\bnode\b|\bpython3?\b|\bperl\b|\bpnpm\s+(install|add|i)\b|\bnpm\b|--fix\b|--write\b|\s-u\b|--update\b|\bln\b|\bchmod\b|\bdd\b|\bcurl\b|\bwget\b|test:update|test:all\b|\bpnpm (run )?fix\b|\bfix:\w+')
SAFE_REDIR = re.compile(r'\d?>&\d|\d?>>?\s*(?:/tmp/|/dev/null)\S*|&>\s*(?:/tmp/|/dev/null)\S*')
BAD_ARG = re.compile(r'/tmp/|--outputFile|--fix\b|--write\b|(^|\s)-u\b|--update\b|--watch(?!=false)|--ui\b|--coverage|--cache')


def may_write(text):
    t = SAFE_REDIR.sub(' ', text)
    return bool(WRITE_IND.search(t) or '>' in t)


def tool_of_seg(seg):
    if 'typecheck' in seg or re.search(r'\btsc\b', seg): return 'typecheck'
    if 'test:code' in seg or 'eslint' in seg: return 'lint'
    if 'test:other' in seg or 'prettier' in seg: return 'format'
    return 'test'


CANON = os.environ.get('SPEC_CANON', '1') != '0'
CANON_LAUNCH = re.compile(r'^(?:npx |pnpm exec |pnpm |(?:\./)?node_modules/\.bin/)(tsc|eslint|vitest|prettier)(?= |$)')
VT_FLAG = re.compile(r'(?<!\S)(?:run|--run|--watch=false)(?!\S)')


def canon(text):
    """one spelling per equivalent direct tool launch (spec/launcher_equiv.sh checks the outputs are equal):
    npx|pnpm exec|pnpm|node_modules/.bin/ <tool> -> npx <tool>; vitest run|--run|--watch=false -> vitest run.
    pnpm scripts (test:app, test:typecheck, ...) print a frame with their own text and stay as written."""
    m = CANON_LAUNCH.match(text)
    if not m or not CANON: return text
    tool, rest = m.group(1), text[m.end():]
    if tool == 'vitest' and '"' not in rest and "'" not in rest:
        rest = ' run ' + ' '.join(VT_FLAG.sub(' ', rest).split())
    return ('npx ' + tool + rest).rstrip()


SCRIPTS = {'test:app': 'vitest', 'test:typecheck': 'tsc'}      # package.json scripts that are one direct tool launch
SCRIPT_RE = re.compile(r'^pnpm (?:run )?(test:app|test:typecheck)((?: [^"\']*)?)$')
FRAME = os.environ.get('SPEC_FRAME', '1') != '0'


def unframe(text):
    """'pnpm test:app --run x' = pnpm's frame around 'vitest --run x': '$ vitest --run x\n' first on stderr, the tool's own
    output, and '[ELIFECYCLE] Command failed with exit code N.\n' last on stdout when N != 0 (pnpm 10, CI reporter; bytes checked
    on the sandbox). -> (direct launch text, frame header) or (text, None)."""
    m = SCRIPT_RE.match(text)
    if not m or not FRAME or ' -- ' in text + ' ': return text, None
    script = SCRIPTS[m.group(1)]
    return 'npx ' + script + m.group(2), '$ ' + script + m.group(2) + '\n'


def segments(cmd, cwd='.'):
    """-> (segs, heavy). segs: [{start,end,text,tool,merged,key,servable,why,frame}] for each tool invocation found."""
    out = []
    heavy = bool(ANY_TOOL.search(cmd))
    for m in SEG_RE.finditer(cmd):
        s, e = m.start('seg'), m.end('seg')
        text, frame = unframe(re.sub(r'[ \t]+', ' ', m.group('seg')).strip())
        text = canon(text)
        rest, pre = cmd[e:], cmd[:s]
        merged = bool(MERGED_RE.match(rest))
        why = None
        if cwd not in ('.', './', '', None): why = 'cwd'
        elif not TERM_RE.match(rest): why = 'tail-syntax'
        elif BAD_ARG.search(text): why = 'arg'
        elif re.search(r'\bcd\s+(?!\.\s*(?:&&|;))', pre): why = 'cd'
        elif re.search(r'(?:^|[;&|(]\s*)(?:export\s+)?[A-Za-z_][A-Za-z0-9_]*=', pre): why = 'env'
        elif may_write(SEG_RE.sub(lambda mm: mm.group(0)[:mm.start('seg') - mm.start(0)] + 'true', pre)): why = 'write-before'
        out.append(dict(start=s, end=e, text=text, tool=tool_of_seg(text), merged=merged, key=text + ('|m' if merged else '|u'),
                        servable=why is None, why=why, frame=frame))
    return out, heavy


def cls(key):
    """cost class of a key: whole-suite tests use every core, the others about one"""
    t = tool_of_seg(key)
    if t != 'test': return t
    return 'test-files' if re.search(r'\.(test|spec)\.|/|packages|excalidraw-app', key.rsplit('|', 1)[0]) else 'test-whole'


def ev_threshold(model, ctx, key, R, scale=None):
    """break-even probability of speculating key in this context: p* = C / (C + W * R). C = CPU-s the run costs, W = wait-seconds a
    hit saves = min(typical lead in this context, the tool's duration), R = CPU-s one wait-second is worth."""
    c = cls(key); sc = (scale or {}).get(tool_of_seg(key), 1.0)
    d = model['dur_cls'].get(c, 30000) * sc / 1000
    lead = model['lead'].get(ctx, {}).get(c, model['lead'].get('*', {}).get(c, 3000)) / 1000
    C = d * CPU_FACTOR_CLS.get(c, 1.2)
    W = min(lead, d)
    return C / (C + W * R) if (C + W * R) > 0 else 1.0


def spec_cmd(key):
    text, v = key.rsplit('|', 1)
    return text + (' 2>&1' if v == 'm' else '')


def state_hash(delta):
    return hashlib.sha256(json.dumps(sorted((delta or {}).items())).encode()).hexdigest()[:16]


# ---------------------------------------------------------------- predictor
class Hist:
    """what the predictor may look at: per session, in order."""
    def __init__(self):
        self.own = {}          # tool -> [keys, most recent last]
        self.nwrites = 0
        self.used_in_state = set()

    def on_state_change(self, is_write=True):
        if is_write: self.nwrites += 1
        self.used_in_state = set()

    def on_exec(self, segs):
        for s in segs:
            if s['servable']:
                l = self.own.setdefault(s['tool'], [])
                if s['key'] in l: l.remove(s['key'])
                l.append(s['key'])
                self.used_in_state.add(s['key'])

    def ctx(self, trigger):
        return '%s|w%d' % (trigger, min(self.nwrites, 2))

    def candidates(self, model):
        """abstract candidate -> concrete key"""
        c = {}
        for tool, l in self.own.items():
            c['own:%s:1' % tool] = l[-1]
            if len(l) > 1: c['own:%s:2' % tool] = l[-2]
        for k in model.get('globals', []):
            c['glob:' + k] = k
        return c


def trigger_of(kind, segs=None):
    if kind in ('start', 'write'): return kind
    tools = sorted({s['tool'] for s in segs or []})
    return 'exec:' + ('+'.join(tools) if tools else 'other')


def load_trace(path):
    ev = [json.loads(l) for l in open(path) if l.strip()]
    meta = next((e for e in ev if e.get('kind') == 'meta'), {})
    return meta, ev


def decisions(ev):
    """walk a trace -> items on a timeline (ms from session start):
    ('dp', t, trigger) decision point | ('exec', t0, t1, segs, heavy, event) | ('state', t) workspace changed."""
    t = 0.0
    items = [('dp', 0.0, 'start')]
    for e in ev:
        k = e.get('kind')
        if k == 'think': t += e.get('ms', 0)
        elif k == 'write':
            if e.get('failed') or 'sha' not in e: continue
            items.append(('state', t)); items.append(('dp', t, 'write'))
        elif k == 'exec':
            if e.get('background') or e.get('interrupted'): continue
            segs, heavy = segments(e['cmd'], e.get('cwd') or '.')
            t0 = t; t += e.get('ms') or 0
            items.append(('exec', t0, t, segs, heavy, e))
            if e.get('fs'):
                items.append(('state', t)); items.append(('dp', t, 'write'))
            elif segs:
                items.append(('dp', t, trigger_of('exec', segs)))
    return items


def future_keys(it, i):
    fut = set()
    for y in it[i + 1:]:
        if y[0] == 'state': break
        if y[0] == 'exec': fut |= {s['key'] for s in y[3] if s['servable']}
    return fut


def train(paths, nglob=10):
    """counts[ctx][abstract] = [offered, hit]; hit = the concrete key is used (servable) before the next state change."""
    gl = collections.Counter()
    traces = []
    for p in paths:
        meta, ev = load_trace(p)
        it = decisions(ev)
        traces.append(it)
        seen = set()
        for x in it:
            if x[0] == 'exec':
                for s in x[3]:
                    if s['servable'] and s['key'] not in seen: seen.add(s['key']); gl[s['key']] += 1     # sessions using it
    model = dict(globals=[k for k, n in gl.most_common(nglob) if n >= 2], counts={}, dur={}, n_traces=len(paths))
    durs = collections.defaultdict(list); durc = collections.defaultdict(list); leads = collections.defaultdict(lambda: collections.defaultdict(list))
    for it in traces:
        h = Hist()
        for i, x in enumerate(it):
            if x[0] == 'state': h.on_state_change()
            elif x[0] == 'exec':
                h.on_exec(x[3])
                if len(x[3]) == 1: durs[x[3][0]['tool']].append(x[2] - x[1]); durc[cls(x[3][0]['key'])].append(x[2] - x[1])
            elif x[0] == 'dp':
                fut = future_keys(it, i)
                seen_c = set()
                for y in it[i + 1:]:        # lead: from this decision point to the first later call of each cost class in this state
                    if y[0] == 'state': break
                    if y[0] == 'exec':
                        for s in y[3]:
                            if s['servable'] and cls(s['key']) not in seen_c:
                                seen_c.add(cls(s['key'])); leads[h.ctx(x[2])][cls(s['key'])].append(y[1] - x[1]); leads['*'][cls(s['key'])].append(y[1] - x[1])
                cx = model['counts'].setdefault(h.ctx(x[2]), {})
                for a, key in h.candidates(model).items():
                    if key in h.used_in_state: continue      # already has a result in this state: never offered again
                    c = cx.setdefault(a, [0, 0]); c[0] += 1; c[1] += int(key in fut)
    model['dur'] = {k: sorted(v)[len(v) // 2] for k, v in durs.items() if v}
    model['dur_cls'] = {k: sorted(v)[len(v) // 2] for k, v in durc.items() if v}
    model['lead'] = {c: {k: sorted(v)[len(v) // 2] for k, v in d.items() if len(v) >= 3} for c, d in leads.items()}
    return model


def predict(model, h, trigger, issued=()):
    """-> [(p, key)] sorted by p desc; issued = keys already speculated/served in this state."""
    cx = model['counts'].get(h.ctx(trigger), {})
    best = {}
    for a, key in h.candidates(model).items():
        if key in issued or key in h.used_in_state: continue
        n, hit = cx.get(a, (0, 0))
        if n < 4: continue
        p = hit / n
        if p > best.get(key, 0): best[key] = p
    return sorted(((p, k) for k, p in best.items()), reverse=True)


# ---------------------------------------------------------------- simulator (recorded timeline, no contention)
CPU_FACTOR = {'test': 3.4, 'typecheck': 1.3, 'lint': 1.2, 'format': 1.1}    # CPU-s per wall-s of the recorded 4-vCPU runs (estimate)
CPU_FACTOR_CLS = {'test-whole': 3.6, 'test-files': 2.0, 'typecheck': 1.1, 'lint': 1.2, 'format': 1.1}   # measured on large: suite 471 CPU-s/78 s, tsc 21.8/20.3


def simulate(it, model, theta, lanes=2, scale=None, ev_R=None):
    """Replay one trace's recorded timeline with speculation. scale: tool -> duration factor (e.g. tests selected per file).
    A speculated run takes the duration of the recorded call it matches (hit) or the tool's median duration (miss), times
    scale; a miss is cancelled at the next state change. lanes = parallel speculative runs per session. No CPU contention."""
    scale = scale or {}
    dd = model['dur']
    h = Hist()
    spec = {}
    lane_free = [0.0] * lanes
    R = dict(heavy_calls=0, heavy_ms=0.0, segs=0, servable=0, hits=0, wait_base=0.0, wait_spec=0.0, saved=0.0, issued=0, wasted_cpu=0.0, wasted_wall=0.0,
             base_cpu=0.0, lead_ms=[])
    def close_state(t):
        for key, sp in spec.items():
            if not sp.get('hit'):
                tool = tool_of_seg(key)
                d = min(sp['dur'], max(0.0, t - sp['t0']))
                R['wasted_wall'] += d; R['wasted_cpu'] += d / 1000 * CPU_FACTOR.get(tool, 1)
        spec.clear()
        for i in range(lanes): lane_free[i] = min(lane_free[i], t)
    shift = 0.0      # speculation makes the session finish earlier; later events move with it
    for i, x in enumerate(it):
        if x[0] == 'state':
            close_state(x[1] - shift); h.on_state_change()
        elif x[0] == 'dp':
            t = x[1] - shift
            for p, key in predict(model, h, x[2], issued=set(spec)):
                if ev_R is not None:
                    if p < ev_threshold(model, h.ctx(x[2]), key, ev_R, scale): continue
                elif p < theta: break
                li = min(range(lanes), key=lambda j: lane_free[j])
                tool = tool_of_seg(key)
                d = dd.get(tool, 30000) * scale.get(tool, 1.0)
                t0 = max(t, lane_free[li])
                spec[key] = dict(t0=t0, dur=d, lane=li, p=p)
                lane_free[li] = t0 + d
                R['issued'] += 1
        elif x[0] == 'exec':
            _, a, b, segs, heavy, e = x
            dur = b - a
            t = a - shift
            if heavy: R['heavy_calls'] += 1; R['heavy_ms'] += dur
            if segs:
                w = [dd.get(s['tool'], 1000) for s in segs]; W = sum(w) or 1     # apportion the call's time over its segments
                newdur, scaled = 0.0, 0.0
                for s, wi in zip(segs, w):
                    sds = dur * wi / W * scale.get(s['tool'], 1.0)
                    scaled += sds
                    R['segs'] += 1; R['servable'] += int(s['servable']); R['wait_base'] += sds
                    R['base_cpu'] += sds / 1000 * CPU_FACTOR.get(s['tool'], 1)
                    sp = spec.get(s['key']) if s['servable'] else None
                    if sp is not None and not sp.get('hit'):
                        sp['hit'] = True; sp['dur'] = sds
                        rem = max(0.0, sp['t0'] + sds - (t + newdur))
                        R['hits'] += 1; R['lead_ms'].append(t + newdur - sp['t0'])
                        newdur += rem
                    elif sp is not None:
                        R['hits'] += 1    # second use of the same result in this state: free
                    else:
                        newdur += sds
                R['wait_spec'] += newdur
                shift += dur - newdur if not scale else scaled - newdur + (dur - scaled) * 0   # base timeline shrinks with scale too
            h.on_exec(segs)
    close_state(1e18)
    R['saved'] = R['wait_base'] - R['wait_spec']
    return R


def loo(paths, thetas=(0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9), scales=None, lanes=2):
    scales = scales or {'full-suite (recorded)': {}, 'tests x0.25': {'test': 0.25}, 'tests x0.1 (per-file selected)': {'test': 0.1}}
    its = {p: decisions(load_trace(p)[1]) for p in paths}
    models = {p: train([q for q in paths if q != p]) for p in paths}
    acc = collections.defaultdict(lambda: [0, 0, 0, 0, 0])   # trigger -> [dps, dps with a servable target, top1 hit, top3 hit, dps with a prediction]
    segstat = collections.Counter(); whys = collections.Counter()
    for p, it in its.items():
        h = Hist(); m = models[p]
        for i, x in enumerate(it):
            if x[0] == 'state': h.on_state_change()
            elif x[0] == 'exec':
                for s in x[3]:
                    segstat['segments'] += 1; segstat['servable'] += int(s['servable'])
                    if not s['servable']: whys[s['why']] += 1
                segstat['heavy_calls'] += int(x[4]); segstat['heavy_calls_with_segment'] += int(bool(x[3]))
                segstat['heavy_ms'] += (x[2] - x[1]) if x[4] else 0
                segstat['heavy_ms_all_servable'] += (x[2] - x[1]) if (x[3] and all(s['servable'] for s in x[3])) else 0
                h.on_exec(x[3])
            elif x[0] == 'dp':
                fut = future_keys(it, i) - h.used_in_state
                pr = [k for _, k in predict(m, h, x[2])]
                a = acc[x[2].split(':')[0] if x[2].startswith('exec') else x[2]]
                a[0] += 1; a[1] += int(bool(fut)); a[2] += int(bool(pr[:1]) and pr[0] in fut); a[3] += int(bool(set(pr[:3]) & fut)); a[4] += int(bool(pr))
    rows = []
    for name, sc in scales.items():
        for th in list(thetas) + ['ev R=4', 'ev R=40']:
            T = collections.Counter(); leads = []
            for p, it in its.items():
                r = simulate(it, models[p], th if not isinstance(th, str) else 0, lanes=lanes, scale=sc, ev_R=float(th.split('=')[1]) if isinstance(th, str) else None)
                leads += r.pop('lead_ms')
                T.update(r)
            rows.append(dict(scenario=name, theta=th, issued=T['issued'], hits=T['hits'], precision=round(T['hits'] / T['issued'], 3) if T['issued'] else None,
                             seg_recall=round(T['hits'] / T['segs'], 3) if T['segs'] else None,
                             wait_base_s=round(T['wait_base'] / 1000), wait_spec_s=round(T['wait_spec'] / 1000), saved_s=round(T['saved'] / 1000),
                             saved_pct=round(100 * T['saved'] / T['wait_base'], 1) if T['wait_base'] else None,
                             wasted_cpu_s=round(T['wasted_cpu']), base_cpu_s=round(T['base_cpu']),
                             cpu_overhead_pct=round(100 * T['wasted_cpu'] / T['base_cpu'], 1) if T['base_cpu'] else None,
                             cpu_s_per_wait_s_saved=round(T['wasted_cpu'] / (T['saved'] / 1000), 2) if T['saved'] > 0 else None,
                             median_lead_s=round(sorted(leads)[len(leads) // 2] / 1000, 1) if leads else None))
    return dict(n_traces=len(paths), accuracy={k: dict(decision_points=v[0], with_prediction=v[4], with_servable_target=v[1], top1_hit=v[2], top3_hit=v[3],
                                                      top1_of_targets=round(v[2] / v[1], 3) if v[1] else None, top3_of_targets=round(v[3] / v[1], 3) if v[1] else None)
                                               for k, v in acc.items()},
                segments=dict(segstat), unservable_why=dict(whys), sim=rows)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('mode', choices=['train', 'loo', 'segs'])
    ap.add_argument('--traces', default=os.path.join(KEEL, 'workload', 'traces'))
    ap.add_argument('--out', default=os.path.join(HERE, 'model.json'))
    ap.add_argument('--lanes', type=int, default=2)
    ap.add_argument('--exclude', default='', help='train: comma list of sessions to hold out (the ones the A/B replay uses)')
    a = ap.parse_args()
    paths = sorted(glob.glob(os.path.join(a.traces, '*.jsonl')))
    if a.mode == 'train':
        ex = set(x for x in a.exclude.split(',') if x)
        paths = [p for p in paths if os.path.basename(p).split('.')[0] not in ex]
        m = train(paths); m['held_out'] = sorted(ex)
        json.dump(m, open(a.out, 'w'), indent=1)
        print('trained on %d traces -> %s; globals:' % (len(paths), a.out)); [print('  ', g) for g in m['globals']]
    elif a.mode == 'segs':
        for p in paths:
            for e in load_trace(p)[1]:
                if e.get('kind') == 'exec':
                    s, heavy = segments(e['cmd'], e.get('cwd') or '.')
                    if heavy: print(json.dumps(dict(ms=e.get('ms'), segs=[(x['key'], x['why']) for x in s], cmd=e['cmd'][:160])))
    else:
        r = loo(paths, lanes=a.lanes)
        os.makedirs(os.path.join(HERE, 'results'), exist_ok=True)
        json.dump(r, open(os.path.join(HERE, 'results', 'loo.json'), 'w'), indent=1)
        print(json.dumps({k: v for k, v in r.items() if k != 'sim'}, indent=1))
        cols = ['scenario', 'theta', 'issued', 'hits', 'precision', 'seg_recall', 'wait_base_s', 'saved_s', 'saved_pct', 'wasted_cpu_s', 'cpu_overhead_pct', 'cpu_s_per_wait_s_saved', 'median_lead_s']
        print(' | '.join(cols))
        for x in r['sim']: print(' | '.join(str(x[c]) for c in cols))


if __name__ == '__main__':
    main()
