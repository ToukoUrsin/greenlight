#!/usr/bin/env python3
"""deck/charts/build.py : every data graph of the keel deck as a standalone SVG (1920x1080 viewBox, no external fonts or scripts).

    python3 deck/charts/build.py        # writes deck/charts/*.svg, manifest.json, contact.png and status/charts.md
                                        # contact.png: headless Chrome, niced + pinned to 4 cores, at most once per 15 min
                                        # and only when a chart changed (--contact forces it, --no-contact skips it)

Rules this script keeps:
- No number is typed here. Every value comes from claims/claims.json (by claim id), from the result file a claim names,
  from workload/cold.md, from race/results/<run>/calls.jsonl or from live/demo/card.json.
- A chart whose claim is pending, or whose result file is missing, is NOT built; it is listed as waiting in status/charts.md.
- Baseline = grey, keel = the deck's accent (deck/css/deck.css), red only where keel is slower or dearer. Every axis starts at zero.
"""
import datetime, html, json, os, re, subprocess, sys, zlib, time, shutil
from decimal import Decimal, ROUND_HALF_UP

HERE = os.path.dirname(os.path.abspath(__file__))
K = os.path.dirname(os.path.dirname(HERE))
def P(*a): return os.path.join(K, *a)

# ---------------------------------------------------------------- style
def css_var(names, default):
    try:
        css = open(P('deck/css/deck.css')).read()
    except OSError:
        return default
    for n in names:
        m = re.search(r'--%s\s*:\s*(#[0-9a-fA-F]{6})\b' % n, css)
        if m: return m.group(1)
    return default

KEEL = css_var(['k', 'keel', 'accent', 'green', 'win'], '#3ddc84')
GREY = '#5a5d66'              # baseline bars (the lead's theme, 14:07 UTC); text never uses it: T() draws grey words in DIM
DIM = '#adb0b9'               # second text colour
BG = '#070709'                # what the deck puts behind the charts (the SVGs themselves are transparent)
RED = css_var(['loss'], '#ff5d5d')
INK = '#ffffff'
INK2 = DIM
SANS = "Geist,'Inter Tight',Inter,system-ui,-apple-system,'Segoe UI',Roboto,'Helvetica Neue',Arial,sans-serif"
MONO = "'Geist Mono','Plex Mono','IBM Plex Mono',ui-monospace,SFMono-Regular,Menlo,Consolas,'DejaVu Sans Mono',monospace"
W, H = 1920, 1080
LM = 120                      # left margin
MINPX = 22                    # nothing smaller than this at 1080p in the proof charts
HMIN = 28                     # nothing smaller than this in the two hero charts (scale, verify-loop)

class Missing(Exception):
    pass

# ---------------------------------------------------------------- data
CL = {}
def load_claims():
    p = P('claims/claims.json')
    if not os.path.exists(p): raise SystemExit('claims/claims.json is missing: nothing built')
    d = json.load(open(p))
    for c in d['claims']: CL[c['id']] = c
    for a, b in (d.get('aliases') or {}).items():
        if b in CL and a not in CL: CL[a] = CL[b]
    return d.get('built')

def claim(cid, values=True):
    c = CL.get(cid)
    if not c: raise Missing('claim %s is not in claims/claims.json' % cid)
    if c.get('status') != 'measured': raise Missing('claim %s is %s' % (cid, c.get('status')))
    if values and (c.get('baseline') is None or c.get('ours') is None): raise Missing('claim %s has no baseline/ours pair' % cid)
    for f in (c.get('result_file') or '').split(','):
        f = f.strip()
        if f and not os.path.exists(P(f)): raise Missing('%s (result file of %s) is missing' % (f, cid))
    return c

def sig(v, n=3):
    """v rounded half-up to n significant digits, thousands separated, trailing zeros dropped."""
    if v == 0: return '0'
    d = Decimal(str(v)); q = Decimal(1).scaleb(d.adjusted() - n + 1)
    r = d.quantize(q, rounding=ROUND_HALF_UP)
    if r == r.to_integral_value(): return '{:,}'.format(int(r))
    s = '{:,f}'.format(r)
    return s.rstrip('0').rstrip('.') if '.' in s else s

def when(c):
    m = c.get('measured_at') or ''
    g = re.match(r'(\d{4})-(\d\d)-(\d\d)T(\d\d:\d\d)', m)
    if g: return '%d.%d.%s %s UTC' % (int(g.group(3)), int(g.group(2)), g.group(1), g.group(4))
    return m

def src(c, lead=''):
    """The grey source line of one claim: its own text (n, what was compared, machines), when, equal outputs, id, file."""
    eq = c.get('equal_outputs') or '-'
    s = lead + re.sub(r'\s+', ' ', c.get('claim') or c.get('short') or c['id']).strip().rstrip('.') + '. '
    s += 'Measured %s. ' % when(c)
    s += ('Identical outputs: %s. ' % eq.rstrip('.')) if eq not in ('-', 'n/a') else 'Outputs not compared in this measurement. '
    s += 'Claim %s, %s.' % (c['id'], c.get('result_file'))
    return s

def time_pair(c):
    """(baseline, ours, unit) of a time claim in ONE unit for both sides: ms when keel is under 100 ms, else s."""
    u = (c.get('unit') or '').strip()
    b, o = float(c['baseline']), float(c['ours'])
    if u.startswith('ms'):
        if min(b, o) >= 100: return b / 1000.0, o / 1000.0, 's'
        return b, o, 'ms'
    if u.startswith('s'): return b, o, 's'
    raise Missing('claim %s: unit %r is not a time' % (c['id'], u))

def verdict(b, o):
    return 'even' if abs(o - b) <= 0.05 * b else ('win' if o < b else 'loss')

def ratio_words(b, o, less='less time', more='more time'):
    v = verdict(b, o)
    if v == 'even': return 'even', '', v
    return (sig(b / o) + 'x', less, v) if v == 'win' else (sig(o / b) + 'x', more, v)

def kcol(v): return RED if v == 'loss' else KEEL

# ---------------------------------------------------------------- svg helpers
def esc(s): return html.escape(str(s), quote=True)
def vis(s): return s.replace('[[', '').replace(']]', '')
NUMU = re.compile(r'^([+\-]?[\d.,]+)[  ]([a-zA-Z¢%]+)$')
def rich(s):
    """[[...]] = a number: monospace. '[[12.4 ms]]' sets the number in monospace and the unit in the sans of the sentence."""
    out = []
    for p in re.split(r'(\[\[.*?\]\])', s):
        if p.startswith('[['):
            x = p[2:-2]; m = NUMU.match(x)
            out.append(('<tspan class="m">%s</tspan> %s' % (esc(m.group(1)), esc(m.group(2)))) if m else '<tspan class="m">%s</tspan>' % esc(x))
        else: out.append(esc(p))
    return ''.join(out)

def wrap(s, size, width, k=0.54):
    s = re.sub(r'\[\[(.*?)\]\]', lambda m: '[[' + m.group(1).replace(' ', '\u00a0') + ']]', s)
    lines, cur = [], ''
    for w in s.split(' '):
        t = (cur + ' ' + w).strip()
        if cur and len(vis(t)) * size * k > width: lines.append(cur); cur = w
        else: cur = t
    if cur: lines.append(cur)
    return lines

def T(x, y, s, size=34, fill=INK, mono=False, anchor='start', weight=None, cls='', extra=''):
    assert size >= MINPX, 'text under %d px: %r' % (MINPX, s)
    if mono and NUMU.match(s): mono = False; s = '[[' + s + ']]'
    if fill == GREY: fill = DIM
    return '<text x="%.1f" y="%.1f" class="%s%s" font-size="%d" fill="%s"%s%s%s>%s</text>' % (
        x, y, 'm' if mono else 's', (' ' + cls) if cls else '', size, fill,
        ' text-anchor="%s"' % anchor if anchor != 'start' else '', ' font-weight="%s"' % weight if weight else '', extra, rich(s))

def tw(s, size, mono=False): return len(vis(s)) * size * (0.602 if mono else 0.54)

def hair(x1, y1, x2, y2, op=0.10):
    return '<line x1="%.1f" y1="%.1f" x2="%.1f" y2="%.1f" stroke="#fff" stroke-opacity="%.2f" stroke-width="1"/>' % (x1, y1, x2, y2, op)

def bar(x, y, w, h, fill, title='', cls='bar', r=4):
    w = max(w, 3.0)
    t = '<title>%s</title>' % esc(title) if title else ''
    if w < 2 * r + 2:
        return '<rect class="%s" x="%.1f" y="%.1f" width="%.2f" height="%.1f" fill="%s">%s</rect>' % (cls, x, y, w, h, fill, t)
    d = 'M%.1f,%.1fH%.2fQ%.2f,%.1f %.2f,%.1fV%.1fQ%.2f,%.1f %.2f,%.1fH%.1fZ' % (x, y, x + w - r, x + w, y, x + w, y + r, y + h - r, x + w, y + h, x + w - r, y + h, x)
    return '<path class="%s" d="%s" fill="%s">%s</path>' % (cls, d, fill, t)

def head(headline, size=50):
    lines = wrap(headline, size, W - 2 * LM)
    if len(lines) > 2: size = 44; lines = wrap(headline, size, W - 2 * LM)
    return '<g id="headline">' + ''.join(T(LM, 128 + i * (size + 14), l, size, INK, weight=600) for i, l in enumerate(lines)) + '</g>'

def foot(source, maxlines=4):
    lines = wrap(source, MINPX, W - 2 * LM, k=0.5)
    if len(lines) > maxlines:
        # too long for the slide: drop whole detail sentences (never the when / identical / claim / caveat ones); manifest.json keeps all of it
        keep = re.compile(r'^(Measured|Identical outputs|Outputs not|Claim |The claim is marked|NOT one run|Machine sizes|Written|No claim id)')
        ss = re.split(r'(?<=[.)]) (?=[A-Z])', source); more = ' More detail: manifest.json.'
        while len(lines) > maxlines:
            drop = [i for i, s_ in enumerate(ss) if i > 0 and not keep.match(s_)]
            if not drop: break
            del ss[drop[-1]]; lines = wrap(' '.join(ss) + more, MINPX, W - 2 * LM, k=0.5)
    if len(lines) > maxlines:
        lines = lines[:maxlines]; lines[-1] = lines[-1][:-28].rstrip() + ' ... (full text: manifest.json)'
    y0 = 1046 - (len(lines) - 1) * 30
    return '<g id="source">' + ''.join(T(LM, y0 + i * 30, l, MINPX, GREY) for i, l in enumerate(lines)) + '</g>'

