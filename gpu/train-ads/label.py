#!/usr/bin/env python
"""Decide performer / non-performer for every ad the reader found. The rule was written before any ad was looked at.

Signal (what it really is): how long the advertiser kept paying to show the ad, as published by Meta's Ad Library.
A small business stops an ad that does not pay back and leaves a working one on. It is the advertiser's own money
talking, not a sales figure, and it is the only performance evidence that exists for every ad of every brand.

  performer      shown for 30 days or more (still running, or stopped after 30+ days). Tier A: 60+ days, or the same
                 creative reused in 3 or more ads (collation_count >= 3).
  non_performer  stopped, and shown for 7 days or less.
  (none)         8 to 29 days, or started less than 30 days ago and still running: not used.

Not labelled non_performer: ads the caption step marks as dated on purpose (an event, a weekend offer); see caption.ts.
Pages with over 1,000,000 likes are dropped (not a small business).
A brand with both labels is a 'paired' brand: the contrast inside one brand, the cleanest evidence we have.

  python label.py --raw DIR [--raw DIR2 ...] --out ads.jsonl
"""
import argparse, glob, json, time, collections

ap = argparse.ArgumentParser(); ap.add_argument('--raw', action='append', required=True); ap.add_argument('--out', required=True)
a = ap.parse_args()
now = time.time(); ads = {}
for d in a.raw:
    for f in sorted(glob.glob(d + '/*.jsonl')):
        for l in open(f):
            if not l.strip(): continue
            r = json.loads(l)
            ex = ads.get(r['ad_id'])
            if ex:
                ex['found_by'].append({'term': r['term'], 'country': r['country'], 'status': r['status'], 'rank': r['rank']})
                if ex.get('segment') is None and r.get('segment'): ex['segment'] = r['segment']
                continue
            r['found_by'] = [{'term': r['term'], 'country': r['country'], 'status': r['status'], 'rank': r['rank']}]
            ads[r['ad_id']] = r
rows = []
for r in ads.values():
    s, e = r.get('start_date'), r.get('end_date')
    if not s: continue
    active = bool(r.get('is_active'))
    end = now if active or not e else e
    days = max(0.0, (end - s) / 86400.0)
    r['days_running'] = round(days, 1); r['still_running'] = active
    likes = r.get('page_like_count') or 0
    label, tier, why = None, None, None
    if likes > 1_000_000:
        why = f'dropped: page has {likes} likes, not a small business'
    elif days >= 30:
        label = 'performer'; cc = r.get('collation_count') or 1
        tier = 'A' if days >= 60 or cc >= 3 else 'B'
        why = f"shown {days:.0f} days" + (' and still running' if active else ', then stopped') + (f"; creative reused in {cc} ads" if cc >= 3 else '')
    elif not active and days <= 7:
        label = 'non_performer'; why = f"stopped after {days:.1f} days"
    else:
        why = f"not used: {days:.0f} days" + (' and still running (too early to tell)' if active else ' (in between)')
    r['label'], r['tier'], r['why'] = label, tier, why
    r['signal'] = {'kind': 'meta-ad-library-run-time', 'days_running': r['days_running'], 'still_running': active, 'collation_count': r.get('collation_count'), 'start': time.strftime('%Y-%m-%d', time.gmtime(s)), 'end': None if active or not e else time.strftime('%Y-%m-%d', time.gmtime(e))}
    rows.append(r)
by = collections.defaultdict(set)
for r in rows:
    if r['label']: by[r['page_id']].add(r['label'])
for r in rows: r['paired_brand'] = len(by.get(r['page_id'], ())) == 2
with open(a.out, 'w') as f:
    for r in rows: f.write(json.dumps(r) + '\n')
c = collections.Counter(r['label'] for r in rows)
print(json.dumps({'ads': len(rows), 'performer': c['performer'], 'non_performer': c['non_performer'], 'unused': c[None], 'brands': len({r['page_id'] for r in rows}), 'paired_brands': sum(1 for v in by.values() if len(v) == 2)}))
