#!/usr/bin/env python3
"""Clip list for Diffusion-KTO over ALL usable training clips (box side, no torch). Held-out brands never.
Writes RUNS/learn/ads-round2/dpo/kto_clips.jsonl (id, label, brand_id), dataset_k{1,2,3}.json + files_k.txt for the clips not
already encoded for DPO (dataset_a/b), and adds them to clips.json."""
import json
from pathlib import Path
R = Path('/bulk3/runs/arctichack/learn/ads-round2'); OUT = R / 'dpo'
rows = [json.loads(l) for l in open(R / 'signal.jsonl') if l.strip()]
use = [r for r in rows if r.get('usable')]
held_brands = {r['brand_id'] for r in use if r.get('heldout')}
train = sorted([r for r in use if not r.get('heldout') and r['brand_id'] not in held_brands], key=lambda r: r['id'])
done = {d['video'].split('/')[-1][:-4] for s in 'ab' for d in json.load(open(OUT / f'dataset_{s}.json'))}
new = [r for r in train if r['id'] not in done]
with open(OUT / 'kto_clips.jsonl', 'w') as f:
    for r in train: f.write(json.dumps({'id': r['id'], 'label': r['label'], 'brand_id': r['brand_id'], 'source': r['source']}) + '\n')
k = 3; parts = [new[i::k] for i in range(k)]
for i, p in enumerate(parts, 1): json.dump([{'caption': r['caption'], 'video': r['clip']} for r in p], open(OUT / f'dataset_k{i}.json', 'w'), indent=1)
(OUT / 'files_k.txt').write_text(''.join(r['id'] + '.mp4\n' for r in new))
meta = json.load(open(OUT / 'clips.json'))
for r in train: meta.setdefault(r['id'], {x: r.get(x) for x in ('label', 'brand_id', 'brand', 'source', 'segment', 'num_frames', 'heldout')})
json.dump(meta, open(OUT / 'clips.json', 'w'))
print(json.dumps(dict(train=len(train), performer=sum(r['label'] == 'performer' for r in train), non_performer=sum(r['label'] != 'performer' for r in train),
                      brands=len({r['brand_id'] for r in train}), already_encoded=len(done), to_encode=len(new))))
