#!/usr/bin/env python
"""Diffusion-KTO (Li et al. 2024, arXiv 2404.04465) on real ad outcomes, flow-matching loss of LTX-2.3. No pairs needed: every
usable training clip counts, labelled only by its real outcome (performer w = +1, non-performer w = -1).

For one clip x, one draw (timestep, noise, first-frame decision; first-frame tokens excluded from the loss as in the trainer):
    d = loss_theta(x) - loss_ref(x)      (ref = frozen base, LoRA off, no grad)
    h = -beta * d                        implicit reward: the LoRA fits x better than the base
    z = running mean of h (EMA 0.98, detached)   reference point
    loss = 1 - sigmoid(w * (h - z))
Clips are drawn label-balanced (half performers, half non-performers) and brand-spread, seeded.
  uv run python kto_train.py --config CFG --pre R1 --pre R2 ... --clips kto_clips.jsonl --out OUT --steps 600 --beta B
"""
import argparse, collections, json, random, sys, time
from pathlib import Path

import torch

sys.path.insert(0, str(Path(__file__).parent))
from dpo_common import fm_loss, load_clip, load_strategy, make_input, sample_draw, save_lora  # noqa: E402

ap = argparse.ArgumentParser()
ap.add_argument('--config', required=True); ap.add_argument('--pre', action='append', required=True)
ap.add_argument('--clips', required=True); ap.add_argument('--out', required=True)
ap.add_argument('--steps', type=int, default=600); ap.add_argument('--beta', type=float, default=3000.0)
ap.add_argument('--ema', type=float, default=0.98); ap.add_argument('--keep-every', type=int, default=100)
ap.add_argument('--seed', type=int, default=42); ap.add_argument('--name', default='kto')
a = ap.parse_args()
OUT = Path(a.out); OUT.mkdir(parents=True, exist_ok=True)
t_start = time.time()
cfg, strategy, tr = load_strategy(a.config)
clips = [json.loads(l) for l in open(a.clips) if l.strip()]
rng = random.Random(a.seed)
# label-balanced, brand-spread schedule: alternate labels; inside a label, cycle brands in shuffled order, a clip per brand visit
by = {lab: collections.defaultdict(list) for lab in ('performer', 'non_performer')}
for c in clips: by[c['label']][c['brand_id']].append(c)
def stream(lab):
    while True:
        bs = list(by[lab]); rng.shuffle(bs)
        for b in bs: yield rng.choice(by[lab][b])
streams = {lab: stream(lab) for lab in by}
sched = [next(streams['performer' if i % 2 == 0 else 'non_performer']) for i in range(a.steps)]
cache = {}
def clip(cid):
    if cid not in cache: cache[cid] = load_clip(strategy, a.pre, cid)
    return cache[cid]
opt_b = strategy.build_optimizers(strategy.models, total_steps=a.steps)
opt, sch = opt_b.optimizers['main'], opt_b.schedulers.get('main')
params = [p for p in tr.parameters() if p.requires_grad]
tr.train(); gen = torch.Generator(device='cuda'); gen.manual_seed(a.seed)
z = 0.0; log = open(OUT / 'loss.jsonl', 'w', buffering=1); t0 = time.time(); hist = []
for step in range(1, a.steps + 1):
    c = sched[step - 1]; x = clip(c['id']); w = 1.0 if c['label'] == 'performer' else -1.0
    L, C = x['data'].latents.shape[1:]
    sigma, noise, ff = sample_draw(strategy, gen, L, C)
    inp = make_input(x, sigma, noise, ff)
    with torch.no_grad(), tr.disable_adapter():
        lr_ = fm_loss(tr, inp)
    lt = fm_loss(tr, inp)
    d = lt - lr_
    h = -a.beta * d
    loss = (1 - torch.sigmoid(w * (h - z))).mean()
    loss.backward()
    gn = torch.nn.utils.clip_grad_norm_(params, 1.0)
    opt.step(); opt.zero_grad(set_to_none=True)
    if sch is not None: sch.step()
    hv = float(h.item()); z = a.ema * z + (1 - a.ema) * hv
    right = float(w * (hv - z) > 0); hist.append(right)
    rec = dict(step=step, t=round(time.time() - t0, 2), loss=float(loss.item()), d=float(d.item()), h=hv, z=z, w=w, label=c['label'],
               id=c['id'], d_performer=float(d.item()) if w > 0 else None, d_non_performer=float(d.item()) if w < 0 else None,
               implied_acc=right, implied_acc_mean50=sum(hist[-50:]) / len(hist[-50:]), loss_theta=float(lt.item()), loss_ref=float(lr_.item()),
               sigma=float(sigma.item()), first_frame=ff, grad_norm=float(gn), lr=float(opt.param_groups[0]['lr']), beta=a.beta)
    log.write(json.dumps(rec) + '\n')
    if step <= 3 or step % 20 == 0:
        print(f"[kto] step {step}/{a.steps} loss={rec['loss']:.4f} d={rec['d']:.2e} w={w:+.0f} z={z:.3f} acc50={rec['implied_acc_mean50']:.2f} t={rec['t']:.0f}s", flush=True)
    if a.keep_every and step % a.keep_every == 0 and step < a.steps:
        save_lora(tr, OUT / 'checkpoints' / f'step_{step:05d}.safetensors')
save_lora(tr, OUT / 'weights.safetensors')
rows = [json.loads(l) for l in open(OUT / 'loss.jsonl')]
q = max(1, len(rows) // 5); mean = lambda xs: sum(xs) / max(1, len(xs))
part = lambda rs: dict(loss=mean([r['loss'] for r in rs]), implied_acc=mean([r['implied_acc'] for r in rs]),
                       d_performer=mean([r['d'] for r in rs if r['w'] > 0]), d_non_performer=mean([r['d'] for r in rs if r['w'] < 0]))
json.dump(dict(name=a.name, method='Diffusion-KTO on real outcomes: per clip d = loss_theta - loss_ref (ref = frozen base), h = -beta d, '
               'loss = 1 - sigmoid(w (h - z)), w = +1 performer / -1 non-performer, z = running mean of h (EMA); label-balanced sampling',
               beta=a.beta, ema=a.ema, steps=len(rows), seconds=round(time.time() - t0, 1), total_wall_seconds=round(time.time() - t_start, 1),
               sec_per_step=round((time.time() - t0) / len(rows), 2), gpu=torch.cuda.get_device_name(0), peak_mem_gb=round(torch.cuda.max_memory_allocated() / 2**30, 1),
               clips_pool=len(clips), clips_seen=len(cache), lora=dict(rank=cfg.training_strategy.lora.rank, target_modules=cfg.training_strategy.lora.target_modules),
               lr=cfg.training_strategy.optimizer.learning_rate, first_fifth=part(rows[:q]), last_fifth=part(rows[-q:]), weights=str(OUT / 'weights.safetensors')),
          open(OUT / 'run.json', 'w'), indent=1)
print('[kto] done', flush=True)
