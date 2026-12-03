#!/usr/bin/env python
"""Diffusion-DPO (Wallace et al. 2023) on real ad outcomes, adapted to the flow-matching loss of LTX-2.3.

For a pair (winner = performer clip, loser = non-performer clip), the same timestep, the same noise, the same first-frame
decision and each clip's own caption:
    d_w = loss_theta(x_w) - loss_ref(x_w),  d_l = loss_theta(x_l) - loss_ref(x_l),  loss = -log sigmoid(-beta * (d_w - d_l))
theta = base + LoRA (trained), ref = the frozen base (LoRA disabled, no grad). loss_* is the official per-sample flow-matching
MSE (compute_modality_loss). No language model anywhere: the label is the ad's real outcome.

Model, LoRA, gradient checkpointing, optimizer and LR schedule come from the official ltx-trainer (config.ts recipe).
  cd /workspace/LTX-2/packages/ltx-trainer && uv run python /workspace/dpo/dpo_train.py --config CFG --pre ROOT [--pre ROOT2]
      --schedule schedule.jsonl --out OUTDIR --steps 500 --beta 2000 [--sweep 500,2000,8000 --sweep-steps 30] [--from S.safetensors]
"""
import argparse, json, math, sys, time
from pathlib import Path

import torch
import torch.nn.functional as F

sys.path.insert(0, str(Path(__file__).parent))
from dpo_common import fm_loss, load_clip, load_lora, load_strategy, make_input, sample_draw, save_lora  # noqa: E402

ap = argparse.ArgumentParser()
ap.add_argument('--config', required=True); ap.add_argument('--pre', action='append', required=True)
ap.add_argument('--schedule', required=True); ap.add_argument('--out', required=True)
ap.add_argument('--steps', type=int, default=500); ap.add_argument('--beta', type=float, default=2000.0)
ap.add_argument('--sweep', default=''); ap.add_argument('--sweep-steps', type=int, default=30)
ap.add_argument('--from', dest='init', default=None); ap.add_argument('--ckpt-every', type=int, default=100)
ap.add_argument('--seed', type=int, default=42); ap.add_argument('--name', default='dpo')
# supervised term on the winner (paper/FOR-ADS-TRAIN.md "DPO fixes"), scaled to the DPO gradient so it is not 1/1000 of it:
# loss += sft * (beta / 2) * loss_theta(x_w). At the start (sigmoid = 1/2) DPO pulls the winner's loss down with weight beta/2,
# so sft = 0.25 adds a quarter of that again on the winner alone.
ap.add_argument('--sft', type=float, default=0.25); ap.add_argument('--keep-every', type=int, default=50)
a = ap.parse_args()
OUT = Path(a.out); OUT.mkdir(parents=True, exist_ok=True)
t_start = time.time()
cfg, strategy, tr = load_strategy(a.config)
print(f'[dpo] model loaded in {time.time() - t_start:.0f}s', flush=True)
if a.init: print('[dpo] start from', a.init, load_lora(tr, a.init), 'tensors', flush=True)
lora_params = [p for p in tr.parameters() if p.requires_grad]
init_state = {n: p.detach().clone() for n, p in tr.named_parameters() if p.requires_grad}
sched = [json.loads(l) for l in open(a.schedule) if l.strip()]
cache = {}
def clip(cid):
    if cid not in cache: cache[cid] = load_clip(strategy, a.pre, cid)
    return cache[cid]