def frame(body, title):
    return ('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 %d %d" width="%d" height="%d" role="img" aria-label="%s">\n'
            '<title>%s</title>\n<style>.s{font-family:%s}.m{font-family:%s;font-variant-numeric:tabular-nums}text{font-kerning:normal}</style>\n%s\n</svg>\n') % (
        W, H, W, H, esc(title), esc(title), SANS, MONO, body)

# ---------------------------------------------------------------- template 1: one pair (or three bars), full size
def chart_bars(headline, rows, ratio, source, unit_word, annot=None, x0=560, wmax=880):
    """rows: [dict(label, sub, v, text, color, segs=[(name, v, text)], seglabels=bool)], ratio = (number, words, verdict)."""
    n = len(rows); bh = 96 if n == 2 else 78; pitch = 168 if n == 2 else 128
    vmax = max(r['v'] for r in rows); top = 318
    o = [head(headline), '<g id="plot">']
    bottom = top + (n - 1) * pitch + bh
    o.append(hair(x0 - 0.5, top - 30, x0 - 0.5, bottom + 30))
    for i, r in enumerate(rows):
        y = top + i * pitch; cy = y + bh / 2.0; w = r['v'] / vmax * wmax
        o.append(T(LM, cy - 2, r['label'], 38, INK, weight=600))
        if r.get('sub'): o.append(T(LM, cy + 32, r['sub'], 24, GREY))
        segs = r.get('segs')
        if segs:
            x = x0; cur = 0
            for j, (name, v, txt) in enumerate(segs):
                sw = v / vmax * wmax; last = j == len(segs) - 1
                gap = 2 if (not last and sw >= 12) else 0
                if last: o.append(bar(x, y, sw, bh, r['color'], '%s: %s' % (name, txt)))
                else: o.append('<rect class="bar" x="%.2f" y="%.1f" width="%.2f" height="%.1f" fill="%s"><title>%s</title></rect>' % (x, y, max(sw - gap, 0.3), bh, r['color'], esc('%s: %s' % (name, txt))))
                if r.get('seglabels'):
                    # a label sits under its own segment; one that would run into the label before it continues that line instead
                    lab = '%s [[%s]]' % (name, txt); lx = x + 8
                    if lx < cur: lab = '\u00b7 ' + lab; lx = cur
                    else: o.append(hair(x + 0.5, y + bh, x + 0.5, y + bh + 14, 0.35))
                    o.append(T(lx, y + bh + 36, lab, 28, INK2))
                    cur = lx + tw(lab.replace('[[', '').replace(']]', ''), 28) * 1.06 + 14
                x += sw
            if not r.get('seglabels') and r.get('segnote'): o.append(T(x0 + max(w, 3) + 24, cy + 54, r['segnote'], 28, INK2))
        else:
            o.append(bar(x0, y, w, bh, r['color'], '%s: %s' % (r['label'], r['text'])))
        o.append(T(x0 + max(w, 3) + 24, cy + (16 if not (segs and not r.get('seglabels') and r.get('segnote')) else 6), r['text'], 48, INK, mono=True, weight=500, cls='val'))
    yb = bottom + 30
    o.append(T(x0, yb + 30, '0', MINPX, GREY, mono=True, anchor='middle'))
    o.append(T(x0 + 22, yb + 30, unit_word + ', both bars on one scale from zero', MINPX, GREY))
    ry = min(yb + 150, 868)
    num, words, v = ratio
    col = INK if v == 'even' else kcol(v)
    o.append(T(x0, ry, num, 84, col, mono=True, weight=600, cls='ratio'))
    if words: o.append(T(x0 + tw(num, 84, True) + 26, ry, words, 40, INK))
    if annot:
        ax = x0 + tw(num, 84, True) + 26 + tw(words, 40) + 70; aw = len(annot) * 34 * 0.5 + 60
        o.append('<rect x="%.1f" y="%.1f" width="%.1f" height="68" rx="34" fill="none" stroke="%s" stroke-width="1.5"/>' % (ax, ry - 56, aw, col))
        o.append(T(ax + 28, ry - 10, annot, 34, INK))
    o.append('</g>'); o.append(foot(source))
    return frame('\n'.join(o), vis(headline))

# ---------------------------------------------------------------- template 2: several small pairs, each on its own zero-based scale
def small_pair(x0, y, wmax, b, k, tb, tk, vmax, col, bh=30, gap=6, vsize=28, title=''):
    o = [hair(x0 - 0.5, y - 8, x0 - 0.5, y + 2 * bh + gap + 8)]
    wb = b / vmax * wmax; wk = k / vmax * wmax
    o.append(bar(x0, y, wb, bh, GREY, 'baseline %s: %s' % (title, tb)))
    o.append(bar(x0, y + bh + gap, wk, bh, col, 'keel %s: %s' % (title, tk)))
    o.append(T(x0 + max(wb, 3) + 12, y + bh - (bh - vsize * 0.72) / 2, tb, vsize, INK2, mono=True))
    o.append(T(x0 + max(wk, 3) + 12, y + 2 * bh + gap - (bh - vsize * 0.72) / 2, tk, vsize, INK, mono=True, weight=600))
    return ''.join(o)

def chart_rows(headline, groups, source, note, x0=800, wmax=470, ratio_x=1800):
    """groups: [dict(label, sub, b, k, tb, tk, ratio=(num, words, verdict))]"""
    n = len(groups); top = 290; avail = 900 - top; pitch = min(150, avail / n); bh = 40 if pitch >= 130 else 30
    o = [head(headline), '<g id="plot">']
    for i, g in enumerate(groups):
        y = top + i * pitch
        o.append(T(LM, y + 34, g['label'], 32, INK, weight=600))
        if g.get('sub'): o.append(T(LM, y + 68, g['sub'], MINPX, GREY))
        num, words, v = g['ratio']; col = kcol(v)
        o.append(small_pair(x0, y, wmax, g['b'], g['k'], g['tb'], g['tk'], max(g['b'], g['k']), col, bh=bh, gap=6, vsize=32, title=g['label']))
        o.append(T(ratio_x, y + bh + 16, (num + ' ' + words).strip(), 36, INK if v == 'even' else col, mono=True, anchor='end', weight=600))
    o.append(T(x0, top + n * pitch + 6, note, MINPX, GREY))
    o.append('</g>'); o.append(foot(source))
    return frame('\n'.join(o), vis(headline))

# ---------------------------------------------------------------- hero template: the charts of the deck's main path
# Nearly wordless: one headline of at most 6 words, the bars, a value on each bar, the ratio. No source line (it is in manifest.json), nothing under 28 px.
def HT(x, y, s, size, fill=INK, **kw):
    assert size >= HMIN, 'hero text under %d px: %r' % (HMIN, s)
    return T(x, y, s, size, fill, **kw)

def hero_head(words):
    assert len(words.split()) <= 6, 'hero headline over 6 words: %r' % words
    return '<g id="headline">' + HT(LM, 172, words, 88, INK, weight=600) + '</g>'

def hero_bars(words, rows, ratio, x0=300, wmax=1180, bh=124):
    """Two bars on one zero-based scale; rows as in chart_bars (label: first word only, segs named under the bar)."""
    vmax = max(r['v'] for r in rows); o = [hero_head(words), '<g id="plot">']; y = 330
    for r in rows:
        w = r['v'] / vmax * wmax; segs = r.get('segs') if r.get('seglabels') else None
        o.append(HT(LM, y + bh / 2.0 + 16, r['label'].split()[0], 46, INK, weight=600))
        if segs:
            x = x0; cur = 0
            for j, (name, v, txt) in enumerate(segs):
                sw = v / vmax * wmax; last = j == len(segs) - 1
                o.append(bar(x, y, sw - (0 if last or sw < 12 else 2), bh, r['color'], '%s: %s' % (name, txt), r=4 if last else 0))
                if sw >= 40: o.append('<g class="seg">' + HT(x + 2, y + bh + 42, name, HMIN, DIM) + '</g>')
                x += sw
        else:
            o.append(bar(x0, y, w, bh, r['color'], '%s: %s' % (r['label'], r['text'])))
        o.append(HT(x0 + max(w, 3) + 28, y + bh / 2.0 + 25, r['text'], 72, INK, mono=True, weight=500, cls='val'))
        y += bh + (96 if segs else 40)
    o.append(hair(x0 - 0.5, 330 - 20, x0 - 0.5, y - 20))
    num, wd, v = ratio; col = INK if v == 'even' else kcol(v); ry = min(y + 170, 940)
    o.append(HT(x0, ry, num, 170, col, mono=True, weight=600, cls='ratio'))
    if wd: o.append(HT(x0 + tw(num, 170, True) + 36, ry, wd, 56, INK))
    o.append('</g>')
    return frame('\n'.join(o), words)

# ---------------------------------------------------------------- charts
OUT = []      # (id, svg, headline, source, claim_ids, repro, values)
WAIT = []     # (id, reason)

def emit(cid, svg, headline, source, claim_ids, repro, values=None, on_chart=None):
    OUT.append(dict(id=cid, file=cid + '.svg', svg=svg, headline=vis(headline).replace('\u00a0', ' '), source=source, claim_ids=claim_ids, repro=repro, values=values or {}, on_chart=on_chart))

def build(cid, fn):
    try:
        fn(cid)
    except Missing as e:
        WAIT.append((cid, str(e)))
    except Exception as e:  # a broken chart must not stop the others; it is reported, not drawn
        WAIT.append((cid, 'ERROR %s: %s' % (type(e).__name__, str(e)[:160])))

