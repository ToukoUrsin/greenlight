#!/usr/bin/env python3
"""train-learning.py: what goes with an owner opening the page. Read-only on RUNS; writes demo/train-learning.md and
demo/train-charts/*.png. Run by "bun demo/numbers-train.ts" or alone: python3 demo/train-learning.py
Unit: one business whose first e-mail mailq really sent (outbox status "sent"), not a hand-off that was cancelled.
Outcome: its owner page was opened at least once (RUNS/outreach/opens.jsonl, link previews marked "auto" left out),
and not within MACHINE_MIN of the mail leaving (those are counted apart as machine opens).
The output holds counts only: no business name, slug or address."""
import json, os, re, subprocess, sys, math, collections, datetime as dt
from zoneinfo import ZoneInfo
RUNS = os.environ.get('GL_RUNS', '/bulk3/runs/arctichack')
HERE = os.path.dirname(os.path.abspath(__file__))
CAMPAIGN = 'tomorrows-studio-night'
NOW = dt.datetime.now(dt.timezone.utc)
MIN_N = 30          # a group smaller than this is reported, never concluded from
SETTLED_H = 3.0     # "settled" cohort: mails that have had at least this many hours to be opened
MACHINE_MIN = 1.0   # an open sooner than this after the mail left is counted as a machine (a mail scanner following the link), not an owner

def J(p, d=None):
    try: return json.load(open(p))
    except Exception: return d
def JL(p):
    out = []
    try:
        for l in open(p):
            try: out.append(json.loads(l))
            except Exception: pass
    except Exception: pass
    return out
def ts(s):
    try:
        t = dt.datetime.fromisoformat(str(s).replace('Z', '+00:00'))
        return t if t.tzinfo else t.replace(tzinfo=dt.timezone.utc)
    except Exception: return None
def base(slug): return re.sub(r'-net$', '', re.sub(r'#.*$', '', str(slug or '')))

# the same two rules pipeline/ph-sync.ts uses, so PostHog and this file agree
ROLE = re.compile(r'^(info|hello|hi|hey|contact|contactus|sales|support|admin|office|shop|store|orders?|enquir(y|ies)|inquir(y|ies)|team|help|cs|care|customer(service|care)?|service|mail|email|studio|general|press|marketing|wholesale|accounts?|billing|web|online|hola|bonjour|ask|connect|talk|reception|bookings?)[0-9._-]*$', re.I)
FREE = re.compile(r'@(gmail|googlemail|yahoo|hotmail|outlook|icloud|me|live|aol|proton|protonmail|msn|bigpond|btinternet|shaw|telus|rogers|xtra)\.', re.I)
TZ = {'US': 'America/New_York', 'CA': 'America/Toronto', 'GB': 'Europe/London', 'IE': 'Europe/Dublin', 'AU': 'Australia/Sydney', 'NZ': 'Pacific/Auckland', 'FI': 'Europe/Helsinki', 'SE': 'Europe/Stockholm', 'NO': 'Europe/Oslo'}
CN = {'finland': 'FI', 'suomi': 'FI', 'fi': 'FI', 'united kingdom': 'GB', 'uk': 'GB', 'sweden': 'SE', 'norway': 'NO', 'united states': 'US', 'usa': 'US', 'australia': 'AU', 'canada': 'CA', 'new zealand': 'NZ', 'ireland': 'IE'}
def country(c):
    c = str(c or '').strip()
    return CN.get(c.lower(), c.upper() if len(c) == 2 else (c or 'unknown'))

def wilson(k, n, z=1.96):
    if not n: return (0.0, 0.0)
    p = k / n; d = 1 + z * z / n; c = p + z * z / (2 * n); h = z * math.sqrt(p * (1 - p) / n + z * z / (4 * n * n))
    return (max(0, (c - h) / d), min(1, (c + h) / d))
def fisher(a, b, c, d):
    """two-sided Fisher exact p for [[a,b],[c,d]] (a,c = opened; b,d = not)"""
    n = a + b + c + d; r1 = a + b; c1 = a + c
    if not n or not c1 or c1 == n: return 1.0
    def lp(x): return math.lgamma(r1 + 1) - math.lgamma(x + 1) - math.lgamma(r1 - x + 1) + math.lgamma(n - r1 + 1) - math.lgamma(c1 - x + 1) - math.lgamma(n - r1 - c1 + x + 1) - (math.lgamma(n + 1) - math.lgamma(c1 + 1) - math.lgamma(n - c1 + 1))
    lo, hi = max(0, c1 - (n - r1)), min(r1, c1); p0 = lp(a)
    return min(1.0, sum(math.exp(lp(x)) for x in range(lo, hi + 1) if lp(x) <= p0 + 1e-9))
pct = lambda k, n: ('%.1f %%' % (100 * k / n)) if n else 'no data'

# ---------- read ----------
read_at = NOW.strftime('%Y-%m-%d %H:%M UTC')
try:
    ob = json.loads(subprocess.run(['mailq', 'outbox', '--campaign', CAMPAIGN, '--limit', '20000', '--json'], capture_output=True, text=True, timeout=180).stdout)
