#!/usr/bin/env python3
"""Soft labels for offline DiffusionNFT from real outcomes only (no language model).
  python3 gpu/train-ads/nft/labels.py SIGNAL.jsonl OUTDIR
s = log(1 + days_running) (meta-ad-library) or log(ratio) (TikTok: views / account median), z-scored within source.
Brands with >= 2 distinct ads: r = 0.5 + 0.5 * clip((s - mean_brand(s)) / Z, -1, 1), Z = std of within-brand deviations.
Other brands: r = 0.5 + 0.5 * 0.5 * clip((s - mean_source(s)) / Z, -1, 1) (shrunk: brand, budget, product not removed).
Control r_shuf: r permuted within brand (multi-ad brands) or within source (the rest), seed 42.
Writes OUTDIR/labels.json (every clip with inputs), OUTDIR/labels_nft.json and labels_nft_r.json ({id: r}), dataset.json."""
import json, math, random, sys, collections
from pathlib import Path
import numpy as np

sig, out = Path(sys.argv[1]), Path(sys.argv[2]); out.mkdir(parents=True, exist_ok=True)
rows = [json.loads(l) for l in open(sig)]
rows = [r for r in rows if r.get('usable') and not r.get('heldout')]
for r in rows:
    g = r['signal']
    r['_raw'] = math.log1p(g['days_running']) if r['source'] == 'meta-ad-library' else math.log(max(g['ratio'], 1e-3))
by_src = collections.defaultdict(list)
for r in rows: by_src[r['source']].append(r)
src_stats = {}
for s, rs in by_src.items():
    v = np.array([r['_raw'] for r in rs]); src_stats[s] = (float(v.mean()), float(v.std()))
    for r in rs: r['_s'] = (r['_raw'] - v.mean()) / v.std()
by_brand = collections.defaultdict(list)
for r in rows: by_brand[(r['source'], r['brand_id'])].append(r)
multi = {b for b, rs in by_brand.items() if len({x['ad_id'] for x in rs}) >= 2 and len({round(x['_s'], 9) for x in rs}) >= 2}
dev = []
for b in multi:
    m = np.mean([x['_s'] for x in by_brand[b]])
    for x in by_brand[b]: x['_dev'] = x['_s'] - m; x['_kind'] = 'within-brand'; dev.append(x['_dev'])
Z = float(np.std(dev))
for r in rows:
    if r.get('_kind') == 'within-brand':
        r['r'] = 0.5 + 0.5 * float(np.clip(r['_dev'] / Z, -1, 1))
    else:
        r['_kind'] = 'one-kind-brand'; r['_dev'] = r['_s']  # source mean of z is 0
        r['r'] = 0.5 + 0.5 * 0.5 * float(np.clip(r['_dev'] / Z, -1, 1))
rng = random.Random(42)
groups = collections.defaultdict(list)
for r in rows: groups[('b',) + (r['source'], r['brand_id']) if r['_kind'] == 'within-brand' else ('s', r['source'])].append(r)
for g in groups.values():
    vals = [x['r'] for x in g]; rng.shuffle(vals)
    for x, v in zip(g, vals): x['r_shuf'] = v
lab = [{'id': r['id'], 'source': r['source'], 'brand_id': r['brand_id'], 'ad_id': r['ad_id'], 'label': r['label'], 'signal_raw': r['_raw'],
        'days_running': r['signal'].get('days_running'), 'ratio': r['signal'].get('ratio'), 's_z_source': round(r['_s'], 5),
        'deviation': round(r['_dev'], 5), 'kind': r['_kind'], 'r': round(r['r'], 5), 'r_shuf': round(r['r_shuf'], 5)} for r in rows]
hist = np.histogram([x['r'] for x in lab], bins=10, range=(0, 1))[0].tolist()
meta = {'n': len(lab), 'Z': Z, 'source_stats_raw_mean_std': src_stats, 'brands_within': len(multi), 'clips_within': sum(x['kind'] == 'within-brand' for x in lab),
        'clips_one_kind': sum(x['kind'] != 'within-brand' for x in lab), 'hist_r_0_to_1_10bins': hist,
        'mean_r_performer': float(np.mean([x['r'] for x in lab if x['label'] == 'performer'])), 'mean_r_non_performer': float(np.mean([x['r'] for x in lab if x['label'] != 'performer'])),
        'corr_r_rshuf': float(np.corrcoef([x['r'] for x in lab], [x['r_shuf'] for x in lab])[0, 1])}
json.dump({'meta': meta, 'labels': lab}, open(out / 'labels.json', 'w'), indent=0)
json.dump({x['id']: x['r'] for x in lab}, open(out / 'labels_nft.json', 'w'))
json.dump({x['id']: x['r_shuf'] for x in lab}, open(out / 'labels_nft_r.json', 'w'))
json.dump([{'caption': r['caption'], 'video': f"/workspace/data/ads-round1/clips/{r['id']}.mp4"} for r in rows], open(out / 'dataset.json', 'w'))
print(json.dumps(meta, indent=1))