def cold_md():
    """workload/cold.md: cold wall s on one default sandbox, run 1 and run 2, by pnpm script."""
    c = claim('wl.cold', values=False); p = P('workload/cold.md')
    if not os.path.exists(p): raise Missing('workload/cold.md is missing')
    t = {}
    for l in open(p):
        m = re.match(r'\|\s*pnpm (test:\w+)[^|]*\|\s*([\d.]+)\s*\|\s*([\d.]+)\s*\|', l)
        if m: t[m.group(1)] = (float(m.group(2)), float(m.group(3)))
    for k_ in ('test:app', 'test:typecheck', 'test:code'):
        if k_ not in t: raise Missing('workload/cold.md has no row for pnpm %s' % k_)
    return c, t

LOOP = [('tests', 'warm.vitest_cov', 'test:app'), ('lint', 'rw.lint_first_call', 'test:code'), ('typecheck', 'warm.tsc_body', 'test:typecheck')]

def loop_keel():
    segs, cs = [], []
    for name, cid, _ in LOOP:
        c = claim(cid); cs.append(c)
        if not (c.get('unit') or '').startswith('ms'): raise Missing('claim %s is not in ms' % cid)
        segs.append((name, c['ours'] / 1000.0, c['baseline'] / 1000.0))
    return segs, cs

def card_loop():
    """live/demo/card.json + the per-call files of that run: seconds waited per check, both arms. None while it does not exist."""
    p = P('live/demo/card.json')
    if not os.path.exists(p): return None
    card = json.load(open(p))
    if not (card.get('plain_done') and card.get('keel_done')): raise Missing('live/demo/card.json exists but the pair is not finished')
    run = card.get('run'); arms = {}
    for arm in ('plain', 'keel'):
        ds = [d for d in sorted(os.listdir(P('live/runs', run))) if d.startswith(arm + '-')] if run and os.path.isdir(P('live/runs', run)) else []
        if len(ds) != 1 or not os.path.exists(P('live/runs', run, ds[0], 'calls.jsonl')): raise Missing('live/runs/%s/%s-*/calls.jsonl is missing' % (run, arm))
        t = {'tests': 0.0, 'lint': 0.0, 'typecheck': 0.0, 'other': 0.0}; n = 0
        for l in open(P('live/runs', run, ds[0], 'calls.jsonl')):
            c = json.loads(l)
            if c.get('kind') != 'call': continue
            cmd = c.get('rcmd') or c.get('cmd') or ''; s = (c.get('client_ms') or c.get('ms') or 0) / 1000.0; n += 1
            kinds = [k_ for k_, rx in (('typecheck', r'test:typecheck|\btsc\b|tsgo'), ('lint', r'test:code|eslint'), ('tests', r'test:app|vitest|pnpm (run )?test\b(?!:)')) if re.search(rx, cmd)]
            t[kinds[0] if len(kinds) == 1 else ('tests' if 'tests' in kinds else 'other')] += s
        arms[arm] = (t, n, ds[0])
    return card, arms

def loop_one(n_, c):
    """One check of the verify loop in the source line: claim id, n, machine, time of day, identical x/y."""
    m = re.search(r'(\d+ vCPU)', c['claim']); n = re.search(r'(\d+ (?:cases|edits|mutants))', c['claim'])
    return '%s %s (%s%s, %s, identical %s)' % (n_, c['id'], 'median of ' + n.group(1) if n else 'median', ', ' + m.group(1) if m else '', when(c).split(' ', 1)[1], c['equal_outputs'].split(';')[0].split(' ')[0])

def c_verify_loop(cid):
    cl = card_loop()
    if cl:
        card, arms = cl; rows = []; tot = {}
        for arm, label, col in (('plain', 'plain sandbox', GREY), ('keel', 'keel', None)):
            t, n, d = arms[arm]; tot[arm] = sum(t.values())
            rows.append(dict(label=label, sub='%d shell calls, one Claude Code agent' % n, v=tot[arm], text=sig(tot[arm]) + ' s', arm=arm,
                             segs=[(k_, t[k_], sig(t[k_]) + ' s') for k_ in ('tests', 'lint', 'typecheck', 'other') if t[k_] > 0]))
        tw_ = card.get('tool_wait') or {}
        for r_ in rows:
            cv = tw_.get(r_['arm'])
            if not cv: continue
            if abs(cv - tot[r_['arm']]) > max(0.03 * cv, 0.5): raise Missing('live/demo/card.json tool_wait.%s (%s s) and the calls of live/runs/%s (%s s) disagree' % (r_['arm'], cv, run_name(card), sig(tot[r_['arm']])))
            f_ = cv / tot[r_['arm']]; tot[r_['arm']] = cv; r_['v'] = cv; r_['text'] = sig(cv) + ' s'; r_['segs'] = [(a, b_ * f_, c_) for a, b_, c_ in r_['segs']]
        unnamed = max(arms[a][0]['other'] / max(sum(arms[a][0].values()), 1e-9) for a in arms)
        split = unnamed <= 0.10
        v = verdict(tot['plain'], tot['keel']); rows[0]['color'] = GREY; rows[1]['color'] = kcol(v)
        if split:
            rows[0]['seglabels'] = True
            rows[1]['segnote'] = ' \u00b7 '.join('%s [[%s]]' % (a, c_) for a, b_, c_ in rows[1]['segs'])
        else:
            for r_ in rows: del r_['segs']
        hl = 'One ticket, two Claude Code agents: the plain one waited [[%s s]] on its checks, the keel one [[%s s]].' % (sig(tot['plain']), sig(tot['keel']))
        mach = card.get('machines') or {}
        source = ('live/demo/card.json, run %s: one pair of Claude Code agents (%s), the same ticket, started at the same instant; seconds each agent waited on its shell calls%s. '
                  'Plain: its own %s sandbox; keel: one shared %s machine. Solved in a cold recheck: plain %s, keel %s. Time to done: %s s vs %s s. '
                  'Written %s UTC. Per-call files: live/runs/%s/*/calls.jsonl.') % (
            run_name(card), card.get('model'), ', by check (calls that chain several checks count as tests)' if split else '', mach.get('plain'), mach.get('keel'), card.get('solved_plain'), card.get('solved_keel'), sig(card.get('time_plain') or 0), sig(card.get('time_keel') or 0),
            utc(card.get('written') or 0), run_name(card)) + ('' if split else ' The split by check is not drawn: %s%% of one agent\'s waiting was in calls whose command line names no check (a script).' % sig(unnamed * 100, 2)) + card_notes(card)
        rt = ratio_words(tot['plain'], tot['keel'], 'less waiting', 'more waiting'); words = 'One ticket: seconds waiting on checks.'
        if cid == 'verify-loop' and not card_claims(card):
            WAIT.append(('verify-loop (claim ids only; the chart is built)', 'live/demo/card.json is run %s and claims.json has no measured claim with result_file live/runs/%s/card.json yet, so claim_ids is empty' % (run_name(card), run_name(card))))
        emit(cid, hero_bars(words, rows, rt) if cid == 'verify-loop' else chart_bars(hl, rows, rt, source, 'seconds waiting on shell calls'), hl, source, card_claims(card), 'bash live/demo.sh <mutants>; python3 deck/charts/build.py',
             dict(plain=arms['plain'][0], keel=arms['keel'][0]), on_chart=words if cid == 'verify-loop' else None)
        return
    if cid == 'verify-loop':
        others = sorted(f for f in os.listdir(P('live/demo')) if re.match(r'card.+\.json$', f)) if os.path.isdir(P('live/demo')) else []
        WAIT.append(('verify-loop (demo pair)', 'live/demo/card.json is missing%s: drawn from workload/cold.md + the three claim medians until then' % ((' (%s exist, not used: the chosen take must be card.json)' % ', '.join(others)) if others else '')))
    cc, t = cold_md(); segs, cs = loop_keel()
    b = [(name, t[script][0]) for name, _, script in LOOP]; tb = sum(v for _, v in b); tk = sum(o for _, o, _ in segs)
    rows = [dict(label='plain sandbox', sub='every check runs cold', v=tb, text=sig(tb) + ' s', color=GREY, seglabels=True, segs=[(n_, v, sig(v) + ' s') for n_, v in b]),
            dict(label='keel', sub='same three commands', v=tk, text=sig(tk) + ' s', color=KEEL, segs=[(n_, o, sig(o) + ' s') for n_, o, _ in segs],
                 segnote=' \u00b7 '.join('%s [[%s s]]' % (n_, sig(o)) for n_, o, _ in segs))]
    hl = 'One verify after a small edit (tests, lint, typecheck) takes [[%s s]] in a plain sandbox and [[%s s]] on keel.' % (sig(tb), sig(tk))
    one = loop_one
    source = ('NOT one run: three checks measured separately and added up. Plain: cold run 1 of each pnpm script, %s (wl.cold, workload/cold.md, %s). '
              'keel: %s. Machine sizes differ: verify-loop-own-baselines.svg has each check against cold on the same machine.') % (
        re.sub(r'^Cold baseline, ', '', cc['claim']).split(', run 1')[0], when(cc), '; '.join(one(n_, c) for (n_, _, _), c in zip(LOOP, cs)))
    words = 'One verify after a small edit.'
    emit(cid, hero_bars(words, rows, ratio_words(tb, tk)) if cid == 'verify-loop' else chart_bars(hl, rows, ratio_words(tb, tk), source, 'seconds'), hl, source, ['wl.cold'] + [c['id'] for c in cs],
         'python3 claims/build.py && python3 deck/charts/build.py', dict(plain=dict(b), keel={n_: o for n_, o, _ in segs}), on_chart=words if cid == 'verify-loop' else None)

def run_name(card): return card.get('run')
def utc(ts): return datetime.datetime.fromtimestamp(ts, datetime.timezone.utc).strftime('%-d.%-m.%Y %H:%M')

