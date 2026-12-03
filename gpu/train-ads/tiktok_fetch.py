#!/usr/bin/env python
"""Second source of ads (from round 2): a small business's own TikTok videos, each one measured against the same account.

The Keenable child finds the businesses and reads every video of the account with its view count (keenable/account-videos.jsonl).
A video far above the account's own median is a performer, one far below is a non-performer: same shop, same followers, same
products, so what differs is the video. This is organic reach, not paid run time and not sales; every row says which it is.

Downloads the labelled videos (yt-dlp) and writes rows in the shape label.py writes, so cut.py, caption.ts and dataset.ts take
them unchanged:  python tiktok_fetch.py --videos account-videos.jsonl --out /workspace/data/ads-round2t --workers 12
then             python cut.py --ads /workspace/data/ads-round2t/ads.jsonl --out /workspace/data/ads-round2t --per-brand 12
"""
import argparse, json, os, re, subprocess
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

ap = argparse.ArgumentParser(); ap.add_argument('--videos', required=True); ap.add_argument('--out', required=True); ap.add_argument('--workers', type=int, default=12)
a = ap.parse_args()
out = Path(a.out); (out / 'video').mkdir(parents=True, exist_ok=True)
rows = [json.loads(l) for l in open(a.videos) if l.strip()]
rows = [r for r in rows if r.get('label') and r.get('url') and r.get('handle')]

def one(r):
    m = re.search(r'/video/(\d+)', r['url'])
    if not m: return None
    vid = 'tt' + m.group(1); dst = out / 'video' / f'{vid}.mp4'
    if not dst.exists() or dst.stat().st_size < 20000:
        subprocess.run(['/root/.local/bin/yt-dlp', '-q', '--no-warnings', '--socket-timeout', '20', '-o', str(dst), r['url']], capture_output=True, text=True, timeout=180)
    if not dst.exists() or dst.stat().st_size < 20000: return {'ad_id': vid, 'skip': 'download failed', 'url': r['url']}
    views, med, basis = r.get('views'), r.get('account_median_views'), r.get('label_basis')
    ratio = round(views / med, 2) if views and med else None
    why = (f"{r['label']}: {views:,} views against the account's median of {med:,} over {r.get('account_videos_read')} videos ({ratio}x)" if basis == 'median' and ratio is not None
           else f"{r['label']}: {r.get('likes')} likes against the account's average of {r.get('avg_likes_per_video')} per video")
    return {'ad_id': vid, 'page_id': 'tt:' + r['handle'], 'page_name': r.get('advertiser') or r['handle'], 'label': r['label'], 'tier': 'B', 'why': why,
            'signal': {'kind': 'tiktok-views-vs-account-median' if basis == 'median' else 'tiktok-likes-vs-account-average', 'views': views, 'account_median_views': med, 'ratio': ratio, 'account_videos_read': r.get('account_videos_read'),
                       'likes': r.get('likes'), 'shares': r.get('shares'), 'saves': r.get('saves'), 'posted': r.get('date'), 'read_at': r.get('fetched_at')},
            # cut.py orders by this field only to take the clearest cases of a brand first
            'days_running': ratio if ratio is not None else (9.0 if r['label'] == 'performer' else 0.1),
            'segment': r.get('segment'), 'country': r.get('country'), 'body': r.get('caption'), 'source': 'tiktok-account', 'source_url': r['url'], 'link_url': 'https://www.tiktok.com/@' + r['handle'], 'found_by': 'keenable'}

with ThreadPoolExecutor(a.workers) as ex: res = [x for x in ex.map(one, rows) if x]
ok = [x for x in res if 'skip' not in x]
open(out / 'ads.jsonl', 'w').write(''.join(json.dumps(x) + '\n' for x in ok))
open(out / 'fetch_skips.jsonl', 'w').write(''.join(json.dumps(x) + '\n' for x in res if 'skip' in x))
print(json.dumps({'labelled': len(rows), 'downloaded': len(ok), 'performer': sum(x['label'] == 'performer' for x in ok), 'non_performer': sum(x['label'] == 'non_performer' for x in ok), 'failed': len(res) - len(ok)}))
