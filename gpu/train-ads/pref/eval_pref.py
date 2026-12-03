#!/usr/bin/env python
"""Held-out preference test: does a fine-tuned LTX-2.3 model fit unseen performer ads better than unseen non-performers?

For every held-out clip the training loss of the official trainer (flexible strategy: same flow-matching velocity loss, same
first-frame conditioning probability, same text conditioning, same timestep sampler) is computed at K fixed (timestep, noise,
condition) draws per clip. The draws are fixed by a seed per clip, so the base model (LoRA off) and every LoRA see the very same
noisy inputs. score(clip) = mean_k(loss_base - loss_lora): how much the LoRA improved the fit of this clip.
Per LoRA: AUC of score for performer against non-performer (Mann-Whitney), a 95% bootstrap interval resampled by brand, the mean
score per label, n. No language model anywhere: the labels are real outcomes (Meta Ad Library run time, TikTok views vs account median).

The 22B transformer is loaded once; LoRAs are applied in turn as forward hooks (y += s * B(A(x)), exactly the trainer's LoRA
forward with alpha = rank), so any rank (merged LoRAs) and any strength (slider at +1 / -1) work without reloading.

GPU machine:
  cd /workspace/LTX-2/packages/ltx-trainer && uv run python eval_pref.py --config /workspace/pref/heldout/config.yaml \
      --meta heldout.jsonl --loras p=/w/p.safetensors slider_m1=/w/slider.safetensors:-1 --out /workspace/pref/out [--k 4] \
      [--queue /workspace/pref/queue.txt --until 2026-12-03T14:00]   (keeps the model loaded and evaluates lines name=path[:scale] appended to the queue)
Anywhere (no torch, report only):  python eval_pref.py --report --meta heldout.jsonl --out DIR
"""
import argparse, json, math, os, random, sys, time
from pathlib import Path


# ---------------- report (pure python) ----------------
def auc(pos, neg):
    if not pos or not neg: return float('nan')
    s = 0.0
    for p in pos:
        for q in neg:
            s += 1.0 if p > q else 0.5 if p == q else 0.0
    return s / (len(pos) * len(neg))


def brand_bootstrap(rows, key, n_boot=2000, seed=0):
    by = {}
    for r in rows: by.setdefault(r['brand_id'], []).append(r)
    brands = sorted(by); rng = random.Random(seed); out = []
    for _ in range(n_boot):
        pick = [r for b in (rng.choice(brands) for _ in brands) for r in by[b]]
        a = auc([r[key] for r in pick if r['label'] == 'performer'], [r[key] for r in pick if r['label'] != 'performer'])
        if a == a: out.append(a)
    out.sort()
    return [round(out[int(0.025 * len(out))], 3), round(out[min(len(out) - 1, int(0.975 * len(out)))], 3)]


def summarize(name, spec, base, lora, meta):
    rows = []
    for cid, lb in base['loss'].items():
        if cid not in lora['loss'] or cid not in meta: continue
        b, l = lb, lora['loss'][cid]
        d = [x - y for x, y in zip(b, l)]
        m = meta[cid]
        rows.append({'id': cid, 'label': m['label'], 'brand_id': m['brand_id'], 'source': m.get('source'),
                     'score': sum(d) / len(d), 'rel': sum(d) / max(1e-12, sum(b)), 'base': sum(b) / len(b), 'lora': sum(l) / len(l)})
    P = [r for r in rows if r['label'] == 'performer']; N = [r for r in rows if r['label'] != 'performer']
    mean = lambda xs: round(sum(xs) / len(xs), 6) if xs else None
    res = {'name': name, 'lora': spec.get('path'), 'scale': spec.get('scale'), 'k': base['k'], 'seed': base['seed'],
           'n': {'performer': len(P), 'non_performer': len(N), 'brands': len({r['brand_id'] for r in rows})},
           'auc': round(auc([r['score'] for r in P], [r['score'] for r in N]), 4), 'auc_ci95_brand_bootstrap': brand_bootstrap(rows, 'score'),
           'auc_relative': round(auc([r['rel'] for r in P], [r['rel'] for r in N]), 4), 'auc_relative_ci95': brand_bootstrap(rows, 'rel'),
           'mean_score': {'performer': mean([r['score'] for r in P]), 'non_performer': mean([r['score'] for r in N]), 'all': mean([r['score'] for r in rows])},
           'mean_loss': {'base': mean([r['base'] for r in rows]), 'lora': mean([r['lora'] for r in rows])},
           'by_source': {}, 'seconds': lora.get('seconds'), 'clips': rows}
    for src in sorted({r['source'] for r in rows}):
        rs = [r for r in rows if r['source'] == src]
        res['by_source'][src] = {'n': len(rs), 'auc': round(auc([r['score'] for r in rs if r['label'] == 'performer'], [r['score'] for r in rs if r['label'] != 'performer']), 4)}
    return res


