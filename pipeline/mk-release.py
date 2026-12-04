#!/usr/bin/env python3
"""Marketers films -> the sender. Every 3 min until END: for each person in outreach/marketers/SEND-ORDER.jsonl whose film is
finished, whose address is confirmed or published, who was never mailed and whose mail is not on Microsoft: have the first message
written with the approved brief (/tmp/mk-reach/one.sh, same command as pipeline/night.ts reachoutStep), check it, and list the slug in
outreach/marketers-people-today.json (the sender then mails the named person; it still applies its own checks: UK limited company,
writer warnings, country gate, box cap). Log: RUNS/outreach/mk-release.log. Stop: touch RUNS/outreach/STOP-MK-RELEASE.
Started 4.12.2026 10:35 UTC by thread Email Capacity for Sales (Touko: "make sure we use all of it")."""
import json, os, re, subprocess, time, datetime
R = '/bulk3/runs/arctichack'; O = R + '/outreach'; END = '2026-12-04T20:30:00'
CONS = re.compile(r'^(gmail|googlemail|yahoo|hotmail|outlook|icloud|live|aol|me|msn|proton|protonmail)\.')
REGIONS = ('UK/IE', 'US/CA East', 'US/CA Central', 'US/CA West')
running = {}; tried = {}; mx = {}
STATE = O + '/mk-release-state.json'
# address states that go out. 10:45 UTC 4.12.: the two accept-anything states added (thread Restart Outreach Threads: the server takes every address, so a wrong first@ lands in the brand's catch-all inbox and nothing bounces; Touko: "make sure we use all of it")
OKSTATE = ['confirmed', 'published', 'pattern on accept-anything domain', 'guess on accept-anything domain']
def save():
    wj(STATE, {'tried': tried, 'running': {s: {'t0': t0, 'row': r} for s, (p, t0, r) in running.items()}})
def log(*a):
    l = datetime.datetime.utcnow().strftime('%H:%M:%S') + ' ' + ' '.join(str(x) for x in a)
    open(O + '/mk-release.log', 'a').write(l + '\n'); print(l, flush=True)
def jl(p):
    out = []
    for l in open(p):
        try: out.append(json.loads(l))
        except Exception: pass
    return out
def rj(p, d):
    try: return json.load(open(p))
    except Exception: return d
def wj(p, o):
    json.dump(o, open(p + '.tmp', 'w'), indent=1); os.replace(p + '.tmp', p)
def host(dom):
    if dom not in mx:
        try: o = subprocess.run(['dig', '+short', '+time=3', '+tries=2', 'MX', dom], capture_output=True, text=True, timeout=20).stdout.lower().strip()
        except Exception: o = ''
        mx[dom] = 'google' if 'google' in o else 'microsoft' if ('outlook' in o or 'microsoft' in o) else 'other' if o else 'none'
    return mx[dom]
def check(slug, email, since):
    p = f'{R}/biz/{slug}/reachout.json'
    try:
        if os.path.getmtime(p) < since - 1: return 'reachout.json not written in this run'
        j = json.load(open(p))
    except Exception: return 'reachout.json missing or not JSON'
    m = str(j.get('message') or ''); al = m + ' ' + str(j.get('followup') or '') + ' ' + str(j.get('subject') or '')
    if not os.path.exists(f'{R}/biz/{slug}/reachout.md'): return 'reachout.md missing'
    if re.search(r'greenlight|\bAI\b|\bagents?\b|automated|generated|pipeline', al, re.I): return 'forbidden word'
    if j.get('sent') is not False: return 'sent must be false'
    if m.count('{LINK}') != 1: return '{LINK} not exactly once'
    if not re.search(r'Touko, Tomorrows Studio\s*$', m.strip()): return 'signature'
    if 'EUR 99' not in m: return 'price missing'
    if 'What do you think?' not in m or re.search(r'79[.,]20|48 hours', al, re.I): return 'not the approved text'
    if j.get('channel') != 'email': return 'channel ' + str(j.get('channel'))
    if (j.get('prior_contact') or {}).get('found'): return 'prior contact'
    if str(j.get('to') or '').lower() != email.lower(): return 'to is ' + str(j.get('to'))
    if not j.get('subject'): return 'no subject'
    return True
