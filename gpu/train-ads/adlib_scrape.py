#!/usr/bin/env python
"""Read video ads and what Meta publishes about them from the public Ad Library (no login, no API key).

One query = one (search term, country, status) page, sorted by Meta's own default order (total impressions, highest first).
Every ad on the page comes with: when it started, when it stopped (EU countries keep stopped ads for a year), whether it is
still running, how many ads reuse the same creative (collation_count), the advertiser page, its like count and the video file.
Those fields are the performance signal of round 1 (see label.py). Nothing here is guessed: each row keeps the search URL.

  python adlib_scrape.py --queries queries.jsonl --out /workspace/data/adlib/raw --workers 8 --scrolls 10
queries.jsonl: {"term": "kahvila", "country": "FI", "status": "all"|"active"|"inactive", "segment": "cafe"}
"""
import argparse, asyncio, json, os, re, time, urllib.parse
from pathlib import Path
from playwright.async_api import async_playwright

UA = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36'

def url_for(q):
    if q.get('page_id'):   # every video ad of one brand page, running and stopped: the contrast inside one brand
        p = dict(active_status=q.get('status', 'all'), ad_type='all', country=q.get('country', 'ALL'), view_all_page_id=q['page_id'], search_type='page', media_type='video')
    else:
        p = dict(active_status=q.get('status', 'all'), ad_type='all', country=q['country'], q=q['term'], search_type='keyword_unordered', media_type='video')
    return 'https://www.facebook.com/ads/library/?' + urllib.parse.urlencode(p)

def walk(o, out):
    if isinstance(o, dict):
        if 'ad_archive_id' in o and isinstance(o.get('snapshot'), dict):
            out.append(o)
        for v in o.values():
            walk(v, out)
    elif isinstance(o, list):
        for v in o:
            walk(v, out)

def rows_from_text(text):
    found = []
    # html: <script type="application/json">...</script>; graphql: one or more JSON documents
    blobs = re.findall(r'<script type="application/json"[^>]*>(.*?)</script>', text, flags=re.S) if '<script' in text else text.split('\n')
    for b in blobs:
        if 'ad_archive_id' not in b:
            continue
        try:
            walk(json.loads(b), found)
        except Exception:
            pass
    return found

def flat(n, q, rank, search_url):
    s = n.get('snapshot') or {}
    vids = list(s.get('videos') or [])
    for c in s.get('cards') or []:
        if c.get('video_hd_url') or c.get('video_sd_url'):
            vids.append(c)
    v = vids[0] if vids else {}
    body = (s.get('body') or {}).get('text') if isinstance(s.get('body'), dict) else s.get('body')
    if (not body or '{{' in str(body)) and s.get('cards'):
        body = s['cards'][0].get('body')
    return dict(
        ad_id=str(n['ad_archive_id']), collation_id=n.get('collation_id'), collation_count=n.get('collation_count'), is_active=n.get('is_active'),
        start_date=n.get('start_date'), end_date=n.get('end_date'), total_active_time=n.get('total_active_time'),
        publisher_platform=n.get('publisher_platform'), page_id=str(n.get('page_id') or s.get('page_id') or ''), page_name=n.get('page_name') or s.get('page_name'),
        page_like_count=s.get('page_like_count'), page_categories=s.get('page_categories'), display_format=s.get('display_format'),
        body=(body or '')[:600], title=s.get('title') or ((s.get('cards') or [{}])[0].get('title')), cta=s.get('cta_text'), link_url=s.get('link_url') or ((s.get('cards') or [{}])[0].get('link_url')),
        caption=s.get('caption'), n_videos=len(vids), video_hd_url=v.get('video_hd_url'), video_sd_url=v.get('video_sd_url'), video_preview=v.get('video_preview_image_url'),
        impressions_text=(n.get('impressions_with_index') or {}).get('impressions_text'), reach_estimate=n.get('reach_estimate'), spend=n.get('spend'),
        term=q['term'], country=q['country'], status=q.get('status', 'all'), segment=q.get('segment'), rank=rank, search_url=search_url,
        source_url='https://www.facebook.com/ads/library/?id=' + str(n['ad_archive_id']), fetched_at=time.strftime('%Y-%m-%dT%H:%M:%SZ', time.gmtime()),
    )

async def one(browser, q, out, scrolls, sem):
    q.setdefault('term', 'page:' + str(q.get('page_id', ''))); q.setdefault('country', 'ALL')
    name = re.sub(r'[^a-z0-9]+', '-', (q['term'] + '-' + q['country'] + '-' + q.get('status', 'all')).lower())
    f = out / (name + '.jsonl')
    if f.exists():
        return name, -1
    async with sem:
        ctx = await browser.new_context(user_agent=UA, locale='en-US', viewport={'width': 1400, 'height': 2200})
        page = await ctx.new_page()
        await page.route(re.compile(r'\.(mp4|jpg|jpeg|png|webp|woff2?)(\?|$)'), lambda r: r.abort())
        texts, tasks = [], []
        async def grab(r):
            try:
                texts.append(await r.text())
            except Exception:
                pass
        page.on('response', lambda r: tasks.append(asyncio.create_task(grab(r))) if 'graphql' in r.url else None)
        u = url_for(q)
        rows, seen = [], set()
        try:
            await page.goto(u, wait_until='domcontentloaded', timeout=60000)
            await page.wait_for_timeout(4000)
            texts.insert(0, await page.content())
            last = 0
            for i in range(scrolls):
                await page.mouse.move(700, 900)
                await page.mouse.wheel(0, 15000)
                await page.evaluate('window.scrollTo(0, document.documentElement.scrollHeight)')
                await page.keyboard.press('End')
                await page.wait_for_timeout(1800)
                if i % 3 == 2:
                    n = sum(t.count('ad_archive_id') for t in texts)
                    if n == last:
                        break
                    last = n
            await asyncio.gather(*tasks, return_exceptions=True)
            for t in texts:
                for n in rows_from_text(t):
                    if str(n['ad_archive_id']) in seen:
                        continue
                    seen.add(str(n['ad_archive_id']))
                    r = flat(n, q, len(rows), u)
                    if r['video_hd_url'] or r['video_sd_url']:
                        rows.append(r)
        except Exception as e:
            print('[scrape] FAIL', name, type(e).__name__, str(e)[:200], flush=True)
        await ctx.close()
    if rows:
        f.write_text('\n'.join(json.dumps(r) for r in rows) + '\n')
    print(f'[scrape] {name}: {len(rows)} video ads', flush=True)
    return name, len(rows)

async def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--queries', required=True); ap.add_argument('--out', required=True)
    ap.add_argument('--workers', type=int, default=6); ap.add_argument('--scrolls', type=int, default=10)
    a = ap.parse_args()
    out = Path(a.out); out.mkdir(parents=True, exist_ok=True)
    qs = [json.loads(l) for l in open(a.queries) if l.strip()]
    sem = asyncio.Semaphore(a.workers)
    async with async_playwright() as p:
        b = await p.chromium.launch(headless=True)
        res = await asyncio.gather(*[one(b, q, out, a.scrolls, sem) for q in qs])
        await b.close()
    print('[scrape] done', sum(max(0, n) for _, n in res), 'rows from', len(qs), 'queries', flush=True)

asyncio.run(main())