def report(out, meta):
    out = Path(out); base = json.load(open(out / 'losses' / 'base.json'))
    specs = json.load(open(out / 'specs.json')) if (out / 'specs.json').exists() else {}
    res = []
    for f in sorted((out / 'losses').glob('*.json')):
        if f.stem == 'base': continue
        lora = json.load(open(f))
        if lora.get('k') != base['k'] or lora.get('seed') != base['seed']: continue
        r = summarize(f.stem, specs.get(f.stem, {'path': lora.get('path'), 'scale': lora.get('scale')}), base, lora, meta)
        json.dump(r, open(out / f'{f.stem}.json', 'w'), indent=1); res.append(r)
    # base alone: does the untouched model already fit performers better? (-loss as score)
    rows = [{'label': meta[c]['label'], 'brand_id': meta[c]['brand_id'], 's': -sum(v) / len(v)} for c, v in base['loss'].items() if c in meta]
    base_auc = auc([r['s'] for r in rows if r['label'] == 'performer'], [r['s'] for r in rows if r['label'] != 'performer'])
    L = ['# Held-out preference test (gpu/train-ads/pref/eval_pref.py)', '',
         f'Updated {time.strftime("%Y-%m-%d %H:%M UTC", time.gmtime())}. Held-out brands only (heldout.jsonl), K = {base["k"]} fixed (timestep, noise, first-frame condition) draws per clip, '
         f'the same draws for the base and every LoRA (seed {base["seed"]}). score = loss_base - loss_lora (training loss of the official trainer, flow matching). '
         'AUC = P(score of a performer > score of a non-performer); 0.5 = no preference. 95% interval: bootstrap resampling brands. '
         'Relative = (base - lora) / base per clip, which removes how hard a clip is to fit.', '',
         '| LoRA | scale | AUC | 95% CI (brand) | AUC relative | 95% CI | mean score P | mean score N | mean loss base / LoRA | n P / N / brands |',
         '|---|---|---|---|---|---|---|---|---|---|']
    for r in sorted(res, key=lambda r: r['name']):
        L.append(f"| {r['name']} | {r['scale']} | **{r['auc']:.3f}** | {r['auc_ci95_brand_bootstrap'][0]:.3f} to {r['auc_ci95_brand_bootstrap'][1]:.3f} | {r['auc_relative']:.3f} | "
                 f"{r['auc_relative_ci95'][0]:.3f} to {r['auc_relative_ci95'][1]:.3f} | {r['mean_score']['performer']:.5f} | {r['mean_score']['non_performer']:.5f} | "
                 f"{r['mean_loss']['base']:.4f} / {r['mean_loss']['lora']:.4f} | {r['n']['performer']} / {r['n']['non_performer']} / {r['n']['brands']} |")
    L += ['', f'Base model alone, score = -loss: AUC {base_auc:.3f} (above 0.5 = the untouched model already fits performers better).', '',
          'Reading: a LoRA that learned what performers look like fits unseen performers better than unseen non-performers (AUC > 0.5); N should be < 0.5; a random-label LoRA about 0.5. '
          'A 95% interval that contains 0.5 means no measurable preference on these 102 clips of 40 brands.', '',
          'Per LoRA detail (per-clip scores, by source): <name>.json beside this file.']
    # contrast of two LoRAs (implicit reward, Diffusion-DPO sec. 5.5): score = loss_B - loss_A, the common "fits any ad better" part cancels
    lossf = {f.stem: json.load(open(f)) for f in (out / 'losses').glob('*.json')}
    pairs = [(x, y) for x, y in (('r1_p', 'r1_n'), ('ps', 'ns'), ('p', 'n'), ('slider', 'slider_m1'), ('slider_s', 'slider_s_m1'), ('ps', 's'), ('ns', 's')) if x in lossf and y in lossf]
    if pairs:
        L += ['', '## Contrast of two LoRAs (score = loss_B - loss_A: does A fit this clip better than B?)', '',
              'Every LoRA so far fits non-performers more (mean score N > P), a common-mode effect; the contrast removes it. AUC > 0.5 = A is relatively better on performers.', '',
              '| A vs B | AUC | 95% CI (brand) | mean P | mean N | n |', '|---|---|---|---|---|---|']
        for x, y in pairs:
            rows = []
            for c in lossf[x]['loss']:
                if c in lossf[y]['loss'] and c in meta:
                    rows.append({'label': meta[c]['label'], 'brand_id': meta[c]['brand_id'], 's': (sum(lossf[y]['loss'][c]) - sum(lossf[x]['loss'][c])) / len(lossf[x]['loss'][c])})
            P = [r['s'] for r in rows if r['label'] == 'performer']; N = [r['s'] for r in rows if r['label'] != 'performer']
            ci = brand_bootstrap(rows, 's')
            L.append(f"| {x} vs {y} | **{auc(P, N):.3f}** | {ci[0]:.3f} to {ci[1]:.3f} | {sum(P) / len(P):.5f} | {sum(N) / len(N):.5f} | {len(rows)} |")
            json.dump({'A': x, 'B': y, 'auc': round(auc(P, N), 4), 'ci95': ci, 'n': len(rows)}, open(out / f'contrast_{x}_vs_{y}.json', 'w'), indent=1)
    fc = out / 'function_cosine.json'
    if fc.exists():
        L += ['', '## Function-space cosine (do the two LoRAs change the output the same way?)', '',
              'cos(v_A - v_ref, v_B - v_ref) on the loss tokens, same x_t, t, first-frame condition and caption, 2 draws on each of 24 held-out clips. '
              'Weight-space cosine of round-1 P and N was 0.01. slope = (u_A . u_B) / |u_B|^2; resid = |u_A - c u_B| / |u_A|.', '',
              '| pair | ref | cos mean | median | min / max | slope | resid c=0.5 | resid c=1 | n |', '|---|---|---|---|---|---|---|---|---|']
        for k, r in json.load(open(fc)).items():
            L.append(f"| {k} | {Path(r['ref']).stem if r['ref'].startswith('/') else r['ref']} | **{r['cos_mean']:.3f}** | {r['cos_median']:.3f} | {r['cos_min']:.3f} / {r['cos_max']:.3f} | {r['slope_mean']:.3f} | {r['resid_A_minus_halfB_mean']:.3f} | {r['resid_A_minus_B_mean']:.3f} | {r['n']} |")
    (out / 'README.md').write_text('\n'.join(L) + '\n')
    print('\n'.join(L), flush=True)