def c_verify_loop_own(cid):
    segs, cs = loop_keel()
    tb = sum(b for _, _, b in segs); tk = sum(o for _, o, _ in segs)
    rows = [dict(label='cold', sub='same command, same test bench', v=tb, text=sig(tb) + ' s', color=GREY, seglabels=True, segs=[(n_, b, sig(b) + ' s') for n_, _, b in segs]),
            dict(label='keel', sub='same three commands', v=tk, text=sig(tk) + ' s', color=KEEL, segs=[(n_, o, sig(o) + ' s') for n_, o, _ in segs],
                 segnote=' \u00b7 '.join('%s [[%s s]]' % (n_, sig(o)) for n_, o, _ in segs))]
    hl = 'Against the cold run of the same command in the same measurement, one verify takes [[%s s]] cold and [[%s s]] on keel.' % (sig(tb), sig(tk))
    source = ('NOT one run: the medians of three claims added up; grey = the cold run of the same command inside each claim, on the same machine as its keel number. Measured %s: %s. Result files: %s.') % (
        when(cs[0]).split(' ', 1)[0], '; '.join(loop_one(n_, c) for (n_, _, _), c in zip(LOOP, cs)), ', '.join(c.get('result_file') or '-' for c in cs))
    emit(cid, chart_bars(hl, rows, ratio_words(tb, tk), source, 'seconds'), hl, source, [c['id'] for c in cs], 'python3 claims/build.py && python3 deck/charts/build.py',
         dict(cold={n_: b for n_, _, b in segs}, keel={n_: o for n_, o, _ in segs}))

def pair_from_claim(cid, claim_id, hl_fn, base_label, base_sub, keel_label, keel_sub, less='less time', more='more time', annot_fn=None, extra_claims=(), lead='', tail=''):
    c = claim(claim_id); b, o, u = time_pair(c); v = verdict(b, o)
    ex = [claim(x) for x in extra_claims]
    tb, tk = sig(b) + ' ' + u, sig(o) + ' ' + u
    hl = hl_fn(tb, tk, c, ex)
    rows = [dict(label=base_label, sub=base_sub, v=b, text=tb, color=GREY), dict(label=keel_label, sub=keel_sub, v=o, text=tk, color=kcol(v))]
    source = src(c, lead) + (' ' + tail(c, ex) if tail else '')
    svg = chart_bars(hl, rows, ratio_words(b, o, less, more), source, 'seconds' if u == 's' else 'milliseconds', annot=annot_fn(c, ex) if annot_fn else None)
    emit(cid, svg, hl, source, [c['id']] + [x['id'] for x in ex], c.get('repro') or '', dict(baseline=b, keel=o, unit=u))

def rx(pat, s, what):
    m = re.search(pat, s or '')
    if not m: raise Missing('cannot read %s from the claim text' % what)
    return m.groups() if m.lastindex and m.lastindex > 1 else m.group(1)

def c_tests(cid):
    pair_from_claim(cid, 'warm.vitest_cov',
        lambda tb, tk, c, ex: 'After an edit, keel answers the full test command in [[%s]] instead of [[%s]] (median); the test verdicts matched in [[%s]] of [[%s]] cases.' % ((tk, tb) + rx(r'^(\d+)/(\d+) same per-test verdicts', c.get('equal_outputs'), 'x/y same verdicts')),
        'cold full run', 'pnpm test:app, every file', 'keel', 'only the files the edit reaches',
        annot_fn=lambda c, ex: 'same verdicts in %s of %s cases' % rx(r'^(\d+)/(\d+) same per-test verdicts', c.get('equal_outputs'), 'x/y same verdicts'),
        tail=lambda c, ex: 'Claim verdict "%s": %s.' % (c.get('verdict'), (c.get('note') or 'see outputs').split(':')[0]))

def c_typecheck(cid):
    pair_from_claim(cid, 'warm.tsc_body', lambda tb, tk, c, ex: 'Typecheck after an edit takes [[%s]] on keel instead of [[%s]], because the type checker is already loaded.' % (tk, tb),
        'cold tsc', 'pnpm test:typecheck', 'keel', 'tsc kept in memory')

def c_tsgo(cid):
    pair_from_claim(cid, 'native.tsgo', lambda tb, tk, c, ex: "Where tsgo's answer is proven equal to tsc's, a cold typecheck takes [[%s]] instead of [[%s]]." % (tk, tb),
        'tsc', 'cold typecheck', 'keel: tsgo', 'native TypeScript 7 preview')

def c_lint(cid):
    pair_from_claim(cid, 'rw.lint_first_call', lambda tb, tk, c, ex: 'The first lint after an edit takes [[%s]] on keel instead of [[%s]]: unchanged files are proven unchanged, not linted again.' % (tk, tb),
        'ESLint', 'pnpm test:code, whole tree', 'keel', 'keel-lint + warm ESLint')

def c_clone(cid):
    def hl(tb, tk, c, ex):
        return 'A new isolated machine is ready in [[%s]] as a memory clone; boat fork --wait takes [[%s]].' % (tk, tb)
    pair_from_claim(cid, 'sub.clone', hl, 'boat fork --wait', 'a new sandbox from a fork', 'keel', 'Firecracker memory clone')

def c_remote(cid):
    pair_from_claim(cid, 'mesh.first_contact', lambda tb, tk, c, ex: 'A warm template gives its first answer on an empty machine in [[%s]]; with boat fork it takes [[%s]].' % (tk, tb),
        'boat fork', '+ celld restart + first clone', 'keel remote fork', 'pages pulled on demand over IPv6')

def c_resume(cid):
    pair_from_claim(cid, 'res.w2_full_source_edit',
        lambda tb, tk, c, ex: 'Best case only: a full test run resumed from a checkpoint finishes in [[%s]] instead of [[%s]]; the median edit gains nothing.' % (tk, tb),
        'cold full suite', 'unmodified vitest', 'keel', 'resumed mid-run from a checkpoint', extra_claims=('res.w2_full_median',),
        tail=lambda c, ex: 'Median of other edits, claim res.w2_full_median: %s s cold vs %s s resumed (%s).' % (sig(ex[0]['baseline']), sig(ex[0]['ours']), ex[0]['equal_outputs']))

def c_pydantic(cid):
    def hl(tb, tk, c, ex):
        return 'On a second stack (pydantic, Python) the same [[%s]] agent sessions waited [[%s]] on tools instead of [[%s]].' % (rx(r'(\d+) agent sessions', c['claim'], 'the session count'), tk, tb)
    pair_from_claim(cid, 'gen.v3_sessions', hl, 'plain sandboxes', 'one cold sandbox per session', 'keel', 'coverage-selected test files', less='less waiting', more='more waiting', extra_claims=('gen.w2_gitdir',),
        tail=lambda c, ex: 'Before that, keel unchanged LOST on this stack: %s s vs %s s (claim gen.w2_gitdir).' % (sig(ex[0]['baseline']), sig(ex[0]['ours'])))

def c_trace(cid):
    a = claim('trace.vs_strace'); b = claim('trace.overhead')
    if not ((a.get('unit') or '').startswith('s') and (b.get('unit') or '').startswith('s')) or abs(a['ours'] - b['ours']) > 1e-9: raise Missing('trace claims do not share the keel-trace run')
    un, kt, st = b['baseline'], a['ours'], a['baseline']
    rows = [dict(label='no tracer', sub='full ESLint run', v=un, text=sig(un) + ' s', color=GREY),
            dict(label='keel-trace', sub='eBPF, in the kernel', v=kt, text=sig(kt) + ' s', color=KEEL),
            dict(label='strace', sub='strace -f --seccomp-bpf', v=st, text=sig(st) + ' s', color=GREY)]
    hl = 'Recording every file a full ESLint run reads: [[%s s]] with keel-trace, [[%s s]] with strace, [[%s s]] with no tracer.' % (sig(kt), sig(st), sig(un))
    source = src(a) + ' ' + src(b)
    emit(cid, chart_bars(hl, rows, (sig(st / kt) + 'x', 'less time than strace', 'win'), source, 'seconds', annot='+%s s over no tracer' % sig(kt - un, 2)), hl, source, [a['id'], b['id']], a.get('repro') or '',
         dict(untraced=un, keel_trace=kt, strace=st, unit='s'))

# ---- per-call files of a race run
def run_calls(d):
    p = P('race/results', d, 'calls.jsonl')
    if not os.path.exists(p): raise Missing('race/results/%s/calls.jsonl is missing' % d)
    sys.path.insert(0, P('race'))
    try:
        import cost  # race/cost.py: wait_s(call, side) is the tool-wait definition of race/report.py
    except Exception as e:
        raise Missing('race/cost.py cannot be imported (%s)' % e)
    side = {'baseline': {}, 'keel': {}}
    for l in open(p):
        if not l.strip(): continue
        c = json.loads(l)
        if c.get('kind') == 'call' and c.get('side') in side and not c.get('error'): side[c['side']][(c['session'], c['idx'])] = c
    keys = sorted(set(side['baseline']) & set(side['keel']), key=str)
    if not keys: raise Missing('race/results/%s: no call finished on both sides' % d)
    rows = [(k_, cost.wait_s(side['baseline'][k_], 'baseline'), cost.wait_s(side['keel'][k_], 'keel'), side['baseline'][k_], side['keel'][k_]) for k_ in keys]
    return rows, len(set(k_[0] for k_ in side['baseline']))

