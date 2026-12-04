#!/usr/bin/env python3
"""One-off, 4.12.2026 (Touko 13:35 EET "yes sound good"): the shops mailed in the night with the tomorrowsstudio.com link (Google spam in
our tests) that never opened get the approved text once more with the working link, each in their own morning.
Reads RUNS/outreach/resend-link-pool.json (to, slug, reg), takes the mail they got from mailq's outbox, turns it into the approved text
(reachout-brief.md step 5; the film sentence is the one already sent, cut to one sentence by the model, nothing new), and writes
RUNS/outreach/resend-link.json for pipeline/night-sender.ts (sendResend). Finnish ones are left out (outreach/resend-link-fi.json).
Run: hsec exec --only CLAUDE_GATEWAY_KEY -- claude-gateway python3 pipeline/resend-link-build.py"""
import json, os, re, sqlite3, sys, urllib.request, concurrent.futures as cf
R = '/bulk3/runs/arctichack'; O = R + '/outreach'; LINK = 'https://tomorrowstudio.fly.dev/v/'
DB = os.path.expanduser('~/.local/share/mailq/mailq.db')
FIX1 = "It plays right here, no sign-up: "
FIX2 = "What do you think? If you'd change anything, reply and tell us what, and we'll fix it. If you want it, it's EUR 99 once and the video file is yours to use anywhere."
OPT = "If you'd rather not hear from us, just reply and say so."
ADDR = '3075 Clay St, San Francisco, CA 94115'
BAN = re.compile(r'greenlight|\bAI\b|\bagents?\b|automat|generated|pipeline|79[.,]20|48 hours|\{', re.I)
E, C, M, P = '2026-12-04T13:30:00Z', '2026-12-04T14:30:00Z', '2026-12-04T15:30:00Z', '2026-12-04T16:30:00Z'
TZ = {'new_york': E, 'detroit': E, 'toronto': E, 'montreal': E, 'indiana': E, 'kentucky': E, 'halifax': E, 'moncton': E, 'st_johns': E, 'eastern': E, 'chicago': C, 'winnipeg': C, 'menominee': C, 'north_dakota': C, 'regina': C, 'central': C,
      'denver': M, 'edmonton': M, 'boise': M, 'phoenix': M, 'mountain': M, 'los_angeles': P, 'vancouver': P, 'pacific': P, 'anchorage': '2026-12-04T17:30:00Z', 'honolulu': '2026-12-04T18:30:00Z'}
ST = {}
for z, names in ((E, 'ME NH VT MA RI CT NY NJ PA DE MD DC VA WV NC SC GA FL OH MI IN KY ON QC NB NS PE NL'), (C, 'IL WI MN IA MO AR LA MS AL TN OK KS NE SD ND TX MB SK'), (M, 'MT WY CO NM UT AZ ID AB'), (P, 'WA OR CA NV BC')):
    for a in names.split(): ST[a] = z
FULL = {'maine': 'ME', 'new hampshire': 'NH', 'vermont': 'VT', 'massachusetts': 'MA', 'rhode island': 'RI', 'connecticut': 'CT', 'new york': 'NY', 'new jersey': 'NJ', 'pennsylvania': 'PA', 'delaware': 'DE', 'maryland': 'MD', 'virginia': 'VA', 'west virginia': 'WV', 'north carolina': 'NC', 'south carolina': 'SC', 'georgia': 'GA', 'florida': 'FL', 'ohio': 'OH', 'michigan': 'MI', 'indiana': 'IN', 'kentucky': 'KY', 'ontario': 'ON', 'quebec': 'QC', 'new brunswick': 'NB', 'nova scotia': 'NS',
        'illinois': 'IL', 'wisconsin': 'WI', 'minnesota': 'MN', 'iowa': 'IA', 'missouri': 'MO', 'arkansas': 'AR', 'louisiana': 'LA', 'mississippi': 'MS', 'alabama': 'AL', 'tennessee': 'TN', 'oklahoma': 'OK', 'kansas': 'KS', 'nebraska': 'NE', 'south dakota': 'SD', 'north dakota': 'ND', 'texas': 'TX', 'manitoba': 'MB', 'saskatchewan': 'SK',
        'montana': 'MT', 'wyoming': 'WY', 'colorado': 'CO', 'new mexico': 'NM', 'utah': 'UT', 'arizona': 'AZ', 'idaho': 'ID', 'alberta': 'AB', 'washington': 'WA', 'oregon': 'OR', 'california': 'CA', 'nevada': 'NV', 'british columbia': 'BC'}
