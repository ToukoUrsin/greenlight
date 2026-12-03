#!/usr/bin/env python3
"""Pairs for preference training on real outcomes (box side, plain Python, no torch).

winner = performer clip, loser = non-performer clip. First every pair inside one brand (same shop, same products, different
outcome), then pairs across brands inside the same source and segment. Held-out brands are in no pair and no training file.
The schedule is fixed here (seeded), so the GPU script only follows it.

  python3 gpu/train-ads/dpo/make_pairs.py --steps 600 --cross 0.25
writes RUNS/learn/ads-round2/dpo/: clips.json (id -> label, brand, source, segment, frames), dataset_a.json / dataset_b.json
(training clips, split in two for two preprocess jobs), dataset_h.json (held-out clips), files_*.txt, schedule.jsonl, pairs.json
"""
import argparse, collections, json, random
from pathlib import Path

ap = argparse.ArgumentParser(); ap.add_argument('--steps', type=int, default=600); ap.add_argument('--cross', type=float, default=0.25)
ap.add_argument('--seed', type=int, default=7); ap.add_argument('--round', default='/bulk3/runs/arctichack/learn/ads-round2')
a = ap.parse_args()
R = Path(a.round); OUT = R / 'dpo'; OUT.mkdir(exist_ok=True)
rows = [json.loads(l) for l in open(R / 'signal.jsonl') if l.strip()]
use = [r for r in rows if r.get('usable')]
held = [r for r in use if r.get('heldout')]
held_brands = {r['brand_id'] for r in held}
train = [r for r in use if not r.get('heldout') and r['brand_id'] not in held_brands]
by_brand = collections.defaultdict(lambda: {'performer': [], 'non_performer': []})
for r in train: by_brand[r['brand_id']][r['label']].append(r)
paired = {b: v for b, v in by_brand.items() if v['performer'] and v['non_performer']}
pool = [r for v in paired.values() for k in v.values() for r in k]          # every clip of a brand with both kinds
rng = random.Random(a.seed)

# within-brand pairs, round-robin over brands so a brand with 20 x 10 clips does not take a third of the steps
within = {b: [(w['id'], l['id']) for w in v['performer'] for l in v['non_performer']] for b, v in paired.items()}
for p in within.values(): rng.shuffle(p)
brands = sorted(within); rng.shuffle(brands)
rr = []
while any(within.values()):
    for b in brands:
        if within[b]: rr.append((within[b].pop(), 'brand', b))
# cross-brand pairs: same source and segment, different brands, drawn from the same pool (no extra clips to encode)
grp = collections.defaultdict(lambda: {'performer': [], 'non_performer': []})
for r in pool: grp[(r['source'], r.get('segment'))][r['label']].append(r)
cross = []
for g, v in grp.items():
    for w in v['performer']:
        for l in v['non_performer']:
            if w['brand_id'] != l['brand_id']: cross.append(((w['id'], l['id']), 'source+segment', f'{g[0]}/{g[1]}'))
rng.shuffle(cross)
n_cross = round(a.steps * a.cross); n_within = a.steps - n_cross
sched = rr[:n_within] + cross[:n_cross]
if len(sched) < a.steps: sched += rr[n_within:a.steps - len(sched) + n_within]
rng.shuffle(sched)
meta = {r['id']: {k: r.get(k) for k in ('label', 'brand_id', 'brand', 'source', 'segment', 'num_frames', 'heldout')} for r in pool + held}
json.dump(meta, open(OUT / 'clips.json', 'w'))
ds = lambda rs: [{'caption': r['caption'], 'video': r['clip']} for r in rs]
pool.sort(key=lambda r: r['id']); half = len(pool) // 2
for name, rs in (('a', pool[:half]), ('b', pool[half:]), ('h', held)):
    json.dump(ds(rs), open(OUT / f'dataset_{name}.json', 'w'), indent=1)
    (OUT / f'files_{name}.txt').write_text(''.join(r['id'] + '.mp4\n' for r in rs))
with open(OUT / 'schedule.jsonl', 'w') as f:
    for i, ((w, l), kind, grp_) in enumerate(sched): f.write(json.dumps({'step': i + 1, 'w': w, 'l': l, 'kind': kind, 'group': grp_}) + '\n')
summary = dict(train_clips=len(pool), performer=sum(r['label'] == 'performer' for r in pool), non_performer=sum(r['label'] == 'non_performer' for r in pool),
               brands_with_both=len(paired), within_brand_pairs=len(rr), cross_pairs_available=len(cross), steps=len(sched),
               steps_within=sum(s[1] == 'brand' for s in sched), steps_cross=sum(s[1] != 'brand' for s in sched),
               distinct_pairs=len({s[0] for s in sched}), heldout_clips=len(held), heldout_brands=len(held_brands),
               heldout_performer=sum(r['label'] == 'performer' for r in held))
json.dump(summary, open(OUT / 'pairs.json', 'w'), indent=1); print(json.dumps(summary))