def table_info(d):
    """race/results/<d>/table.md (written by race/report.py): the like-for-like totals, sessions, identical outputs, cost."""
    p = P('race/results', d, 'table.md')
    if not os.path.exists(p): raise Missing('race/results/%s/table.md is missing' % d)
    t = open(p).read(); num = lambda s: float(s.replace(',', ''))
    m = re.search(r'### Calls finished on both sides \((\d+)\).*?\*\*total tool-wait s\*\* \| \*\*([\d.,]+)\*\* \| \*\*([\d.,]+)\*\*', t, re.S)
    s = re.search(r'Sessions finished: baseline (\d+)/(\d+), keel (\d+)/(\d+)', t)
    if not m or not s: raise Missing('race/results/%s/table.md has no like-for-like totals or session counts' % d)
    i = dict(dir=d, calls=int(m.group(1)), b=num(m.group(2)), k=num(m.group(3)), agents=int(s.group(2)), fin_b=int(s.group(1)), fin_k=int(s.group(3)),
             when=utc(os.path.getmtime(p)) + ' UTC', claim=None, cost=None, ident=None, ident_fs=None)
    m = re.search(r'normalised output identical: \*\*(\d+) / (\d+)\*\*', t)
    if m: i['ident'] = '%s/%s' % m.groups()
    m = re.search(r'dropping fs metadata[^*\n]*\*\*(\d+) / (\d+)\*\*', t)
    if m: i['ident_fs'] = '%s/%s' % m.groups()
    m = re.search(r'\| \$ with real think time \| \$([\d.]+) \| \$([\d.]+) \|', t)
    if m: i['cost'] = (float(m.group(1)), float(m.group(2)))
    for c in CL.values():
        if c.get('status') == 'measured' and c.get('result_file') == 'race/results/%s/table.md' % d and (c.get('unit') or '').startswith('s tool-wait'): i['claim'] = c['id']
    m = re.search(r'### All calls each side finished.*?\| tool calls \(errors\) \| \d+ \((\d+)\) \| \d+ \((\d+)\) \|', t, re.S)
    i['errs'] = (int(m.group(1)), int(m.group(2))) if m else None
    m = re.search(r'tool-wait per agent session, the (\d+) sessions finished on both sides: baseline mean ([\d.,]+) s \(median ([\d.,]+)\) vs keel mean ([\d.,]+) s \(median ([\d.,]+)\)', t)
    i['per_session'] = (int(m.group(1)),) + tuple(num(x) for x in m.groups()[1:]) if m else None
    i['machines'] = machines(d)
    return i

def race_src(i):
    nm, mk = i['machines']; extra = ''
    if i.get('errs'): extra += ' Calls that ended in an error (left out of the comparison): plain %d, keel %d.' % i['errs']
    if i.get('per_session'): extra += ' The table\'s own per-session line, %d sessions finished on both sides: mean %s vs %s s, median %s vs %s s.' % ((i['per_session'][0],) + tuple(sig(x) for x in (i['per_session'][1], i['per_session'][3], i['per_session'][2], i['per_session'][4])))
    return ('race/results/%s/table.md: %s recorded agent sessions replayed, %s tool calls finished on both sides; plain = one default sandbox per agent, keel = %d %s machines; '
            'tool-wait = server-side seconds per call, summed; sessions finished: plain %d/%d, keel %d/%d; written %s; identical outputs %s normalised, %s after dropping fs metadata.%s') % (
        i['dir'], sig(i['agents']), sig(i['calls'], 5), nm, mk, i['fin_b'], i['agents'], i['fin_k'], i['agents'], i['when'], i['ident'], i['ident_fs'], ((' Claim %s, verdict "%s".' % (i['claim'], CL[i['claim']].get('verdict'))) if i['claim'] else ' No claim id yet.') + extra)

def machines(d):
    p = P('race/results', d, 'keel-machines.txt')
    if not os.path.exists(p): raise Missing('race/results/%s/keel-machines.txt is missing' % d)
    kind, n = open(p).read().strip().split(':')
    return int(n), kind

def run_of(c): return (c.get('result_file') or '').split('/')[2]

def claim_for_run(d):
    for c in CL.values():
        if c.get('status') == 'measured' and (c.get('result_file') or '') == 'race/results/%s/table.md' % d and (c.get('unit') or '').startswith('s tool-wait') and c.get('baseline') is not None:
            return c
    raise Missing('no measured tool-wait claim names race/results/%s/table.md' % d)

def nice(v):
    e = 10 ** len(str(int(v))) / 10.0
    for m in (1, 2, 2.5, 5, 10):
        if v <= m * e: return m * e
    return v