except Exception:
    ob = None
if not isinstance(ob, list): print('train-learning: mailq outbox could not be read; nothing written', file=sys.stderr); sys.exit(2)
try: replies = json.loads(subprocess.run(['mailq', 'replies', CAMPAIGN, '--all', '--json'], capture_output=True, text=True, timeout=180).stdout).get('replies', [])
except Exception: replies = None
films = (J(RUNS + '/pipeline/night/state.json', {}) or {}).get('films', {})
sendlist = J(RUNS + '/outreach/sendlist.json', []) or []
handoffs = JL(RUNS + '/outreach/sent-night.jsonl')
opens = JL(RUNS + '/outreach/opens.jsonl')

addr2slug = {}
for h in handoffs:
    to = str(h.get('to') or '').lower()
    if '@' in to and ':' not in to and h.get('ok') is not False: addr2slug.setdefault(to, base(h.get('slug')))
for r in sendlist:
    to = str(r.get('to') or '').lower()
    if '@' in to and ':' not in to and r.get('slug'): addr2slug.setdefault(to, base(r['slug']))
sl_by = {}
for r in sendlist:
    if r.get('slug'): sl_by.setdefault((base(r['slug']), str(r.get('to') or '').lower()), r); sl_by.setdefault((base(r['slug']), None), r)
open_at = {}
auto_opens = 0
for o in opens:
    if o.get('auto'): auto_opens += 1; continue
    t = ts(o.get('opened_at')); s = base(o.get('slug'))
    if t and (s not in open_at or t < open_at[s]): open_at[s] = t
bounced_addr = set()
if replies:
    for r in replies:
        if r.get('category') == 'bounce':
            text = ' '.join(str(r.get(k) or '') for k in ('body', 'snippet', 'subject')).lower()
            for v in re.findall(r'[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}', text): bounced_addr.add(v)

sent_rows = [r for r in ob if r.get('status') == 'sent' and r.get('sent_at')]
unmatched = 0
biz = {}   # slug -> first sent mail
for r in sorted(sent_rows, key=lambda r: r['sent_at']):
    to = str(r.get('to_addr') or '').lower(); slug = addr2slug.get(to)
    if not slug: unmatched += 1; continue
    if slug in biz: biz[slug]['mails'] += 1; biz[slug]['bounced'] |= to in bounced_addr; continue
    biz[slug] = {'slug': slug, 'to': to, 'from': str(r.get('from_addr') or '').lower(), 'sent_at': ts(r['sent_at']), 'mails': 1, 'bounced': to in bounced_addr}

def film_len(slug):
    sb = J(RUNS + '/biz/' + slug + '/storyboard.json')
    if isinstance(sb, dict) and isinstance(sb.get('duration_s'), (int, float)): return float(sb['duration_s'])
    return None
for slug, b in biz.items():
    f = films.get(slug, {}); d = J(RUNS + '/biz/' + slug + '/dossier.json', {}) or {}; c = d.get('contact') or {}
    r = sl_by.get((slug, b['to'])) or sl_by.get((slug, None)) or {}
    b['list'] = f.get('list') or 'not in the night run (Thursday film)'
    b['score'] = f.get('score') if isinstance(f.get('score'), (int, float)) else (r.get('score') if isinstance(r.get('score'), (int, float)) else None)
    b['segment'] = d.get('segment') or 'unknown'
    b['country'] = country(r.get('country') or c.get('country') or d.get('country'))
    tz = r.get('tz') or d.get('timezone') or c.get('timezone') or TZ.get(b['country'])
    b['tz_exact'] = bool(r.get('tz') or d.get('timezone') or c.get('timezone'))
    try: b['local_hour'] = b['sent_at'].astimezone(ZoneInfo(tz)).hour if tz else None
    except Exception: b['local_hour'] = None
    local = b['to'].split('@')[0]
    b['to_kind'] = 'role address (info@, hello@ ...)' if ROLE.match(local) else 'other local part (a name or a brand word)'
    b['webmail'] = 'free webmail (gmail, outlook ...)' if FREE.search(b['to']) else 'own domain'
    b['owner_named'] = 'owner name known in the dossier' if c.get('owner_name') else 'no owner name found'
    b['len_s'] = film_len(slug)
    b['language'] = r.get('language') or d.get('language') or 'unknown'
    dom = b['from'].split('@')[-1]
    stem = re.sub(r'(hq|app|s)$', '', re.sub(r'^(get|try|use|join|go|hey|with|meet|the)', '', dom.split('.')[0])) or 'unknown'
    b['from_family'] = stem + ' addresses'
    b['age_h'] = (NOW - b['sent_at']).total_seconds() / 3600
    oa = open_at.get(slug)
    b['any_open'] = bool(oa)
    b['min_to_open'] = (oa - b['sent_at']).total_seconds() / 60 if oa else None
    b['machine'] = bool(oa) and 0 <= b['min_to_open'] < MACHINE_MIN
    b['opened'] = bool(oa) and not b['machine']      # the outcome everywhere below: an open an owner could have made
    aa = d.get('ads_active') if isinstance(d.get('ads_active'), bool) else (d.get('ads') or {}).get('active')
    b['ads_active'] = 'runs Meta ads now' if aa is True else 'no active Meta ad' if aa is False else 'ad library not checked'