def find(o, keys, d=0, out=None):
    out = [] if out is None else out
    if d > 4: return out
    if isinstance(o, dict):
        for k, v in o.items():
            if k.lower() in keys and isinstance(v, str): out.append((k.lower(), v))
            find(v, keys, d + 1, out)
    elif isinstance(o, list):
        for v in o[:5]: find(v, keys, d + 1, out)
    return out
def when(slug, reg):
    if reg == 'UK/IE': return '2026-12-04T11:00:00Z'
    if reg == 'AU/NZ': return '2026-12-04T21:00:00Z'
    if reg not in ('US', 'CA'): return E
    try: d = json.load(open(f'{R}/biz/{slug}/dossier.json'))
    except Exception: d = {}
    fs = find(d, {'timezone', 'state', 'address'})
    for k, v in fs:
        if k == 'timezone':
            for key, z in TZ.items():
                if key in v.lower(): return z
    for k, v in fs:
        if k == 'state':
            a = v.strip().upper() if len(v.strip()) == 2 else FULL.get(v.strip().lower())
            if a in ST: return ST[a]
    for k, v in fs:
        if k == 'address':
            m = re.search(r',\s*([A-Z]{2})\b', v)
            if m and m.group(1) in ST: return ST[m.group(1)]
            for n, a in FULL.items():
                if re.search(r'\b' + n + r'\b', v.lower()): return ST[a]
    return '2026-12-04T15:00:00Z'
def llm(par):
    body = {'model': 'claude-opus-5-5', 'max_tokens': 400, 'messages': [{'role': 'user', 'content': 'Below is the second paragraph of an e-mail a video studio sent to a business. It has an opening sentence that says the studio made the business a video ad, and then one or more sentences that say what the video shows.\nReturn JSON only, no code fence: {"name": the business name exactly as written in the paragraph, "film": ONE sentence, at most 30 words, that says what the video shows}.\nRules for "film": use only the wording and facts of the sentences that describe the video; if that is already one sentence of at most 30 words, return it unchanged, character for character; if it is longer or several sentences, keep the most specific part and cut the rest; add nothing, no new facts, no praise; it must be a full sentence ending in a full stop (or a closing quote after the stop).\n\nParagraph:\n' + par}]}
    rq = urllib.request.Request(os.environ['ANTHROPIC_BASE_URL'] + '/v1/messages', data=json.dumps(body).encode(), headers={'content-type': 'application/json', 'x-api-key': os.environ['ANTHROPIC_API_KEY'], 'anthropic-version': '2023-06-01'})
    for i in range(3):
        try:
            j = json.load(urllib.request.urlopen(rq, timeout=120)); t = ''.join(b.get('text', '') for b in j.get('content', []))
            return json.loads(t[t.index('{'):t.rindex('}') + 1])
        except Exception as ex: err = repr(ex)[:200]
    return {'error': err}