def strip(cid, d, kind_words):
    i = table_info(d); rows, _ = run_calls(d); n = len(rows); nsess = i['agents']
    sb = sum(r[1] for r in rows); sk = sum(r[2] for r in rows)
    if n != i['calls'] or abs(sb - i['b']) > max(1.0, 0.002 * i['b']) or abs(sk - i['k']) > max(1.0, 0.002 * i['k']):
        raise Missing('race/results/%s: the per-call file gives %d calls, %.1f / %.1f s; table.md says %d, %s / %s' % (d, n, sb, sk, i['calls'], i['b'], i['k']))
    nm, mk = i['machines']; v = verdict(sb, sk); col = kcol(v)
    vmax = max(max(r[1], r[2]) for r in rows); step = nice(vmax / 5.0); xmax = step * -(-vmax // step)
    x0, x1 = 470, 1800; rad, op = (9, 0.85) if n <= 80 else ((6, 0.6) if n <= 400 else (4, 0.42)); hh = 70; AY = 716
    X = lambda s: x0 + s / xmax * (x1 - x0)
    cy = {'b': 372, 'k': 584}
    hl = 'The same [[%s]] tool calls of [[%s]] %s waited [[%s s]] on plain sandboxes and [[%s s]] on keel%s' % (sig(n, 4), sig(nsess), kind_words, sig(sb), sig(sk), ': a loss.' if v == 'loss' else '.')
    o = [head(hl), '<g id="plot">', hair(x0 - 0.5, cy['b'] - hh - 26, x0 - 0.5, AY), hair(x0, AY + 0.5, x1, AY + 0.5)]
    t = 0.0
    while t <= xmax + 1e-9:
        o.append(hair(X(t), AY, X(t), AY + 12, 0.35)); o.append(T(X(t), AY + 44, sig(t) + (' s' if t else ''), 24, GREY, mono=True, anchor='middle')); t += step
    o.append(T(x1, AY + 80, 'seconds one tool call took, both rows on one scale from zero; one dot = one call', MINPX, GREY, anchor='end'))
    for key, label, sub, tot, fill in (('b', 'plain sandboxes', 'one per agent', sb, GREY), ('k', 'keel', '%d %s machines' % (nm, mk), sk, col)):
        o.append(T(LM, cy[key] - 6, label, 36, INK, weight=600)); o.append(T(LM, cy[key] + 28, sub, 24, GREY))
        o.append(T(LM, cy[key] + 66, 'sum [[%s s]]' % sig(tot), 28, INK2))
    dots = {'b': [], 'k': []}
    for k_, b, kk, cb, ck in rows:
        j = (zlib.crc32(('%s/%s' % k_).encode()) % 2001 / 1000.0 - 1.0) * hh
        title = esc('%s #%s %s: %s s -> %s s (%s)' % (k_[0], k_[1], cb.get('tool'), sig(b), sig(kk), ck.get('how')))
        dots['b'].append('<circle cx="%.1f" cy="%.1f" r="%d"><title>%s</title></circle>' % (X(b), cy['b'] + j, rad, title))
        dots['k'].append('<circle cx="%.1f" cy="%.1f" r="%d"><title>%s</title></circle>' % (X(kk), cy['k'] + j, rad, title))
    o.append('<g class="dots base" fill="%s" fill-opacity="%.2f">%s</g>' % (DIM, op, ''.join(dots['b'])))
    o.append('<g class="dots keel" fill="%s" fill-opacity="%.2f">%s</g>' % (col, op, ''.join(dots['k'])))
    # the one annotation: the call with the largest change AMONG the calls whose output was the same bytes on both sides, as a link between its two dots
    same = [r for r in rows if r[3].get('out_sha') and r[3].get('out_sha') == r[4].get('out_sha')]
    big = max(same or rows, key=lambda r: abs(r[1] - r[2])); j = (zlib.crc32(('%s/%s' % big[0]).encode()) % 2001 / 1000.0 - 1.0) * hh
    bx, by, kx, ky = X(big[1]), cy['b'] + j, X(big[2]), cy['k'] + j
    o.append('<line x1="%.1f" y1="%.1f" x2="%.1f" y2="%.1f" stroke="#fff" stroke-opacity="0.45" stroke-width="1.5"/>' % (bx, by, kx, ky))
    o.append('<circle cx="%.1f" cy="%.1f" r="%d" fill="none" stroke="#fff" stroke-width="2"/><circle cx="%.1f" cy="%.1f" r="%d" fill="none" stroke="#fff" stroke-width="2"/>' % (bx, by, rad + 6, kx, ky, rad + 6))
    an = 'one %s call%s: [[%s s]] plain, [[%s s]] keel' % (big[3].get('tool'), ', same output' if same else '', sig(big[1]), sig(big[2]))
    mx = (bx + kx) / 2.0; right = mx < (x0 + x1) / 2.0; aw = tw(an, 28) + 20
    ax = min(mx + 26, x1 + 40 - aw) if right else max(mx - 26, x0 + 20 + aw)
    o.append(T(ax, (cy['b'] + cy['k']) / 2.0 + 10, an, 28, INK, anchor='start' if right else 'end', extra=' stroke="%s" stroke-width="12" stroke-linejoin="round" paint-order="stroke"' % BG))
    num, words, _ = ratio_words(sb, sk, 'less waiting on the same calls', 'more waiting on the same calls')
    o.append(T(x0, 892, num, 72, INK if v == 'even' else col, mono=True, weight=600)); o.append(T(x0 + tw(num, 72, True) + 24, 892, words, 36, INK))
    o.append('</g>')
    source = race_src(i) + ' Dots: race/results/%s/calls.jsonl, tool-wait per call as race/cost.py defines it; build.py checks that their sums equal table.md.' % d
    o.append(foot(source))
    emit(cid, frame('\n'.join(o), vis(hl)), hl, source, [i['claim']] if i['claim'] else [], 'python3 race/report.py race/results/%s --keel-machines %s:%d' % (d, mk, nm), dict(calls=n, sessions=nsess, baseline_sum_s=round(sb, 1), keel_sum_s=round(sk, 1)))

def newest_micro():
    R = P('race/results')
    ds = sorted(d for d in os.listdir(R) if d.startswith('micro-') and os.path.exists(os.path.join(R, d, 'table.md')) and os.path.exists(os.path.join(R, d, 'calls.jsonl')))
    if not ds: raise Missing('no race/results/micro-*/ with table.md and calls.jsonl')
    return ds[-1]

def final_claims():
    """measured tool-wait claims of the final N=100 runs (race/final.sh marks their dirs with a FINAL file)."""
    R = P('race/results'); out = []
    for d in sorted(os.listdir(R)):
        f = os.path.join(R, d, 'FINAL')
        if os.path.exists(f) and os.path.exists(os.path.join(R, d, 'table.md')):
            try: out.append((open(f).read().strip(), claim_for_run(d)))
            except Missing: pass
    return out

def c_strip_micro(cid): strip(cid, newest_micro(), 'recorded agent sessions')
def c_strip_n100(cid): strip(cid, run_of(claim('race.n100_6large')), 'agents')
def final_dirs():
    R = P('race/results')
    return [d for d in sorted(os.listdir(R)) if not os.path.islink(os.path.join(R, d)) and os.path.exists(os.path.join(R, d, 'FINAL')) and os.path.exists(os.path.join(R, d, 'table.md')) and os.path.exists(os.path.join(R, d, 'calls.jsonl'))]
def c_strip_final(cid):
    f = final_dirs()
    if not f: raise Missing('the final N=100 run has no table.md yet (race/results/<run>/FINAL + table.md, written by race/final.sh)')
    f = [d for d in f if ('warm' in open(P('race/results', d, 'FINAL')).read()) == cid.endswith('warm')]
    if not f: raise Missing('the final N=100 run%s has no FINAL + table.md + calls.jsonl yet (race/final.sh)' % (' with a warm memo' if cid.endswith('warm') else ''))
    strip(cid, f[-1], 'agents in the final run%s' % (' with a warm memo' if cid.endswith('warm') else ' (memo emptied first)'))

# ---- agents vs time and cost
def cost_claim(c):
    for x in CL.values():
        if x.get('status') == 'measured' and x.get('result_file') == c.get('result_file') and (x.get('unit') or '').startswith('$') and x.get('baseline') is not None: return x
    return None

def c_scale(cid):
    """Proof for scale.svg: EVERY measured run with both sides, wins and losses, per agent."""
    rows = []; srcs = []; ids = []
    seen = set()
    def race_row(d, tag=''):
        if d in seen: return
        seen.add(d); i = table_info(d); nm, mk = i['machines']; N = i['agents']
        rows.append(dict(n=N, order=(N, 0, d), label='%s agents' % sig(N), sub='%s%d %s, %s calls%s' % (tag, nm, mk, sig(i['calls'], 5), (', %d/%d done' % (i['fin_k'], N)) if i['fin_k'] != N else ''),
                         t=(i['b'] / N, i['k'] / N), c=(i['cost'][0] / N * 100, i['cost'][1] / N * 100) if i['cost'] else None))
        srcs.append(race_src(i))
        if i['claim']: ids.append(i['claim'])
    for getter, tag in ((newest_micro, ''), (lambda: run_of(claim('race.n10_14large')), ''), (lambda: run_of(claim('race.n100_6large')), '')):
        try: race_row(getter(), tag)
        except Missing as e: WAIT.append((cid + ' (one row)', str(e)))
    for d in final_dirs():
        try: race_row(d, 'final warm, ' if 'warm' in open(P('race/results', d, 'FINAL')).read() else 'final cold, ')
        except Missing as e: WAIT.append((cid + ' (final row)', str(e)))
    for run in ('r1', 's1'):
        try:
            lt, lc = claim('live.%s.tool_wait' % run), claim('live.%s.cost' % run); rd = os.path.dirname(P(lt['result_file']))
            n = len([d for d in os.listdir(rd) if d.startswith('plain-')])
            if not n: raise Missing('live/runs/%s has no plain-* agent directories' % run)
            m = re.search(r'keel (\d+/\d+)', lt.get('equal_outputs') or '')
            rows.append(dict(n=n, order=(n, 1, run), label='%s live agents' % sig(n), sub='run %s%s' % (run, (', keel solved ' + m.group(1)) if m else ''),
                             t=(lt['baseline'] / n, lt['ours'] / n), c=(lc['baseline'] / n * 100, lc['ours'] / n * 100)))
            srcs.append(src(lt)); ids += [lt['id'], lc['id']]
        except Missing as e: WAIT.append((cid + ' (live row %s)' % run, str(e)))
    try:
        cl = card_loop() if os.path.exists(P('live/demo/card.json')) else None
        if cl:
            card = cl[0]; tw_ = card.get('tool_wait') or {}
            rows.append(dict(n=1, order=(1, 0, ''), label='1 live agent', sub='demo pair %s, alone on a large' % card.get('run'), t=(tw_['plain'], tw_['keel']), c=(card['cost_plain'] * 100, card['cost_keel_whole'] * 100)))
            srcs.append('1 live agent: live/demo/card.json (run %s), keel cost = the whole large machine for the session.%s' % (card.get('run'), card_notes(card)))
            ids += card_claims(card)
        else: WAIT.append((cid + ' (1-agent row)', 'live/demo/card.json is missing'))
    except Missing as e: WAIT.append((cid + ' (1-agent row)', str(e)))
    if len(rows) < 2: raise Missing('fewer than two measured runs')
    rows.sort(key=lambda r: r['order'])
    top = 292; pitch = min(150, (900 - top) / len(rows)); bh = 40 if pitch >= 140 else (30 if pitch >= 84 else 26)
    A = dict(x0=500, w=290, rx=960, title='seconds waiting on tools, per agent'); B = dict(x0=1190, w=290, rx=1650, title='machine cost, cents per agent')
    cheaper = [r for r in rows if r['c'] and verdict(*r['c']) == 'win']; faster = [r for r in rows if verdict(*r['t']) == 'win']
    hl = 'Every measured run, [[%s]] to [[%s]] agents: keel waited less in [[%d]] of [[%d]] and cost less in [[%d]] of [[%d]].' % (
        sig(rows[0]['n']), sig(rows[-1]['n']), len(faster), len(rows), len(cheaper), len([r for r in rows if r['c']]))
    o = [head(hl), '<g id="plot">', T(A['x0'], 268, A['title'], 26, INK2), T(B['x0'], 268, B['title'], 26, INK2)]
    tmax = max(max(r['t']) for r in rows); cmax = max(max(r['c']) for r in rows if r['c'])
    for i, r in enumerate(rows):
        y = top + i * pitch
        o.append(T(LM - 20, y + 30, r['label'], 32, INK, weight=600)); o.append(T(LM - 20, y + 60, r['sub'], MINPX, GREY))
        for pn, val, vm, unit in ((A, r['t'], tmax, ' s'), (B, r['c'], cmax, ' ¢')):
            if not val: continue
            v = verdict(*val); num, words, _ = ratio_words(val[0], val[1], 'less', 'more')
            o.append(small_pair(pn['x0'], y, pn['w'], val[0], val[1], sig3(val[0]) + unit, sig3(val[1]) + unit, vm, kcol(v), bh=bh, gap=6, vsize=28, title=r['label']))
            o.append(T(pn['rx'], y + bh + 13, (num + ' ' + words).strip(), 28, INK if v == 'even' else kcol(v), mono=True, weight=600))
    o.append(T(A['x0'], top + len(rows) * pitch + 16, 'grey = one plain sandbox per agent; one scale per column, from zero; final cold = memo emptied first, final warm = memo kept', MINPX, GREY))
    o.append('</g>')
    source = ('Tool-wait and Boat list-price cost of each run divided by its number of agents (tool-wait: calls finished on both sides). ' + ' '.join(srcs))
    short = 'Per agent = the run total divided by its agents (race/results/<run>/table.md, live/runs/<run>/summary.json, live/demo/card.json). Replay rows: tool-wait of the calls finished on both sides, cost of the whole run at Boat list price. Claims: %s. n, machine sizes, dates and identical outputs of every row: manifest.json.' % ', '.join(ids)
    o.append(foot(short))
    emit(cid, frame('\n'.join(o), vis(hl)), hl, source, ids, 'python3 race/report.py <run dir> --keel-machines <machines>; python3 live/report.py <run>; python3 deck/charts/build.py',
         dict(rows=[dict(agents=r['n'], label=r['label'], sub=r['sub'], tool_wait_s_per_agent=[round(x, 2) for x in r['t']], cents_per_agent=[round(x, 4) for x in r['c']] if r['c'] else None) for r in rows]))

def card_notes(card):
    n = card.get('notes') or []
    return (' Notes written on the card: ' + '; '.join(n) + '.') if n else ''

def card_claims(card):
    f = 'live/runs/%s/card.json' % card.get('run')
    return sorted(c['id'] for k_, c in CL.items() if k_ == c['id'] and c.get('result_file') == f and c.get('status') == 'measured')

# ---- hero: scale (10 agents and 100 agents, plain vs keel)
def scale_runs():
    """The two runs of the hero chart. 10 agents: the newest replay of 10 recorded sessions that has a table.md. 100 agents: the final
    N=100 run once its claim (race.n100_final_cold, else another race.*final* claim) is measured in claims.json, until then race.n100_6large."""
    R = P('race/results'); ten = []; out = []
    for d in sorted(os.listdir(R)):
        m = re.search(r'(\d{8}T\d{6}Z)', d)
        if not m or os.path.islink(os.path.join(R, d)) or d.startswith(('aborted', 'noise')) or not os.path.exists(os.path.join(R, d, 'table.md')): continue
        try: i = table_info(d)
        except Missing: continue
        if i['agents'] == 10: ten.append((m.group(1), d, i))
    if ten: out.append(max(ten)[2])
    else: WAIT.append(('scale (10 agents)', 'no race/results/<run>/table.md of a 10-session replay'))
    isrun = lambda c: c.get('status') == 'measured' and c.get('baseline') is not None and re.match(r'race/results/[^/]+/table\.md$', c.get('result_file') or '')
    fin = [c for c in CL.values() if re.match(r'race\.\w*final', c['id']) and isrun(c) and (c['id'] == 'race.final' or (c.get('unit') or '').startswith('s tool-wait'))]
    fin.sort(key=lambda c: (c['id'] != 'race.final', 'cold' not in c['id'], c['id']))
    try: out.append(table_info(run_of(fin[0] if fin else claim('race.n100_6large'))))
    except Missing as e: WAIT.append(('scale (100 agents)', str(e)))
    if not fin: WAIT.append(('scale (final N=100 row)', 'no measured race.*final* claim in claims/claims.json yet: the 100-agent pair is race.n100_6large (6 machines)'))
    return out

def sig3(v):
    """sig() for a computed value, trailing zero kept so a pair reads at one precision (1.70 next to 0.513)."""
    s = sig(v); n = len(re.sub(r'\D', '', s).lstrip('0'))
    return s if n >= 3 or float(v) == int(v) else (s if '.' in s else s + '.') + '0' * (3 - n)

def c_scale_hero(cid):
    runs = scale_runs()
    if not runs: raise Missing('no measured 10-agent or 100-agent run')
    rows = []
    for i in runs:
        N = i['agents']; rows.append(dict(i=i, n=N, t=(i['b'] / N, i['k'] / N), c=(i['cost'][0] / N * 100, i['cost'][1] / N * 100) if i['cost'] else None))
    tv = [verdict(*r['t']) for r in rows]; word = {'win': 'faster', 'loss': 'slower', 'even': 'even'}
    if all(v == 'win' for v in tv): words = 'Agents wait less on keel.'
    elif all(v == 'loss' for v in tv): words = 'Agents wait longer on keel.'
    else: words = ', '.join('%s at %s' % (word[v], sig(r['n'])) for v, r in zip(tv, rows)); words = words[0].upper() + words[1:] + '.'
    tmax = max(max(r['t']) for r in rows); cs = [r['c'] for r in rows if r['c']]; cmax = max(max(c) for c in cs) if cs else None
    o = [hero_head(words), '<g id="plot">']; PX = (LM, 1040) if len(rows) > 1 else (LM,)
    y1, bh, gap, wm = 440, 88, 8, 420; yc, ch, cg, cw = 858, 34, 6, 200
    for px, r, v in zip(PX, rows, tv):
        i = r['i']; nm, mk = i['machines']; x0 = px + 112; col = kcol(v)
        o.append(HT(px, 336, '%s agents' % sig(r['n']), 68, INK, weight=600))
        o.append('<g class="sub">' + HT(px, 386, 'keel on %d machines' % nm, HMIN, DIM) + '</g>')
        o.append(hair(x0 - 0.5, y1 - 14, x0 - 0.5, y1 + 2 * bh + gap + 14))
        for j, (lab, val, fill) in enumerate((('plain', r['t'][0], GREY), ('keel', r['t'][1], col))):
            y = y1 + j * (bh + gap); w = val / tmax * wm
            o.append(HT(px, y + bh / 2.0 + 11, lab, 32, DIM))
            o.append(bar(x0, y, w, bh, fill, '%s, %s agents: %s s waiting on tools per agent' % (lab, sig(r['n']), sig(val))))
            o.append(HT(x0 + max(w, 3) + 20, y + bh / 2.0 + 19, sig3(val) + ' s', 54, INK, mono=True, weight=600 if j else None, cls='val'))
        num, wd, _ = ratio_words(r['t'][0], r['t'][1], 'less waiting', 'more waiting')
        o.append(HT(x0, 762, num, 112, INK if v == 'even' else col, mono=True, weight=600, cls='ratio'))
        if wd: o.append(HT(x0 + tw(num, 112, True) + 26, 762, wd, 40, INK))
        if r['c']:
            cv = verdict(*r['c']); ccol = kcol(cv); g = ['<g class="cost">', HT(px, yc + ch + cg / 2.0 + 10, 'cost', 32, DIM), hair(x0 - 0.5, yc - 8, x0 - 0.5, yc + 2 * ch + cg + 8)]
            for j, (lab, val, fill) in enumerate((('plain', r['c'][0], GREY), ('keel', r['c'][1], ccol))):
                y = yc + j * (ch + cg); w = val / cmax * cw
                g.append(bar(x0, y, w, ch, fill, '%s, %s agents: %s cents of machine cost per agent' % (lab, sig(r['n']), sig(val))))
                g.append(HT(x0 + max(w, 3) + 14, y + ch / 2.0 + 11, sig3(val) + ' \u00a2', 30, INK, mono=True, weight=600 if j else None))
            num, wd, _ = ratio_words(r['c'][0], r['c'][1], 'less', 'more')
            g.append(HT(px + 500, yc + ch + cg / 2.0 + 12, (num + ' ' + wd).strip(), 34, INK if cv == 'even' else ccol, mono=True, weight=600)); g.append('</g>'); o.append(''.join(g))
    o.append('<g id="note">' + HT(LM, 1010, 'per agent: seconds waiting on tools, cents of machine cost', HMIN, DIM) + '</g>')
    o.append('</g>')
    def sent(r):
        num, wd, v = ratio_words(r['t'][0], r['t'][1], 'less', 'more')
        return '%s agents waited %s s each on plain sandboxes and %s s on keel with %d machines (%s)' % (sig(r['n']), sig(r['t'][0]), sig(r['t'][1]), r['i']['machines'][0], (num + ' ' + wd).strip())
    hl = 'Tool-wait per agent: ' + '; '.join(sent(r) for r in rows) + '.'
    source = ('Per agent = the run total divided by its agents; tool-wait counts only the calls that finished on both sides; cost = the whole run at Boat list price with recorded think time, in cents per agent. '
              'Bars share one scale from zero across both panels (one for seconds, one for cents). 10 agents = the newest 10-session replay with a table.md; 100 agents = the final N=100 claim when it is measured, else race.n100_6large. '
              + ' '.join(race_src(r['i']) for r in rows))
    ids = [r['i']['claim'] for r in rows if r['i']['claim']]
    for x in ('race.final', 'race.final_cost', 'race.final_cpu'):
        if CL.get(x, {}).get('status') == 'measured' and 'final' in ''.join(ids) and CL[x]['id'] not in ids: ids.append(CL[x]['id'])
    emit(cid, frame('\n'.join(o), words), hl, source, ids, 'python3 race/report.py <run dir> --keel-machines <machines>; python3 claims/build.py; python3 deck/charts/build.py',
         dict(rows=[dict(agents=r['n'], run='race/results/' + r['i']['dir'], keel_machines='%d %s' % r['i']['machines'], calls_compared=r['i']['calls'], tool_wait_s_total=[r['i']['b'], r['i']['k']],
                         tool_wait_s_per_agent=[round(x, 2) for x in r['t']], cost_usd_total=list(r['i']['cost']) if r['i']['cost'] else None, cents_per_agent=[round(x, 4) for x in r['c']] if r['c'] else None,
                         sessions_finished=dict(plain=r['i']['fin_b'], keel=r['i']['fin_k']), identical=r['i']['ident'], identical_after_fs_metadata=r['i']['ident_fs']) for r in rows]), on_chart=words)

# ---- losses
def loss_specs():
    S = []
    c = claim('race.n100_6large'); d = run_of(c); nm, mk = machines(d); ns = table_info(d)['agents']
    S.append(dict(id='loss-n100', c=c, label='%s agents on %d machines' % (sig(ns), nm), sub='tool-wait summed, same calls', bl='%s plain sandboxes' % sig(ns), kl='keel, %d %s' % (nm, mk), more='more waiting',
                  hl=lambda tb, tk: 'Loss: with [[%s]] agents on [[%d]] machines keel made them wait [[%s]] in total, against [[%s]] on plain sandboxes.' % (sig(ns), nm, tk, tb)))
    c = claim('warm.vitest_files_21_60'); lo, hi = rx(r'files_(\d+)_(\d+)$', c['id'], 'the bucket')
    S.append(dict(id='loss-wide-edit', c=c, label='Edit reaching %s to %s test files' % (lo, hi), sub='tests, median of those edits', bl='cold full run', kl='keel', more='more time',
                  hl=lambda tb, tk: 'Loss: when an edit reaches [[%s]] to [[%s]] test files, keel answers in [[%s]] and a cold full run in [[%s]].' % (lo, hi, tk, tb)))
    c = claim('sub.clone_vs_process')
    S.append(dict(id='loss-clone-write', c=c, label='A process in a fresh clone', sub='node -e 1, first page writes fault', bl='plain process', kl='in a keel clone', more='more time',
                  hl=lambda tb, tk: 'Loss: a clone pays a page fault for every first write, so node starts in [[%s]] in a clone and in [[%s]] as a plain process.' % (tk, tb)))
    c = claim('wl.memo_ceiling')
    S.append(dict(id='loss-memo-ceiling', c=c, label='A memo of whole commands alone', sub='heavy tool time left, upper bound', bl='every call runs', kl='with a perfect memo', more='', pct=True,
                  hl=lambda tb, tk: 'Loss: a perfect memo of whole commands would remove only [[%s%%]] of heavy tool time ([[%s]] of [[%s]] left).' % (sig((c['baseline'] - c['ours']) / c['baseline'] * 100, 2), tk, tb)))
    return S

def loss_pair(s, full=False):
    c = s['c']; b, o, u = time_pair(c)
    if s.get('pct'): return b, o, u, (sig((b - o) / b * 100, 2) + '%', 'less', 'loss')
    return b, o, u, ratio_words(b, o, 'less', s['more'] if full else 'more')

def c_losses(cid):
    S = loss_specs(); G = []
    for s in S:
        b, o, u, ratio = loss_pair(s)
        G.append(dict(label=s['label'], sub='%s \u00b7 %s' % (s['sub'], s['c']['id']), b=b, k=o, tb=sig(b) + ' ' + u, tk=sig(o) + ' ' + u, ratio=ratio))
    hl = 'Where keel loses, measured: [[%d]] cases, each drawn like a win, with keel in red.' % len(G)
    source = ' '.join(src(s['c']) for s in S)
    short = 'Grey = baseline, red = keel. ' + ' '.join('%s: measured %s, %s.' % (s['c']['id'], when(s['c']), ('outputs ' + s['c']['equal_outputs'].split(';')[0]) if (s['c'].get('equal_outputs') or '-') not in ('-', 'n/a') else 'no outputs to compare') for s in S) + ' Full text of each claim: manifest.json.'
    emit(cid, chart_rows(hl, G, short, 'each pair has its own scale; every scale starts at zero'), hl, source, [s['c']['id'] for s in S], 'python3 claims/build.py && python3 deck/charts/build.py',
         dict(rows=[dict(label=g['label'], baseline=g['b'], keel=g['k'], text=[g['tb'], g['tk']]) for g in G]))

def c_loss_single(i):
    def f(cid):
        s = loss_specs()[i]; b, o, u, ratio = loss_pair(s, True); tb, tk = sig(b) + ' ' + u, sig(o) + ' ' + u
        hl = s['hl'](tb, tk); source = src(s['c'])
        rows = [dict(label=s['bl'], sub=s['sub'] if len(s['sub']) < 30 else '', v=b, text=tb, color=GREY), dict(label=s['kl'], sub='', v=o, text=tk, color=RED)]
        emit(cid, chart_bars(hl, rows, ratio, source, 'seconds' if u == 's' else 'milliseconds'), hl, source, [s['c']['id']], s['c'].get('repro') or '', dict(baseline=b, keel=o, unit=u))
    return f

LAYERS = [('Tests after an edit', 'warm.vitest_cov'), ('Typecheck, tsc kept loaded', 'warm.tsc_body'), ('Typecheck, tsgo', 'native.tsgo'), ('Lint after an edit', 'rw.lint_first_call'),
          ('New machine: clone vs boat fork', 'sub.clone'), ('Remote fork, first answer', 'mesh.first_contact')]

def c_layers(cid):
    G = []; cs = []
    for label, k_ in LAYERS:
        c = claim(k_); b, o, u = time_pair(c); cs.append(c)
        G.append(dict(label=label, sub='%s \u00b7 identical %s' % (c['id'], (c.get('equal_outputs') or '-').split(' ')[0] if re.match(r'\d+/\d+', c.get('equal_outputs') or '') else 'see source'), b=b, k=o, tb=sig(b) + ' ' + u, tk=sig(o) + ' ' + u, ratio=ratio_words(b, o, 'less', 'more')))
    hl = 'One number per layer: the same command, cold in grey and on keel in green.'
    source = ' '.join(src(c) for c in cs)
    short = ' '.join('%s: measured %s.' % (c['id'], when(c)) for c in cs) + ' n, machines and identical outputs of each claim: manifest.json and the single charts.'
    emit(cid, chart_rows(hl, G, short, 'each pair has its own scale; every scale starts at zero'), hl, source, [c['id'] for c in cs], 'python3 claims/build.py && python3 deck/charts/build.py',
         dict(rows=[dict(label=g['label'], baseline=g['b'], keel=g['k'], text=[g['tb'], g['tk']]) for g in G]))

CHARTS = [('scale', c_scale_hero), ('verify-loop', c_verify_loop), ('verify-loop-proof', c_verify_loop), ('verify-loop-own-baselines', c_verify_loop_own),
          ('layer-tests', c_tests), ('layer-typecheck', c_typecheck), ('layer-tsgo', c_tsgo), ('layer-lint', c_lint), ('layer-trace', c_trace), ('layer-clone', c_clone),
          ('layer-remote-fork', c_remote), ('layer-resume', c_resume), ('layer-pydantic', c_pydantic), ('layers-overview', c_layers),
          ('calls-micro', c_strip_micro), ('calls-n100', c_strip_n100), ('calls-final', c_strip_final), ('calls-final-warm', c_strip_final), ('agents-time-cost', c_scale),
          ('losses', c_losses), ('loss-n100', c_loss_single(0)), ('loss-wide-edit', c_loss_single(1)), ('loss-clone-write', c_loss_single(2)), ('loss-memo-ceiling', c_loss_single(3))]

# ---------------------------------------------------------------- outputs
def contact(files):
    cols = 3; tw_, th = 632, 356; pad = 16; rows = -(-len(files) // cols)
    Wc = cols * tw_ + (cols + 1) * pad; Hc = rows * (th + 40) + pad
    # inlined (not <img>) so the deck's own fonts (deck/fonts, Geist + Geist Mono) apply, as they do in the deck
    tiles = ''.join('<figure>%s<figcaption>%s</figcaption></figure>' % (re.sub(r'(<svg[^>]*?) width="\d+" height="\d+"', r'\1 width="%d" height="%d"' % (tw_, th), open(os.path.join(HERE, f)).read(), 1), f) for f in files)
    fonts = ''.join('@font-face{font-family:"%s";src:url(file://%s) format("woff2");font-weight:100 900}' % (n_, P('deck/fonts', f_)) for n_, f_ in (('Geist', 'Geist-Variable.woff2'), ('Geist Mono', 'GeistMono-Variable.woff2')) if os.path.exists(P('deck/fonts', f_)))
    page = ('<!doctype html><meta charset="utf-8"><style>%shtml,body{margin:0;background:%s}body{display:grid;grid-template-columns:repeat(%d,%dpx);gap:0 %dpx;padding:%dpx}'
            'figure{margin:0;height:%dpx}svg{display:block;outline:1px solid rgba(255,255,255,.08)}figcaption{font:14px/40px ui-monospace,monospace;color:#adb0b9}</style>%s') % (fonts, BG, cols, tw_, pad, pad, th + 40, tiles)
    tmp = '/tmp/keel-charts-contact.html'; out = os.path.join(HERE, 'contact.png')
    # Box load rule: headless Chrome is the one heavy step here. At most one sheet per 15 minutes, only when a chart changed,
    # niced and pinned to 4 cores; --contact forces it, --no-contact skips it.
    if os.path.exists(out) and '--contact' not in sys.argv:
        age = time.time() - os.path.getmtime(out)
        changed = any(os.path.getmtime(os.path.join(HERE, f)) > os.path.getmtime(out) for f in files)
        if not changed: return 'unchanged since %s UTC' % utc(os.path.getmtime(out)).split(' ')[-1]
        if age < 15 * 60: return 'kept from %s UTC (a chart changed since; at most one sheet per 15 min, force with --contact)' % utc(os.path.getmtime(out)).split(' ')[-1]
    open(tmp, 'w').write(page)
    pin = (['nice', '-n', '15'] if shutil.which('nice') else []) + (['taskset', '-c', '0-3'] if shutil.which('taskset') else [])
    for b in ('/home/ubuntu/.local/bin/chromium', 'chromium', 'chromium-browser', 'google-chrome'):
        try:
            subprocess.run(pin + [b, '--headless=new', '--no-sandbox', '--disable-gpu', '--hide-scrollbars', '--allow-file-access-from-files', '--default-background-color=070709ff',
                            '--window-size=%d,%d' % (Wc, Hc), '--screenshot=' + out, 'file://' + tmp], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, timeout=90, check=True)
            return 'rebuilt'
        except Exception:
            continue
    return 'NOT rebuilt (no chromium ran)'

def main():
    built = load_claims()
    os.makedirs(HERE, exist_ok=True)
    for cid, fn in CHARTS: build(cid, fn)
    keep = set()
    for c in OUT:
        p = os.path.join(HERE, c['file']); keep.add(c['file'])
        old = open(p).read() if os.path.exists(p) else None
        if old != c['svg']: open(p, 'w').write(c['svg'])
    for f in os.listdir(HERE):   # a chart whose data went away is removed, not left stale
        if f.endswith('.svg') and f not in keep: os.remove(os.path.join(HERE, f))
    now = datetime.datetime.now(datetime.timezone.utc).strftime('%Y-%m-%dT%H:%MZ')
    man = [dict(id=c['id'], file='deck/charts/' + c['file'], hero=bool(c['on_chart']), on_chart=c['on_chart'], headline=c['headline'], source=c['source'], claim_ids=c['claim_ids'], repro=c['repro'], values=c['values']) for c in OUT]
    json.dump(man, open(os.path.join(HERE, 'manifest.json'), 'w'), indent=1, ensure_ascii=False)
    ok = contact([c['file'] for c in OUT]) if '--no-contact' not in sys.argv else None
    L = ['# charts (deck/charts/) : data graphs for the deck : built %s UTC by python3 deck/charts/build.py (claims built %s)' % (now[11:16], built),
         'HERO (main path, nearly wordless, no source line, text >= 28 px): scale.svg, then verify-loop.svg. Everything else = proof overlay (source line on the chart, >= 22 px).',
         'Inline the SVG (fonts Geist / Geist Mono come from the page; as <img> it falls back to system fonts). 1920x1080 viewBox, transparent over %s. Hide by id/class: #headline #note #source .sub .cost .seg.' % BG,
         'Colours: baseline bars %s, keel %s (deck/css/deck.css --k), red %s only where keel loses, text #fff / %s. manifest.json: id, file, hero, on_chart (the 6 words), headline (full sentence), source, claim_ids, repro, values. contact.png: %s.' % (GREY, KEEL, RED, DIM, ok or 'skipped (--no-contact)'),
         '## Built (%d)' % len(OUT)]
    ids = [c['id'] for c in OUT]
    for i in range(0, len(ids), 6): L.append('- ' + ', '.join(ids[i:i + 6]))
    L.append('## Waiting (%d)' % len(WAIT))
    for cid, why in WAIT[:8]: L.append('- %s: %s' % (cid, why[:170]))
    L += ['## Notes',
          '- scale: 10 agents = newest 10-session replay with table.md; 100 agents = the measured race.*final* claim (cold first) when claims.json has one, else race.n100_6large. agents-time-cost = all measured runs (proof).',
          '- verify-loop (+ verify-loop-proof, same data with its source line): live/demo/card.json when it exists, else workload/cold.md (default sandbox) vs the three claim medians; manifest source says which.',
          '- verify-loop-own-baselines: same keel medians against the cold run inside each claim (same machine as the keel number).',
          '- No number is typed in build.py; a pending claim or a missing result file means the chart is not built (and an old file is deleted).',
          '- The lead\'s 13:25-13:32 keeld probe has no result file with those numbers, so no chart uses it.']
    open(P('status/charts.md'), 'w').write('\n'.join(L[:25]) + '\n')
    print('built %d: %s' % (len(OUT), ' '.join(ids)))
    for cid, why in WAIT: print('WAIT %s: %s' % (cid, why))
    print('contact.png: %s' % ok)

if __name__ == '__main__':
    main()