B = list(biz.values())
N = len(B); K = sum(b['opened'] for b in B); KM = sum(b['machine'] for b in B); KA = sum(b['any_open'] for b in B)
S = [b for b in B if b['age_h'] >= SETTLED_H]
opens_not_in_sent = len([s for s in open_at if s not in biz])

# ---------- tables ----------
def hour_band(h):
    if h is None: return 'unknown'
    return '06 to 11 (morning)' if 6 <= h < 12 else '12 to 17 (afternoon)' if 12 <= h < 18 else '18 to 22 (evening)' if 18 <= h < 23 else '23 to 05 (night)'
def score_band(s):
    if s is None: return 'unknown'
    return 'under 7.5' if s < 7.5 else '7.5 to 7.99' if s < 8 else '8.0 and over'
def len_band(x):
    if x is None: return 'unknown'
    return 'under 15 s' if x < 15 else '15 s' if x == 15 else '15 to 20 s' if x <= 20 else 'over 20 s'
def age_band(a): return 'under 1.5 h ago' if a < 1.5 else '1.5 to 3 h ago' if a < 3 else '3 to 6 h ago' if a < 6 else 'over 6 h ago'
FACTORS = [
    ('Hours since the mail was sent (how long the owner has had)', 'age', lambda b: age_band(b['age_h']), 'mailq outbox sent_at against the reading time'),
    ('Critic score of the film', 'score', lambda b: score_band(b['score']), 'RUNS/pipeline/night/state.json films[].score, else sendlist score'),
    ('List the business came from', 'list', lambda b: b['list'], 'state.json films[].list'),
    ('Segment (hunter)', 'segment', lambda b: b['segment'], 'RUNS/biz/SLUG/dossier.json segment'),
    ('Country', 'country', lambda b: b['country'], 'sendlist country, else dossier'),
    ("Owner's local hour when the mail left", 'hour', lambda b: hour_band(b['local_hour']), 'mailq sent_at in the time zone of the sendlist row or dossier, else one zone per country (US = New York, CA = Toronto, AU = Sydney)'),
    ('Address type: role or not', 'to_kind', lambda b: b['to_kind'], 'the ROLE rule of pipeline/ph-sync.ts on the local part'),
    ('Address type: own domain or free webmail', 'webmail', lambda b: b['webmail'], 'the FREE rule of pipeline/ph-sync.ts'),
    ('Owner name known', 'owner_named', lambda b: b['owner_named'], 'dossier contact.owner_name'),
    ('Film length (storyboard)', 'len', lambda b: len_band(b['len_s']), 'RUNS/biz/SLUG/storyboard.json duration_s (the planned length, not a probe of the file)'),
    ('Sender address family', 'from', lambda b: b['from_family'], 'mailq outbox from_addr: the domain name without get/try/use/join and hq'),
    ('Meta ads', 'ads', lambda b: b['ads_active'], 'dossier ads_active / ads.active'),
]
def table(rows, fn):
    g = collections.OrderedDict()
    for b in rows: g.setdefault(fn(b), []).append(b)
    out = []
    for k, xs in sorted(g.items(), key=lambda kv: -len(kv[1])):
        n = len(xs); k_ = sum(x['opened'] for x in xs); lo, hi = wilson(k_, n)
        out.append({'group': k, 'n': n, 'opened': k_, 'machine': sum(x['machine'] for x in xs), 'lo': lo, 'hi': hi})
    return out
def md_table(t, tS):
    sm = {r['group']: r for r in tS}
    L = ['| group | mailed | owner opens | rate | 95 % interval | machine opens (not counted) | settled: mailed | owner opens | rate | note |', '|---|---|---|---|---|---|---|---|---|---|']
    for r in t:
        s = sm.get(r['group'], {'n': 0, 'opened': 0})
        L.append('| %s | %d | %d | %s | %.1f to %.1f %% | %d | %d | %d | %s | %s |' % (r['group'], r['n'], r['opened'], pct(r['opened'], r['n']), 100 * r['lo'], 100 * r['hi'], r['machine'], s['n'], s['opened'], pct(s['opened'], s['n']), 'n too small to conclude' if r['n'] < MIN_N else ''))
    return L
def best_contrast(rows, fn):
    """the pair of groups, each n >= MIN_N, with the smallest Fisher p"""
    t = [r for r in table(rows, fn) if r['n'] >= MIN_N and r['group'] != 'unknown']
    best = None
    for i in range(len(t)):
        for j in range(i + 1, len(t)):
            a, b = t[i], t[j]; p = fisher(a['opened'], a['n'] - a['opened'], b['opened'], b['n'] - b['opened'])
            if best is None or p < best[0]: best = (p, a, b)
    return best