def words(s): return set(re.findall(r"[a-z0-9']+", s.lower().replace('\u2019', "'")))
def build(p, row):
    subj, body = row; body = body.replace('\r', ''); paras = [x.strip() for x in body.split('\n\n') if x.strip()]
    paras = [x for x in paras if not x.startswith('Reply "unsubscribe"')]
    if len(paras) < 4: return None, 'short body'
    greet = paras[0]
    if not re.match(r'^Hi\b[^\n]{0,60},$', greet): return None, 'greeting: ' + greet[:40]
    if 'What do you think?' in body and not re.search(r'79[.,]20|48 hours', body):
        if FIX2 not in body or not paras[1].startswith("We're a small video studio in Helsinki and made "): return None, 'new text, not word for word'
        par2 = paras[1]; subject = subj
    else:
        if not paras[1].startswith("We're a small video studio"): return None, 'old text, other opening'
        j = llm(paras[1])
        if 'error' in j: return None, 'model: ' + j['error']
        name, film = str(j.get('name', '')).strip(), str(j.get('film', '')).strip()
        if not name or name not in paras[1]: return None, 'name not in the mail: ' + name[:40]
        if not film or '\n' in film or len(film.split()) > 34 or not re.search(r'[.!?]["\u201d\']?$', film): return None, 'film sentence form: ' + film[:60]
        new = [w for w in words(film) if len(w) > 3 and w not in words(paras[1])]
        if new: return None, 'film sentence has new words: ' + ' '.join(new)[:60]
        par2 = f"We're a small video studio in Helsinki and made {name} a short video ad, unasked. {film}"; subject = 'A short ad for ' + name
    text = '\n\n'.join([greet, par2, FIX1 + LINK + p['slug'], FIX2, OPT, '{NAME}, Tomorrows Studio']) + '\n' + (ADDR + '\n' if p['reg'] in ('US', 'CA') else '')
    if BAN.search(text.replace('{NAME}', 'X')) or BAN.search(subject): return None, 'banned word'
    return {'slug': p['slug'], 'to': p['to'], 'subject': subject, 'body': text, 'send_after': when(p['slug'], p['reg']), 'reg': p['reg'], 'first_from': p.get('from'), 'first_at': p.get('at')}, None
pool = [p for p in json.load(open(O + '/resend-link-pool.json')) if p.get('h') in ('google', 'other') and not re.match(r'(gmail|googlemail|yahoo|hotmail|outlook|icloud|live|aol|me|msn|proton|protonmail)\.', p['to'].split('@')[1].lower())]   # Microsoft-hosted recipients land in Junk from every box, consumer addresses have their own rule
db = sqlite3.connect('file:' + DB + '?mode=ro', uri=True)
fi = [p for p in pool if p['reg'] == 'FI']; json.dump(fi, open(O + '/resend-link-fi.json', 'w'), indent=1)
jobs = []
for p in pool:
    if p['reg'] == 'FI': continue
    row = db.execute("select subject, body_text from outbox where campaign='tomorrows-studio-night' and status='sent' and lower(to_addr)=? and body_text like ? order by sent_at desc limit 1", (p['to'].lower(), '%tomorrowsstudio.com/v/' + p['slug'] + '%')).fetchone()
    if row: jobs.append((p, row))
out, bad = [], []
with cf.ThreadPoolExecutor(12) as ex:
    for (p, row), (r, err) in zip(jobs, ex.map(lambda a: build(*a), jobs)):
        if r: out.append(r)
        else: bad.append(p['slug'] + ': ' + str(err))
seen = set(); out = [r for r in out if not (r['to'].lower() in seen or seen.add(r['to'].lower()))]
out.sort(key=lambda r: r['send_after'])
json.dump(out, open(O + '/resend-link.json.tmp', 'w'), indent=1); os.replace(O + '/resend-link.json.tmp', O + '/resend-link.json')
open(O + '/resend-link-left.txt', 'w').write('\n'.join(bad) + '\n')
by = {}
for r in out: by[r['reg'] + ' ' + r['send_after'][11:16]] = by.get(r['reg'] + ' ' + r['send_after'][11:16], 0) + 1
print(json.dumps({'pool': len(pool), 'fi_left_out': len(fi), 'found_in_outbox': len(jobs), 'built': len(out), 'left': len(bad), 'by': by}, indent=1)); print('\n'.join(bad[:40]))