def run(beta, steps, log_path, save=True):
    with torch.no_grad():
        for n, p in tr.named_parameters():
            if p.requires_grad: p.copy_(init_state[n])
    opt_b = strategy.build_optimizers(strategy.models, total_steps=steps)
    opt, sch = opt_b.optimizers['main'], opt_b.schedulers.get('main')
    tr.train()
    gen = torch.Generator(device='cuda'); gen.manual_seed(a.seed)
    log = open(log_path, 'w', buffering=1)
    t0 = time.time(); acc_hist = []
    for step in range(1, steps + 1):
        s = sched[(step - 1) % len(sched)]
        cw, cl = clip(s['w']), clip(s['l'])
        L_max = max(cw['data'].latents.shape[1], cl['data'].latents.shape[1]); C = cw['data'].latents.shape[2]
        sigma, noise, ff = sample_draw(strategy, gen, L_max, C)
        iw, il = make_input(cw, sigma, noise, ff), make_input(cl, sigma, noise, ff)
        with torch.no_grad(), tr.disable_adapter():
            rw, rl = fm_loss(tr, iw), fm_loss(tr, il)
        tw = fm_loss(tr, iw); tl = fm_loss(tr, il)
        d_w, d_l = tw - rw, tl - rl
        margin = d_w - d_l
        dpo = -F.logsigmoid(-beta * margin).mean()
        loss = dpo + a.sft * (beta / 2) * tw.mean()
        loss.backward()
        gn = torch.nn.utils.clip_grad_norm_(lora_params, 1.0)
        opt.step(); opt.zero_grad(set_to_none=True)
        if sch is not None: sch.step()
        acc = float((d_w < d_l).float().item()); acc_hist.append(acc)
        rec = dict(step=step, t=round(time.time() - t0, 2), loss=float(dpo.item()), loss_total=float(loss.item()), d_w=float(d_w.item()), d_l=float(d_l.item()),
                   margin=float(margin.item()), beta_margin=float(beta * margin.item()), implied_acc=acc,
                   implied_acc_mean50=sum(acc_hist[-50:]) / len(acc_hist[-50:]), loss_w_theta=float(tw.item()), loss_w_ref=float(rw.item()),
                   loss_l_theta=float(tl.item()), loss_l_ref=float(rl.item()), sigma=float(sigma.item()), first_frame=ff, grad_norm=float(gn),
                   lr=float(opt.param_groups[0]['lr']), kind=s['kind'], w=s['w'], l=s['l'], beta=beta)
        log.write(json.dumps(rec) + '\n')
        if step <= 3 or step % 10 == 0:
            print(f"[dpo] beta={beta:g} step {step}/{steps} loss={rec['loss']:.4f} d_w={rec['d_w']:.2e} d_l={rec['d_l']:.2e} "
                  f"acc50={rec['implied_acc_mean50']:.2f} sigma={rec['sigma']:.2f} t={rec['t']:.0f}s", flush=True)
        if save and a.keep_every and step % a.keep_every == 0 and step < steps:
            save_lora(tr, OUT / 'checkpoints' / f'step_{step:05d}.safetensors')
    log.close()
    return time.time() - t0