out = {'read_at': read_at, 'mails_sent': len(sent_rows), 'businesses': N, 'opened': K, 'factors': {}}
T = []   # the tables part
contrasts = {}
for name, key, fn, src in FACTORS:
    t, tS = table(B, fn), table(S, fn)
    T += ['### ' + name, '', 'Source: ' + src + '.', ''] + md_table(t, tS) + ['']
    bc = best_contrast(B, fn)
    out['factors'][key] = t
    if bc:
        p, a, b = bc
        sm = {r['group']: r for r in tS}; sa, sb = sm.get(a['group']), sm.get(b['group'])
        pS = fisher(sa['opened'], sa['n'] - sa['opened'], sb['opened'], sb['n'] - sb['opened']) if sa and sb and sa['n'] >= MIN_N and sb['n'] >= MIN_N else None
        hi, lo = (a, b) if a['opened'] / a['n'] >= b['opened'] / b['n'] else (b, a)
        same_dir = None
        if sa and sb and sa['n'] and sb['n']:
            shi, slo = sm[hi['group']], sm[lo['group']]; same_dir = shi['opened'] / shi['n'] > slo['opened'] / slo['n']
        verdict = 'holds at this reading' if p < 0.05 and pS is not None and pS < 0.05 and same_dir else 'same direction in the settled mails, not firm' if p < 0.05 and same_dir else 'no difference we can state'
        T += ['Strongest contrast between groups of %d or more: **%s** %d of %d (%s) against **%s** %d of %d (%s). Fisher exact p = %.3f on all mails%s. Verdict: %s.' % (MIN_N, hi['group'], hi['opened'], hi['n'], pct(hi['opened'], hi['n']), lo['group'], lo['opened'], lo['n'], pct(lo['opened'], lo['n']), p, (', p = %.3f on the settled mails' % pS) if pS is not None else ', the settled groups are under %d so no second test' % MIN_N, verdict), '']
        contrasts[key] = {'factor': name, 'hi': hi, 'lo': lo, 'p': p, 'p_settled': pS, 'verdict': verdict}
    else:
        T += ['Fewer than two groups reach %d mailed businesses: nothing to compare.' % MIN_N, '']
out['contrasts'] = contrasts