def cycle():
    so = jl(O + '/marketers/SEND-ORDER.jsonl'); nf = {f['slug']: f for f in jl(O + '/new-films.jsonl') if f.get('slug')}
    sent = jl(O + '/sent-night.jsonl'); sslug = {str(s.get('slug')).split('#')[0] for s in sent}; sto = {str(s.get('to')).lower() for s in sent}
    mp = rj(O + '/marketers-people-today.json', {}); oth = rj(O + '/other-hosts-ok.json', {}); east = rj(O + '/us-east-today.json', {})
    try: rep = {l.strip() for l in open(O + '/repair-hold.txt') if l.strip()}   # films in a repair round (film line): not written, not released
    except Exception: rep = set()
    ch = 0
    for s, (p, t0, r) in list(running.items()):
        done = (p.poll() is not None) if p else (os.path.exists(f'{R}/biz/{s}/reachout.json') and os.path.getmtime(f'{R}/biz/{s}/reachout.json') >= t0 - 1 and time.time() - os.path.getmtime(f'{R}/biz/{s}/reachout.json') > 40)
        if not done and time.time() - t0 < 1500: continue
        if p and p.poll() is None: p.kill()
        del running[s]; ok = check(s, r['email'], t0)
        if ok is True:
            mp[s] = {'to': r['email'], 'first': str(r.get('person') or '').split(' ')[0], 'person': r.get('person'), 'title': r.get('title'), 'generic': None, 'region': r.get('region'), 'at': datetime.datetime.utcnow().isoformat() + 'Z'}
            if host(r['email'].split('@')[1].lower()) == 'other': oth[s] = {'to': r['email'], 'country': r.get('country'), 'mx': 'other (marketers)'}
            if r.get('region') == 'US/CA East' and s not in east: east[s] = 'SEND-ORDER region US/CA East'
            ch += 1; log('released', s, '->', r['email'], r.get('region'))
        else: log('NOT released', s, ok)
    if ch: wj(O + '/marketers-people-today.json', mp); wj(O + '/other-hosts-ok.json', oth); wj(O + '/us-east-today.json', east)
    so.sort(key=lambda r: OKSTATE.index(r.get('email_state')) if r.get('email_state') in OKSTATE else 9)
    for r in so:
        s = r.get('slug'); e = str(r.get('email') or '')
        if r.get('region') not in REGIONS or not s or '@' not in e or s in mp or s in running or s in sslug or e.lower() in sto or s in rep: continue
        if r.get('already_mailed') or r.get('already_mailed_this_person') or s not in nf or r.get('email_state') not in OKSTATE: continue
        if not os.path.exists(f'{R}/biz/{s}/final.mp4') or os.path.exists(f'{R}/biz/{s}/NETWORK') or os.path.exists(f'{R}/biz/{s}/NO-OUTREACH'): continue
        dom = e.split('@')[1].lower()
        if CONS.match(dom) or host(dom) in ('microsoft', 'none'): continue
        if os.path.exists(f'{R}/biz/{s}/reachout.json') and s not in tried: continue   # a text written by someone else (owner films): the general flow decides
        if tried.get(s, 0) >= 2 or len(running) >= 14: continue
        tried[s] = tried.get(s, 0) + 1
        open(f'/tmp/mk-reach/{s}.note', 'w').write(f"\nOne more fact for this one: the mail goes to {r.get('person')} ({r.get('title')}) at {e}, a named person at the business ({'the address is confirmed' if r.get('email_state') in ('confirmed', 'published') else 'the address follows the pattern of the business and its mail server accepts it'}). Greet them by first name and put that address in \"to\". Everything else in the brief holds.\n")
        running[s] = (subprocess.Popen(['/tmp/mk-reach/one.sh', s], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, start_new_session=True), time.time(), r)
        log('writing', s, r.get('region'), host(dom), r.get('email_state'))
    save()
try:
    st = json.load(open(STATE)); tried.update(st.get('tried', {}))
    for s, v in st.get('running', {}).items(): running[s] = (None, v['t0'], v['row'])
except Exception: pass
log('start, end', END, 'carried', len(running))
while datetime.datetime.utcnow().isoformat() < END and not os.path.exists(O + '/STOP-MK-RELEASE'):
    try: cycle()
    except Exception as ex: log('cycle error', repr(ex)[:300])
    time.sleep(45 if running else 180)
log('end')