beta = a.beta
if a.sweep:
    res = {}
    for b in [float(x) for x in a.sweep.split(',')]:
        secs = run(b, a.sweep_steps, OUT / f'sweep_beta{b:g}.jsonl', save=False)
        rows = [json.loads(l) for l in open(OUT / f'sweep_beta{b:g}.jsonl')]
        half = rows[len(rows) // 2:]
        med = sorted(abs(r['beta_margin']) for r in half)[len(half) // 2]
        res[b] = dict(seconds=round(secs, 1), loss_first_half=sum(r['loss'] for r in rows[:len(rows) // 2]) / (len(rows) // 2),
                      loss_second_half=sum(r['loss'] for r in half) / len(half), acc_second_half=sum(r['implied_acc'] for r in half) / len(half),
                      median_abs_beta_margin_second_half=med, nan=any(math.isnan(r['loss']) for r in rows))
        print('[dpo] sweep', b, json.dumps(res[b]), flush=True)
    # rule fixed beforehand (RESEARCH.md 3a: |beta * m| should be about 0.5-2 after 100-200 steps; the margin keeps growing after
    # a 25-step sweep): the beta whose median |beta * margin| in the sweep's second half is closest to 0.5 in log scale, no NaN.
    ok = [b for b, r in res.items() if not r['nan'] and r['median_abs_beta_margin_second_half'] > 0]
    beta = min(ok, key=lambda b: abs(math.log(res[b]['median_abs_beta_margin_second_half'] / 0.5))) if ok else min(res)
    json.dump(dict(results={str(k): v for k, v in res.items()}, chosen=beta, rule='median |beta*margin| in the 2nd half closest to 0.5 (log scale), no NaN'),
              open(OUT / 'sweep.json', 'w'), indent=1)
    print('[dpo] chosen beta', beta, flush=True)

secs = run(beta, a.steps, OUT / 'loss.jsonl')
save_lora(tr, OUT / 'checkpoints' / f'step_{a.steps:05d}.safetensors')
rows = [json.loads(l) for l in open(OUT / 'loss.jsonl')]
# STOP RULE (RESEARCH.md 3a): if the winner's error against the reference (d_w) goes up, the model gets worse even while the
# margin grows. Per kept checkpoint, mean d_w over its last 50 steps; take the latest checkpoint whose window mean d_w <= 0
# and is not above the previous window's; else the final one, flagged.
import shutil
win = {}
for c in range(a.keep_every, a.steps + 1, a.keep_every):
    w = [r['d_w'] for r in rows if c - a.keep_every < r['step'] <= c]
    if w: win[c] = sum(w) / len(w)
cs = sorted(win); good = [c for i, c in enumerate(cs) if win[c] <= 0 and (i == 0 or win[c] <= win[cs[i - 1]] + abs(win[cs[i - 1]]) * 0.5)]
chosen = cs[-1] if (win.get(cs[-1], 1) <= 0) else (max(good) if good else cs[-1])
shutil.copy(OUT / 'checkpoints' / f'step_{chosen:05d}.safetensors', OUT / 'weights.safetensors')
stop_rule = dict(window_mean_d_w={str(k): v for k, v in win.items()}, chosen_step=chosen, final_step=a.steps,
                 note='latest checkpoint whose 50-step mean d_w <= 0 (winner fit not worse than base); final step if it qualifies')
q = max(1, len(rows) // 5)
mean = lambda xs: sum(xs) / max(1, len(xs))
run_json = dict(name=a.name, method='Diffusion-DPO on real outcomes (performer clip = winner, non-performer clip = loser, same brand first, then '
                'same source+segment); flow-matching loss of LTX-2.3; ref = frozen base (LoRA off); loss = -log sigmoid(-beta (d_w - d_l))',
                beta=beta, steps=len(rows), seconds=round(secs, 1), total_wall_seconds=round(time.time() - t_start, 1),
                sec_per_step=round(secs / len(rows), 2), gpu=torch.cuda.get_device_name(0), peak_mem_gb=round(torch.cuda.max_memory_allocated() / 2**30, 1),
                clips=len(cache), distinct_pairs=len({(r['w'], r['l']) for r in rows}), pairs_within_brand=sum(r['kind'] == 'brand' for r in rows),
                init=a.init or 'zero (LoRA B = 0)', lora=dict(rank=cfg.training_strategy.lora.rank, alpha=cfg.training_strategy.lora.alpha,
                target_modules=cfg.training_strategy.lora.target_modules), lr=cfg.training_strategy.optimizer.learning_rate,
                gradient_checkpointing=cfg.training_strategy.optimizer.gradient_checkpointing,
                first_fifth=dict(loss=mean([r['loss'] for r in rows[:q]]), implied_acc=mean([r['implied_acc'] for r in rows[:q]]), margin=mean([r['margin'] for r in rows[:q]])),
                last_fifth=dict(loss=mean([r['loss'] for r in rows[-q:]]), implied_acc=mean([r['implied_acc'] for r in rows[-q:]]), margin=mean([r['margin'] for r in rows[-q:]])),
                sft=a.sft, sft_note='loss = DPO + sft * (beta/2) * loss_theta(winner)', stop_rule=stop_rule, weights=str(OUT / 'weights.safetensors'),
                tokens_note='first-frame conditioning tokens (clean, 80% of draws) are excluded from every loss (official loss mask)')
json.dump(run_json, open(OUT / 'run.json', 'w'), indent=1)
print('[dpo] done', json.dumps(run_json), flush=True)