# minutes from send to open
mins = sorted(b['min_to_open'] for b in B if b['opened'] and b['min_to_open'] >= 0)
allmins = sorted(b['min_to_open'] for b in B if b['any_open'] and b['min_to_open'] >= 0)
fast = [x for x in allmins if x < MACHINE_MIN]; gap_next = min([x for x in allmins if x >= MACHINE_MIN], default=None)
neg = sum(1 for b in B if b['any_open'] and b['min_to_open'] < 0)
def q(xs, f): return xs[min(len(xs) - 1, int(f * len(xs)))] if xs else None
w = lambda m: sum(1 for x in mins if x <= m)
T += ['### Minutes from the mail to the first open', '']
if mins:
    T += ['%d of the %d first opens came %.1f to %.1f min after the mail left; the next fastest took %s min. Nobody reads a mail and clicks in under a minute %d times, so these are counted as machines (mail scanners that follow links) and kept out of every rate here. Which scanner: not checked (the open log has no user agent).' % (len(fast), len(allmins), fast[0] if fast else 0, fast[-1] if fast else 0, ('%.1f' % gap_next) if gap_next is not None else 'no', len(fast)), '',
          'Over the %d owner opens: median %.0f min, a quarter within %.0f min, three quarters within %.0f min, slowest %.0f min. Within 10 min: %d. Within 60 min: %d. Within 180 min: %d.%s' % (len(mins), q(mins, .5), q(mins, .25), q(mins, .75), mins[-1], w(10), w(60), w(180), (' %d opens are timed before the mailq send time (an earlier touch on another channel, or a retry) and are left out.' % neg) if neg else ''),
          'The slow tail is cut off by the reading time: the oldest mail is %.1f hours old and half of them are under %.1f hours old, so the true median is longer than this.' % (max(b['age_h'] for b in B), sorted(b['age_h'] for b in B)[N // 2]), '']
    out['min_to_open'] = {'n': len(mins), 'median': q(mins, .5), 'p25': q(mins, .25), 'p75': q(mins, .75), 'within_60': w(60), 'within_180': w(180)}
# other channels (hand-offs marked ok in sent-night.jsonl)
ch = collections.defaultdict(set)
for h in handoffs:
    m = re.match(r'^(instagram|x|linkedin_connect|linkedin_message|linkedin|whatsapp):', str(h.get('to') or ''))
    if m and h.get('ok') is not False: ch[m.group(1)].add(base(h.get('slug')))
T += ['### Channel', '', 'E-mail is the only channel with enough sends to read. The others, from `sent-night.jsonl` rows not marked failed (a business can be in several rows, and LinkedIn connects went mostly to owners who had already opened, so there the open came first):', '', '| channel | businesses | of them with an opened page | note |', '|---|---|---|---|', '| e-mail | %d | %d | the tables above |' % (N, K)]
T[-1] = '| e-mail | %d | %d | the tables above; %d more were machine opens |' % (N, K, KM)
for c, ss in sorted(ch.items(), key=lambda kv: -len(kv[1])): T.append('| %s | %d | %d | n too small to conclude |' % (c, len(ss), sum(1 for s in ss if s in open_at)))
T += ['']
bn = sum(1 for b in B if b['bounced'])
T += ['### Bounces', '', ('%d of the %d mailed businesses have a bounce in mailq that names their address (%s); %d of those have an owner open, %d a machine open.' % (bn, N, pct(bn, N), sum(1 for b in B if b['bounced'] and b['opened']), sum(1 for b in B if b['bounced'] and b['machine']))) if replies is not None else 'mailq replies could not be read: not measured.', '']

# ---------- charts ----------
charts = []
try:
    import matplotlib; matplotlib.use('Agg'); import matplotlib.pyplot as plt
    os.makedirs(HERE + '/train-charts', exist_ok=True)
    INK, MUTED, BLUE, GRID = '#1f2933', '#6b7780', '#2f6fb0', '#e3e7ea'
    def bars(t, title, xlabel, path, order=None):
        t = [r for r in t if r['group'] != 'unknown']
        if order: t = sorted(t, key=lambda r: order.index(r['group']) if r['group'] in order else 99)
        fig, ax = plt.subplots(figsize=(9.6, 0.62 * len(t) + 1.9), dpi=160); fig.patch.set_facecolor('white'); ax.set_facecolor('white')
        ys = list(range(len(t)))[::-1]
        for y, r in zip(ys, t):
            p = 100 * r['opened'] / r['n']; small = r['n'] < MIN_N
            ax.barh(y, p, height=0.56, color=BLUE, alpha=0.35 if small else 1.0, zorder=2)
            ax.plot([100 * r['lo'], 100 * r['hi']], [y, y], color=INK, lw=1.2, zorder=3)
            ax.text(100 * r['hi'] + 0.6, y, '%d of %d (%s)%s' % (r['opened'], r['n'], pct(r['opened'], r['n']), '  n too small' if small else ''), va='center', ha='left', fontsize=9, color=INK)
        ax.set_yticks(ys); ax.set_yticklabels([r['group'] for r in t], fontsize=9.5, color=INK)
        ax.set_xlabel(xlabel, fontsize=9.5, color=MUTED); ax.set_xlim(0, min(100, max(12, max(100 * r['hi'] for r in t) * 1.75)))
        ax.xaxis.grid(True, color=GRID, zorder=0); ax.set_axisbelow(True)
        for s in ('top', 'right', 'left'): ax.spines[s].set_visible(False)
        ax.spines['bottom'].set_color(GRID); ax.tick_params(axis='both', length=0, labelcolor=MUTED); ax.tick_params(axis='y', labelcolor=INK)
        ax.set_title(title, fontsize=10, color=INK, loc='left', pad=12, x=-0.16 if len(title) > 95 else 0)
        fig.text(0.01, 0.012, 'Line = 95 % interval (Wilson). Pale bar = under ' + str(MIN_N) + ' businesses. Read ' + read_at + '. Not an experiment: groups were not assigned at random.', fontsize=7.5, color=MUTED)
        fig.tight_layout(rect=(0, 0.05, 1, 1)); fig.savefig(path, facecolor='white'); plt.close(fig)
    for old in os.listdir(HERE + '/train-charts'):
        if old.endswith('.png'): os.remove(HERE + '/train-charts/' + old)
    bars(table(B, lambda b: age_band(b['age_h'])), 'Owners who opened their page, by hours since the mail was sent (n = %d mailed, %d owner opens)' % (N, K), 'businesses that opened their page, % of those mailed', HERE + '/train-charts/open-rate-by-hours-since-send.png', ['under 1.5 h ago', '1.5 to 3 h ago', '3 to 6 h ago', 'over 6 h ago'])
    charts.append(('train-charts/open-rate-by-hours-since-send.png', 'Open rate by how long ago the mail was sent'))
    def ch_group(b): return b['country'] + ', their ' + (hour_band(b['local_hour']).split(' (')[1].rstrip(')') if b['local_hour'] is not None else 'hour unknown')
    tcg = table(B, ch_group); small_n = sum(r['n'] for r in tcg if r['n'] < 10)
    bars([r for r in tcg if r['n'] >= 10], 'Owner opens by country and their local time when the mail left (n = %d of %d mailed, %d owner opens)' % (N - small_n, N, K), 'businesses that opened their page, % of those mailed', HERE + '/train-charts/open-rate-by-country-and-local-time.png')
    charts.append(('train-charts/open-rate-by-country-and-local-time.png', 'Open rate by country and local time of sending'))
    tff = [r for r in table(B, lambda b: b['from_family']) if r['n'] >= 10]
    bars(tff, 'Owner opens by the family of the sending address (n = %d of %d mailed, %d owner opens)' % (sum(r['n'] for r in tff), N, K), 'businesses that opened their page, % of those mailed', HERE + '/train-charts/open-rate-by-sender-alias.png')
    charts.append(('train-charts/open-rate-by-sender-alias.png', 'Open rate by sender alias family'))
    if mins:
        fig, ax = plt.subplots(figsize=(9.6, 3.8), dpi=160); fig.patch.set_facecolor('white')
        ax.step([0] + allmins, [0] + [100 * (i + 1) / len(allmins) for i in range(len(allmins))], where='post', color=BLUE, lw=2)
        if fast:
            ax.axvspan(0, MACHINE_MIN, color='#c2410c', alpha=0.25, lw=0)
            ax.annotate('%d of %d first opens came in the first minute:\nmachines, not owners' % (len(fast), len(allmins)), xy=(MACHINE_MIN, 100 * len(fast) / len(allmins)), xytext=(max(allmins) * 0.14, max(4, 100 * len(fast) / len(allmins) - 24)), fontsize=9, color=INK, arrowprops=dict(arrowstyle='-', color=MUTED, lw=0.8))
        ax.set_xlabel('minutes from the mail leaving to the first open of the page', fontsize=9.5, color=MUTED); ax.set_ylabel('share of all first opens so far, %', fontsize=9.5, color=MUTED)
        ax.set_title('Minutes from the mail to the first open of the page (n = %d first opens; %d owner opens, median %.0f min)' % (len(allmins), len(mins), q(mins, .5)), fontsize=10.5, color=INK, loc='left', pad=12)
        ax.yaxis.grid(True, color=GRID); ax.set_axisbelow(True); ax.set_ylim(0, 102); ax.set_xlim(0, max(allmins) * 1.03)
        for s in ('top', 'right'): ax.spines[s].set_visible(False)
        for s in ('left', 'bottom'): ax.spines[s].set_color(GRID)
        ax.tick_params(length=0, labelcolor=MUTED)
        fig.text(0.01, 0.012, 'Source: RUNS/outreach/opens.jsonl and mailq outbox sent_at. Read ' + read_at + '.', fontsize=7.5, color=MUTED)
        fig.tight_layout(rect=(0, 0.05, 1, 1)); fig.savefig(HERE + '/train-charts/minutes-to-first-open.png', facecolor='white'); plt.close(fig)
        charts.append(('train-charts/minutes-to-first-open.png', 'Minutes from the mail to the first open'))
except Exception as e:
    T += ['Charts were not drawn: ' + str(e)[:200], '']
out['charts'] = [c[0] for c in charts]

# ---------- findings: written by rule from the numbers above, so a later run cannot keep a sentence the data stopped backing ----------
def two(fn, a, b, rows=None):
    """groups a and b of a factor: (ka, na, kb, nb, p) on the given rows"""
    t = {r['group']: r for r in table(B if rows is None else rows, fn)}
    ra, rb = t.get(a, {'n': 0, 'opened': 0}), t.get(b, {'n': 0, 'opened': 0})
    return ra['opened'], ra['n'], rb['opened'], rb['n'], fisher(ra['opened'], ra['n'] - ra['opened'], rb['opened'], rb['n'] - rb['opened'])
F, STAGE, NOTF = [], [], []
# 1 machine opens
if KM >= 5:
    F.append('**%d of the %d recorded first opens came within a minute of the mail leaving, and we count them as machines, not owners.** They came %.1f to %.1f min after the mail left; the next fastest open took %s min. That gap is what a mail scanner following the link looks like; the open log has no user agent, so which scanner was not checked. The honest count of owners who opened is at most %d of %d mailed (%s, 95 %% interval %.1f to %.1f %%). Each machine open also got a 48-hour `expires_at` in opens.jsonl (the launch-price window), so %d windows were opened by no owner; whether the page still uses that window was not checked.' % (KM, KA, fast[0], fast[-1], ('%.1f' % gap_next) if gap_next is not None else 'no', K, N, pct(K, N), 100 * wilson(K, N)[0], 100 * wilson(K, N)[1], KM))
    STAGE.append('"%d owners opened their page out of %d we mailed; our log said %d, and we threw out the %d that arrived within a minute of sending because those were mail scanners, not people."' % (K, N, KA, KM))
# 2 local time / country
fn_cb = lambda b: b['country'] + ' ' + hour_band(b['local_hour'])
tt = [r for r in table(B, fn_cb) if r['n'] >= MIN_N]
day = [b for b in B if b['local_hour'] is not None and 9 <= b['local_hour'] < 18]; off = [b for b in B if b['local_hour'] is not None and not 9 <= b['local_hour'] < 18]
kd, nd, ko, no = sum(b['opened'] for b in day), len(day), sum(b['opened'] for b in off), len(off); pd = fisher(kd, nd - kd, ko, no - ko)
dS = [b for b in day if b['age_h'] >= SETTLED_H]; oS = [b for b in off if b['age_h'] >= SETTLED_H]
kdS, ndS, koS, noS = sum(b['opened'] for b in dS), len(dS), sum(b['opened'] for b in oS), len(oS); pdS = fisher(kdS, ndS - kdS, koS, noS - koS)
if nd >= MIN_N and no >= MIN_N and pd < 0.05 and pdS < 0.05 and ko and kd / nd > ko / no and len(tt) >= 2:
    top = max(tt, key=lambda r: r['opened'] / r['n']); bot = min(tt, key=lambda r: r['opened'] / r['n'])
    ka, na, kb, nb, p = two(fn_cb, top['group'], bot['group'])
    cd = collections.Counter(b['country'] for b in day).most_common(1)[0]
    F.append('**Mails that landed in the owner\'s working day were opened about %.1f times as often as mails that landed in their evening or night.** Between 09 and 18 local time: %d of %d (%s). Outside it: %d of %d (%s). Fisher exact p = %.3f; on the settled mails %d of %d against %d of %d, p = %.3f. The far ends: %s %d of %d (%s) against %s %d of %d (%s). What this cannot say: %d of the %d daytime mails went to %s, so the hour and the country are one and the same difference in this data. It may be the time of day, or it may be that market.' % ((kd / nd) / (ko / no), kd, nd, pct(kd, nd), ko, no, pct(ko, no), pd, kdS, ndS, koS, noS, pdS, top['group'], ka, na, pct(ka, na), bot['group'], kb, nb, pct(kb, nb), cd[1], nd, cd[0]))
    STAGE.append('"Mails that reached an owner during their working day were opened %d of %d times, against %d of %d in the evening and night; nearly all our daytime mails went to %s, so we do not yet know if it is the hour or the country."' % (kd, nd, ko, no, {'AU': 'Australia', 'US': 'the US', 'CA': 'Canada', 'FI': 'Finland'}.get(cd[0], cd[0])))
else:
    NOTF.append('Local hour and country: working day (09 to 18 there) %d of %d (%s) against evening and night %d of %d (%s), p = %.3f; settled mails p = %.3f. Not a difference we can state at this reading.' % (kd, nd, pct(kd, nd), ko, no, pct(ko, no), pd, pdS))
# 3 sender alias family
fn_f = lambda b: b['from_family']
tf = [r for r in table(B, fn_f) if r['n'] >= MIN_N]
if len(tf) >= 2:
    top = max(tf, key=lambda r: r['opened'] / r['n']); bot = max([r for r in tf if r is not top], key=lambda r: r['n'])   # the best family against the largest other one
    ka, na, kb, nb, p = two(fn_f, top['group'], bot['group']); kaS, naS, kbS, nbS, pS = two(fn_f, top['group'], bot['group'], S)
    within = []
    for c, _ in collections.Counter(b['country'] for b in B).most_common(4):
        a = [b for b in B if b['country'] == c and b['from_family'] == top['group']]; z = [b for b in B if b['country'] == c and b['from_family'] == bot['group']]
        if len(a) >= 10 and len(z) >= 10: within.append((c, sum(b['opened'] for b in a), len(a), sum(b['opened'] for b in z), len(z)))
    agree = sum(1 for w_ in within if w_[1] / w_[2] > w_[3] / w_[4])
    if p < 0.05 and naS >= MIN_N and nbS >= MIN_N and pS < 0.05 and ka / na > kb / nb:
        F.append('**The sending address goes with the open rate: %s %d of %d (%s) against %s %d of %d (%s), Fisher exact p = %.3f; on the settled mails %d of %d against %d of %d, p = %.3f.** Inside each country with 10 or more mails from both, the direction is the same in %d of %d: %s. Those cells are small and none is a result alone. How the sender picks an alias for a mail was not checked; if it rotates them blindly this is close to a fair comparison, and the likely reading is that mail from the lower family lands in spam or promotions more often. Inbox placement itself: not measured.' % (top['group'], ka, na, pct(ka, na), bot['group'], kb, nb, pct(kb, nb), p, kaS, naS, kbS, nbS, pS, agree, len(within), '; '.join('%s %d of %d against %d of %d' % w_ for w_ in within) or 'no country has enough of both'))
        STAGE.append('"The same mail sent from our %s addresses was opened %d of %d times, and from our %s addresses %d of %d, so part of what looks like owners not caring may be our own sending domains."' % (top['group'].split(' ')[0], ka, na, bot['group'].split(' ')[0], kb, nb))
    else:
        NOTF.append('Sender alias family: %s %d of %d (%s) against %s %d of %d (%s), p = %.3f. Not a difference we can state at this reading.' % (top['group'], ka, na, pct(ka, na), bot['group'], kb, nb, pct(kb, nb), p))
# what shows nothing
for key in ('score', 'to_kind', 'owner_named', 'segment', 'age'):
    c = contrasts.get(key)
    if not c: continue
    line = '%s: %s %d of %d (%s) against %s %d of %d (%s), p = %.3f.' % (c['factor'], c['hi']['group'], c['hi']['opened'], c['hi']['n'], pct(c['hi']['opened'], c['hi']['n']), c['lo']['group'], c['lo']['opened'], c['lo']['n'], pct(c['lo']['opened'], c['lo']['n']), c['p'])
    NOTF.append(line + (' No difference we can state.' if c['verdict'] != 'holds at this reading' else ' It passes the rule at this reading. It was not a finding when this script was written (4.12. 08:00 UTC), so read its table before saying it.'))
sc = contrasts.get('score')
if sc and sc['verdict'] != 'holds at this reading':
    STAGE.append('"The critic\'s score does not predict who opens, and it should not: the owner has not seen the film before the click, so opens grade our mail, and only plays and payments will grade the film."')

L = ['# What goes with an owner opening the page', '',
     'Written by `python3 demo/train-learning.py` (also run by `bun demo/numbers-train.ts`). Read ' + read_at + '. Counts only: no business, slug or address is in this file. The findings are written by rule from the tables, so a later run drops a sentence the data stopped backing.', '',
     '## In short', '',
     '- %d businesses were really mailed (%d mails sent by mailq; %d more hand-offs of the same campaign were cancelled before sending and reached nobody).' % (N, len(sent_rows), sum(1 for r in ob if r.get('status') == 'cancelled')),
     '- %d first opens are on record. %d of them are machines. **%d owners opened: %s of those mailed** (95 %% interval %.1f to %.1f %%).' % (KA, KM, K, pct(K, N), 100 * wilson(K, N)[0], 100 * wilson(K, N)[1]),
     '- Payments: none, so nothing here is about what makes an owner buy. An open is a page load, not a play and not a click on Buy.', '',
     '## The findings that hold', '']
L += [('%d. ' % (i + 1)) + f for i, f in enumerate(F)] or ['None at this reading.']
L += ['', '## One sentence each for the stage', ''] + ['- ' + s for s in STAGE]
L += ['', '## Looked at, and no difference we can state', '',
      'With %d owner opens in total, a difference between two groups has to be large to show. "No difference we can state" means the data cannot tell, not that there is none.' % K, ''] + ['- ' + s for s in NOTF]
L += ['- Channel: only e-mail has enough sends. Instagram, LinkedIn and X are under %d each (table below).' % MIN_N,
      '- Meta ads running or not: the ad library was not checked for these shops, so not measured.',
      '- Film length (storyboard): %s. Too little spread to read, and an owner cannot know the length before opening.' % ', '.join('%s %d of %d' % (r['group'], r['opened'], r['n']) for r in out['factors']['len']), '',
      '## What was counted', '',
      '- Unit: a business whose first e-mail mailq really sent. Source: `mailq outbox --campaign ' + CAMPAIGN + ' --json`, status `sent`, joined to its slug through `RUNS/outreach/sent-night.jsonl` and `sendlist.json`. %d sent mails could not be joined to a slug and are left out.' % unmatched,
      '- Outcome ("owner open"): the first open of the owner page in `RUNS/outreach/opens.jsonl`, at least %.0f min after the mail left. %d rows marked `auto` (link previews) are left out. %d opened pages belong to businesses outside this mail set.' % (MACHINE_MIN, auto_opens, opens_not_in_sent),
      '- Not an experiment. Lists, countries and hours were not assigned at random; they moved together through the night.',
      '- "Settled" columns: only mails sent at least %.0f hours before this reading (%d businesses, %d owner opens), because a mail sent minutes ago has had no chance yet.' % (SETTLED_H, len(S), sum(b['opened'] for b in S)),
      '- A group under %d mailed businesses is shown and never concluded from. Tests are Fisher exact, two-sided. "Holds" needs p under 0.05 on all mails and on the settled mails, in the same direction. A dozen factors were looked at, so one p near 0.05 can be chance.' % MIN_N,
      '- Not checked: user agents of the opens, inbox or spam placement, how the sender assigns an alias to a mail.', '',
      '## Charts', ''] + ['![%s](%s)' % (c[1], c[0]) for c in charts] + ['', '## Tables', ''] + T
open(HERE + '/train-learning.md', 'w').write('\n'.join(L) + '\n')


if os.environ.get('TRAIN_LEARNING_SLUGS'):   # for the people who call owners: which "opens" not to count. To the terminal only, never to a file.
    for b in sorted(B, key=lambda b: b['min_to_open'] or 0):
        if b['machine']: print('machine open: %s (%.1f min after the mail left)' % (b['slug'], b['min_to_open']), file=sys.stderr)
if os.environ.get('TRAIN_LEARNING_DUMP'):   # for looking at the rows by hand; never holds a slug or an address
    json.dump([{k: (v.isoformat() if isinstance(v, dt.datetime) else v) for k, v in b.items() if k not in ('slug', 'to', 'from')} for b in B], open(os.environ['TRAIN_LEARNING_DUMP'], 'w'))
print(json.dumps({'read_at': read_at, 'mails_sent': len(sent_rows), 'cancelled': sum(1 for r in ob if r.get('status') == 'cancelled'), 'businesses': N, 'owner_opens': K, 'machine_opens': KM, 'all_first_opens': KA, 'bounced_businesses': bn if replies is not None else None, 'findings': F, 'stage': STAGE, 'no_difference': NOTF, 'min_to_open': out.get('min_to_open'), 'settled': len(S), 'unmatched': unmatched, 'opens_outside': opens_not_in_sent, 'charts': out['charts'], 'contrasts': [(k, c['hi']['group'], c['hi']['opened'], c['hi']['n'], c['lo']['group'], c['lo']['opened'], c['lo']['n'], round(c['p'], 4), c['p_settled'] and round(c['p_settled'], 4), c['verdict']) for k, c in contrasts.items()]}, indent=1))