def load_meta(path):
    m = {}
    for line in open(path):
        if line.strip():
            r = json.loads(line); m[r['id']] = r
    return m


# ---------------- losses (GPU) ----------------
def parse_spec(s):
    name, rest = s.split('=', 1)
    scale = 1.0
    if ':' in rest and rest.rsplit(':', 1)[1].lstrip('-').replace('.', '', 1).isdigit():
        rest, sc = rest.rsplit(':', 1); scale = float(sc)
    return name, {'path': rest, 'scale': scale}


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--config'); ap.add_argument('--meta', required=True); ap.add_argument('--out', required=True)
    ap.add_argument('--loras', nargs='*', default=[]); ap.add_argument('--k', type=int, default=4); ap.add_argument('--seed', type=int, default=1234)
    ap.add_argument('--queue'); ap.add_argument('--until'); ap.add_argument('--report', action='store_true'); ap.add_argument('--limit', type=int, default=0)
    a = ap.parse_args()
    meta = load_meta(a.meta); out = Path(a.out); (out / 'losses').mkdir(parents=True, exist_ok=True)
    if a.report: return report(out, meta)

    import torch, yaml
    import torch.nn.functional as F
    from safetensors.torch import load_file
    from torch.utils.data import default_collate
    from ltx_trainer.config import LtxTrainerConfig
    from ltx_trainer.training_strategies import get_training_strategy

    cfg = LtxTrainerConfig.from_dict(yaml.safe_load(open(a.config)))
    strategy = get_training_strategy(cfg.training_strategy)
    strategy._setup_lora = lambda t: t             # plain base transformer; LoRAs come as hooks below
    t0 = time.time()
    models = strategy.build_models()
    tr = models.models['transformer'].to('cuda').eval()
    models.models['transformer'] = tr
    print(f'[pref] model loaded in {time.time() - t0:.0f}s, {torch.cuda.memory_allocated() / 2**30:.1f} GB', flush=True)
    ds = strategy.build_dataloader(1).dataset
    files = ds.sample_files[next(iter(ds.sample_files))]
    idx = {}
    for i, f in enumerate(files):
        cid = Path(f).stem
        if cid in meta: idx[cid] = i
    ids = sorted(idx)
    if a.limit: ids = ids[:a.limit]
    print(f'[pref] {len(ids)} held-out clips with latents ({len(files)} preprocessed, {len(meta)} in meta)', flush=True)
    samples = {cid: ds[idx[cid]] for cid in ids}

    def to_dev(x):
        if isinstance(x, dict): return {k: to_dev(v) for k, v in x.items()}
        if torch.is_tensor(x): return x.to('cuda', non_blocking=True)
        return x

    def seed_of(cid):
        h = 0
        for ch in cid: h = (h * 131 + ord(ch)) % 2_147_483_647
        return (h + a.seed * 7919) % 2_147_483_647

    @torch.no_grad()
    def losses_for(cid):
        batch = to_dev(default_collate([samples[cid]] * a.k))
        torch.manual_seed(seed_of(cid))
        with torch.autocast('cuda', dtype=torch.bfloat16):
            strategy._ensure_reference_scale_factors(batch)
            strategy._apply_context_connectors(batch['conditions'], models)
            mi = strategy._prepare_training_inputs(batch)
            vp, ap_ = tr(video=mi.video, audio=mi.audio, perturbations=None)
            loss = strategy._combine_modality_losses(vp.float(), None if ap_ is None else ap_.float(), mi)
        return [float(x) for x in loss], [round(float(x), 4) for x in mi.video.sigma]

    hooks = []
    def attach(path, scale):
        w = load_file(path, device='cuda')
        n = 0
        for k in w:
            if not k.endswith('lora_A.weight'): continue
            mod_name = k[len('diffusion_model.'):] if k.startswith('diffusion_model.') else k
            mod_name = mod_name[:-len('.lora_A.weight')]
            A = w[k].to(torch.bfloat16); B = w[k.replace('lora_A.weight', 'lora_B.weight')].to(torch.bfloat16)
            mod = tr.get_submodule(mod_name)
            def hook(m, inp, outp, A=A, B=B):
                return outp + scale * F.linear(F.linear(inp[0].to(A.dtype), A), B).to(outp.dtype)
            hooks.append(mod.register_forward_hook(hook)); n += 1
        return n

    def detach():
        for h in hooks: h.remove()
        hooks.clear()

    @torch.no_grad()
    def velocity(cid, path, scale=1.0, k=2):
        """Model output (velocity) on the loss tokens of the first k fixed draws of this clip, with one LoRA (or none) attached."""
        if path: attach(path, scale)
        try:
            batch = to_dev(default_collate([samples[cid]] * a.k))
            torch.manual_seed(seed_of(cid))
            with torch.autocast('cuda', dtype=torch.bfloat16):
                strategy._ensure_reference_scale_factors(batch)
                strategy._apply_context_connectors(batch['conditions'], models)
                mi = strategy._prepare_training_inputs(batch)
                vp, _ = tr(video=mi.video, audio=mi.audio, perturbations=None)
            m = mi.video_loss_mask[:k, -vp.shape[1]:]
            return [vp[i][m[i]].float().flatten().cpu() for i in range(k)]
        finally:
            detach()

    def cosine(name, A, B, ref, nclips=24):
        """Function-space cosine: cos(v_A - v_ref, v_B - v_ref) per (clip, draw), same x_t, t and caption; ref = base when None."""
        t1 = time.time(); rows = []
        pick = sorted(ids, key=seed_of)[:nclips]
        for cid in pick:
            vr = velocity(cid, ref) if ref else velocity(cid, None)
            va = velocity(cid, A); vb = velocity(cid, B)
            for i in range(len(vr)):
                ua, ub = va[i] - vr[i], vb[i] - vr[i]
                c = float(torch.dot(ua, ub) / (ua.norm() * ub.norm() + 1e-12))
                slope = float(torch.dot(ua, ub) / (ub.norm() ** 2 + 1e-12))
                rows.append({'id': cid, 'label': meta[cid]['label'], 'draw': i, 'cos': round(c, 4), 'slope_A_on_B': round(slope, 4),
                             'norm_A': round(float(ua.norm()), 3), 'norm_B': round(float(ub.norm()), 3), 'norm_ref': round(float(vr[i].norm()), 1),
                             'resid_A_minus_halfB': round(float((ua - 0.5 * ub).norm() / (ua.norm() + 1e-12)), 4),
                             'resid_A_minus_B': round(float((ua - ub).norm() / (ua.norm() + 1e-12)), 4)})
        cs = sorted(r['cos'] for r in rows); mean = lambda xs: round(sum(xs) / len(xs), 4)
        res = {'name': name, 'A': A, 'B': B, 'ref': ref or 'base (LoRA off)', 'clips': len(pick), 'draws_per_clip': 2, 'n': len(rows),
               'cos_mean': mean(cs), 'cos_median': cs[len(cs) // 2], 'cos_min': cs[0], 'cos_max': cs[-1],
               'slope_mean': mean([r['slope_A_on_B'] for r in rows]), 'resid_A_minus_halfB_mean': mean([r['resid_A_minus_halfB'] for r in rows]),
               'resid_A_minus_B_mean': mean([r['resid_A_minus_B'] for r in rows]), 'norm_A_mean': mean([r['norm_A'] for r in rows]), 'norm_B_mean': mean([r['norm_B'] for r in rows]),
               'seconds': round(time.time() - t1, 1), 'rows': rows}
        fc = out / 'function_cosine.json'
        allr = json.load(open(fc)) if fc.exists() else {}
        allr[name] = res; json.dump(allr, open(fc, 'w'), indent=1)
        print(f"[pref] cosine {name}: mean {res['cos_mean']} median {res['cos_median']} slope {res['slope_mean']} in {res['seconds']}s", flush=True)

    def run(name, spec):
        t1 = time.time(); res = {'name': name, 'k': a.k, 'seed': a.seed, 'loss': {}, 'sigma': {}}
        if spec: res.update(path=spec['path'], scale=spec['scale']); res['layers'] = attach(spec['path'], spec['scale'])
        try:
            for j, cid in enumerate(ids):
                res['loss'][cid], res['sigma'][cid] = losses_for(cid)
                if j % 20 == 0: print(f'[pref] {name} {j}/{len(ids)} {time.time() - t1:.0f}s', flush=True)
        finally:
            detach()
        res['seconds'] = round(time.time() - t1, 1)
        json.dump(res, open(out / 'losses' / f'{name}.json', 'w'))
        print(f'[pref] {name} done in {res["seconds"]}s', flush=True)

    bp = out / 'losses' / 'base.json'
    if bp.exists():
        b = json.load(open(bp))
        if b.get('k') != a.k or b.get('seed') != a.seed or set(b['loss']) != set(ids): bp.unlink()
    if not bp.exists(): run('base', None)

    specs_path = out / 'specs.json'
    specs = json.load(open(specs_path)) if specs_path.exists() else {}
    def todo_from(lines):
        return [parse_spec(s.strip()) for s in lines if s.strip() and not s.strip().startswith('#')]
    pending = todo_from(a.loras)
    done = set()
    def ready(name, spec):
        paths = [p for p in spec['path'].split('|') if p] if name.startswith('cos:') else [spec['path']]
        return all(os.path.exists(p) for p in paths)
    while True:
        if a.queue and os.path.exists(a.queue):   # the queue file's order is the priority, re-read every time
            q = [x for x in todo_from(open(a.queue).read().splitlines()) if x[0] not in done]
            pending = q + [p for p in pending if p[0] not in [x[0] for x in q]]
        pending = [p for p in pending if p[0] not in done]
        go = [p for p in pending if ready(*p)]          # weights not there yet: wait for them, keep their place
        if not go:
            if not a.queue or (a.until and time.strftime('%Y-%m-%dT%H:%M', time.gmtime()) >= a.until): break
            time.sleep(20); continue
        name, spec = go[0]
        if name.startswith('cos:'):
            A, B, ref = (spec['path'].split('|') + ['', ''])[:3]
            cosine(name[4:], A, B, ref or None); done.add(name); report(out, meta); continue
        lf = out / 'losses' / f'{name}.json'
        if lf.exists():
            old = json.load(open(lf))
            if old.get('k') == a.k and old.get('seed') == a.seed and old.get('path') == spec['path'] and old.get('scale') == spec['scale'] and os.path.getmtime(lf) > os.path.getmtime(spec['path']):
                done.add(name); continue
        run(name, spec); done.add(name)
        specs[name] = spec; json.dump(specs, open(specs_path, 'w'), indent=1)
        report(out, meta)
    report(out, meta)
    print('[pref] DONE', flush=True)


if __name__ == '__main__':
    main()
