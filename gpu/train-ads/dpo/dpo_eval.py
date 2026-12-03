#!/usr/bin/env python
"""Held-out preference test of a LoRA, no language model: for every held-out clip (brands in no training set),
delta = loss_base - loss_lora (official flow-matching loss) averaged over K fixed draws (timestep, noise, first-frame decision
seeded by clip id, identical for base and every LoRA). A LoRA that learned "what performs" should fit held-out performers
better than held-out non-performers: AUC of delta, performer against non-performer, 90% interval by bootstrap over brands.

  cd /workspace/LTX-2/packages/ltx-trainer && uv run python /workspace/dpo/dpo_eval.py --config CFG --pre ROOT --clips clips.json
      --ids files_h.txt --lora dpo=/path/w.safetensors --lora s=/path/s.safetensors --k 3 --out eval.json
"""
import argparse, hashlib, json, random, sys, time
from pathlib import Path

import torch

sys.path.insert(0, str(Path(__file__).parent))
from dpo_common import fm_loss, load_clip, load_lora, load_strategy, make_input, sample_draw  # noqa: E402

ap = argparse.ArgumentParser()
ap.add_argument('--config', required=True); ap.add_argument('--pre', action='append', required=True)
ap.add_argument('--clips', required=True); ap.add_argument('--ids', required=True)
ap.add_argument('--lora', action='append', default=[]); ap.add_argument('--k', type=int, default=3)
ap.add_argument('--boot', type=int, default=2000); ap.add_argument('--out', required=True)
a = ap.parse_args()
meta = json.load(open(a.clips))
ids = [l.strip().removesuffix('.mp4') for l in open(a.ids) if l.strip()]
t0 = time.time()
cfg, strategy, tr = load_strategy(a.config)
tr.eval()
loras = [x.split('=', 1) for x in a.lora]


def auc(pos, neg):
    if not pos or not neg: return float('nan')
    s = 0.0
    for p in pos:
        for n in neg: s += 1.0 if p > n else 0.5 if p == n else 0.0
    return s / (len(pos) * len(neg))


rows = {cid: dict(id=cid, label=meta[cid]['label'], brand_id=meta[cid]['brand_id'], source=meta[cid]['source'], base=[], **{n: [] for n, _ in loras}) for cid in ids}
draws = {}
with torch.no_grad():
    clips = {cid: load_clip(strategy, a.pre, cid) for cid in ids}
    for cid in ids:
        c = clips[cid]; L, C = c['data'].latents.shape[1:]
        draws[cid] = []
        for k in range(a.k):
            g = torch.Generator(device='cuda'); g.manual_seed(int(hashlib.sha1(f'{cid}:{k}'.encode()).hexdigest()[:8], 16))
            draws[cid].append(sample_draw(strategy, g, L, C))
    with tr.disable_adapter():
        for cid in ids:
            for sigma, noise, ff in draws[cid]: rows[cid]['base'].append(float(fm_loss(tr, make_input(clips[cid], sigma, noise, ff)).item()))
    print(f'[eval] base done {time.time() - t0:.0f}s', flush=True)
    for name, path in loras:
        load_lora(tr, path)
        for cid in ids:
            for sigma, noise, ff in draws[cid]: rows[cid][name].append(float(fm_loss(tr, make_input(clips[cid], sigma, noise, ff)).item()))
        print(f'[eval] {name} done {time.time() - t0:.0f}s', flush=True)

brands = sorted({r['brand_id'] for r in rows.values()})
by_brand = {b: [r for r in rows.values() if r['brand_id'] == b] for b in brands}
rng = random.Random(0)
res = dict(clips=len(rows), performer=sum(r['label'] == 'performer' for r in rows.values()), brands=len(brands), k=a.k, results={})
for name, _ in loras:
    for r in rows.values(): r[f'delta_{name}'] = sum(b - l for b, l in zip(r['base'], r[name])) / a.k
    key = f'delta_{name}'
    pos = [r[key] for r in rows.values() if r['label'] == 'performer']; neg = [r[key] for r in rows.values() if r['label'] != 'performer']
    boots = []
    for _ in range(a.boot):
        rs = [r for b in (rng.choice(brands) for _ in brands) for r in by_brand[b]]
        p = [r[key] for r in rs if r['label'] == 'performer']; n = [r[key] for r in rs if r['label'] != 'performer']
        if p and n: boots.append(auc(p, n))
    boots.sort()
    res['results'][name] = dict(auc=auc(pos, neg), auc_90=[boots[int(0.05 * len(boots))], boots[int(0.95 * len(boots)) - 1]],
                                mean_delta_performer=sum(pos) / len(pos), mean_delta_non_performer=sum(neg) / len(neg),
                                mean_delta_all=(sum(pos) + sum(neg)) / (len(pos) + len(neg)), weights=dict(loras)[name])
    print('[eval]', name, json.dumps(res['results'][name]), flush=True)
res['note'] = 'delta = loss_base - loss_lora (positive: the LoRA fits the clip better than the base); AUC = P(delta of a performer > delta of a non-performer); 90% interval by bootstrap over held-out brands'
res['seconds'] = round(time.time() - t0, 1)
json.dump(res, open(a.out, 'w'), indent=1)
with open(Path(a.out).with_suffix('.rows.jsonl'), 'w') as f:
    for r in rows.values(): f.write(json.dumps(r) + '\n')
print('[eval] done', flush=True)
