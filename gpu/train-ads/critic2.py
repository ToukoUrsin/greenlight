#!/usr/bin/env python
"""Critic v3: the same idea as critic.py (fitted only on real ads and how they actually did, no language model), but it also
looks at what MOVES. Why: our model animates a given product photo, so the first frame is fixed and a LoRA can only change the
motion, the camera and the light over time. critic.py averages CLIP embeddings of frames, which mostly describes the photo.

Per clip, 8 frames:
  static   mean CLIP ViT-L/14 embedding (what critic.py uses)
  dyn      CLIP change over time (last - first, mean of frame - first, spread across frames) and plain motion numbers
           (frame change per interval, early against late, centre against edge, brightness and contrast drift, CLIP similarity first/last)
Three logistic regressions (static, dyn, all), each tested by 5-fold cross-validation where a brand is never on both sides.
The gate uses the one named in critic.json "gate_uses": the variant with the highest AUC on unseen brands, chosen here, before any
generated clip is scored.

  python critic2.py fit   --signal signal.jsonl --out DIR           # critic2.pkl, critic.json (overwrites critic.json in DIR), feats.npz
  python critic2.py score --critic DIR/critic2.pkl --dir CLIPS --out critic.json     # per mp4: p (gate variant), p_static, p_dyn, p_all, fidelity, motion
"""
import argparse, glob, json, os, pickle, subprocess, tempfile
import numpy as np, torch

N = 8
def load_model():
    import open_clip
    m, _, pre = open_clip.create_model_and_transforms('ViT-L-14-quickgelu', pretrained='openai')
    return m.eval().cuda().half(), pre

def frames(path, n=N):
    from PIL import Image
    d = tempfile.mkdtemp()
    nf = int(subprocess.run(['ffprobe', '-v', 'error', '-count_packets', '-select_streams', 'v:0', '-show_entries', 'stream=nb_read_packets', '-of', 'csv=p=0', path], capture_output=True, text=True).stdout.strip() or 49)
    idx = sorted(set(round(i * (nf - 1) / (n - 1)) for i in range(n)))
    sel = '+'.join(f'eq(n\\,{i})' for i in idx)
    subprocess.run(['ffmpeg', '-v', 'error', '-y', '-i', path, '-vf', f"select='{sel}',scale=-2:448", '-vsync', '0', '-q:v', '3', f'{d}/%02d.jpg'], check=False)
    fr = [Image.open(f).convert('RGB') for f in sorted(glob.glob(f'{d}/*.jpg'))]
    subprocess.run(['rm', '-rf', d])
    return fr

@torch.no_grad()
def embed_frames(fr, model, pre):
    x = torch.stack([pre(f) for f in fr]).cuda().half()
    e = model.encode_image(x).float()
    return (e / e.norm(dim=-1, keepdim=True)).cpu().numpy()

def feats(path, model, pre):
    fr = frames(path)
    if len(fr) < N: return None
    E = embed_frames(fr, model, pre)
    g = [np.asarray(x.convert('L').resize((88, 160)), dtype='float32') / 255 for x in fr]
    d = [np.abs(g[i + 1] - g[i]) for i in range(N - 1)]
    m = np.array([x.mean() for x in d]); cen = np.mean([x[40:120, 22:66].mean() for x in d]); edge = (np.sum([x.sum() for x in d]) - np.sum([x[40:120, 22:66].sum() for x in d])) / ((160 * 88 - 80 * 44) * (N - 1))
    stats = np.concatenate([m, [m.mean(), m.max(), m.std(), m[:3].mean() - m[-3:].mean(), cen, edge, cen / (edge + 1e-4), np.abs(g[-1] - g[0]).mean(),
                                g[-1].mean() - g[0].mean(), g[-1].std() - g[0].std(), float(E[0] @ E[-1]), float(np.mean([E[i] @ E[i + 1] for i in range(N - 1)])), float(np.min(E @ E[0]))]])
    return {'static': E.mean(0), 'dyn': np.concatenate([E[-1] - E[0], (E[1:] - E[0]).mean(0), E.std(0)]), 'stats': stats.astype('float32'), 'E': E, 'motion': float(m.mean())}

def X_of(F, kind):
    if kind == 'static': return np.stack([f['static'] for f in F])
    dyn = np.concatenate([np.stack([f['dyn'] for f in F]), np.stack([f['stats'] for f in F])], 1)
    return dyn if kind == 'dyn' else np.concatenate([np.stack([f['static'] for f in F]), dyn], 1)

def make(kind):
    from sklearn.linear_model import LogisticRegression
    from sklearn.pipeline import make_pipeline
    from sklearn.preprocessing import StandardScaler
    if kind == 'static': return LogisticRegression(C=0.5, class_weight='balanced', max_iter=3000)
    return make_pipeline(StandardScaler(), LogisticRegression(C=0.002 if kind == 'dyn' else 0.001, class_weight='balanced', max_iter=3000))

ap = argparse.ArgumentParser(); ap.add_argument('cmd'); ap.add_argument('--signal'); ap.add_argument('--out'); ap.add_argument('--critic'); ap.add_argument('--dir'); ap.add_argument('--exclude-heldout', action='store_true'); ap.add_argument('--feats')
a = ap.parse_args()
model, pre = load_model()
if a.cmd == 'fit':
    from sklearn.model_selection import GroupKFold
    from sklearn.metrics import roc_auc_score
    rows = [json.loads(l) for l in open(a.signal) if l.strip()]
    rows = [r for r in rows if r.get('usable') and r.get('label') and os.path.exists(r['clip'])]
    # --exclude-heldout: the brands held out of every training set are also kept from the critic, so clips generated from their
    # descriptions are scored by a critic that never saw those brands
    if a.exclude_heldout: rows = [r for r in rows if not r.get('heldout')]
    cache = pickle.load(open(a.feats, 'rb')) if a.feats and os.path.exists(a.feats) else {}
    F = []
    for i, r in enumerate(rows):
        if r['id'] not in cache: cache[r['id']] = feats(r['clip'], model, pre)
        F.append(cache[r['id']])
        if i % 100 == 99: print(f'[critic2] {i + 1}/{len(rows)}', flush=True)
    if a.feats: pickle.dump(cache, open(a.feats, 'wb'))
    keep = [i for i, f in enumerate(F) if f is not None]; F = [F[i] for i in keep]
    y = np.array([1 if rows[i]['label'] == 'performer' else 0 for i in keep]); g = np.array([rows[i]['brand_id'] for i in keep])
    os.makedirs(a.out, exist_ok=True)
    info = {'excludes_heldout_brands': bool(a.exclude_heldout), 'clips': int(len(y)), 'performer': int(y.sum()), 'non_performer': int(len(y) - y.sum()), 'brands': int(len(set(g))), 'folds': 5, 'frames': N, 'variants': {}}
    clfs, oofs = {}, {}
    rng = np.random.default_rng(0); brands = np.array(sorted(set(g))); bidx = {b: np.where(g == b)[0] for b in brands}
    for kind in ['static', 'dyn', 'all']:
        X = X_of(F, kind); oof = np.zeros(len(y))
        for tr, te in GroupKFold(5).split(X, y, g): oof[te] = make(kind).fit(X[tr], y[tr]).predict_proba(X[te])[:, 1]
        boot = []
        for _ in range(500):   # brands resampled, not clips: clips of one brand are not independent
            i = np.concatenate([bidx[b] for b in rng.choice(brands, len(brands))])
            if 0 < y[i].sum() < len(i): boot.append(roc_auc_score(y[i], oof[i]))
        info['variants'][kind] = {'auc_brand_heldout': round(float(roc_auc_score(y, oof)), 3), 'auc_ci90_brand_bootstrap': [round(float(np.percentile(boot, 5)), 3), round(float(np.percentile(boot, 95)), 3)],
                                  'mean_score_performer': round(float(oof[y == 1].mean()), 3), 'mean_score_non_performer': round(float(oof[y == 0].mean()), 3), 'sd_score': round(float(oof.std()), 3), 'features': int(X.shape[1])}
        clfs[kind] = make(kind).fit(X, y); oofs[kind] = oof
        print(kind, json.dumps(info['variants'][kind]), flush=True)
    use = max(info['variants'], key=lambda k: info['variants'][k]['auc_brand_heldout'])
    v = info['variants'][use]
    info.update(gate_uses=use, auc_brand_heldout=v['auc_brand_heldout'], auc_ci90=v['auc_ci90_brand_bootstrap'], mean_score_performer=v['mean_score_performer'], mean_score_non_performer=v['mean_score_non_performer'],
                embedding='open_clip ViT-L-14 openai, 8 frames: mean (static) and change over time plus motion numbers (dyn)', model='logistic regression, balanced; variant with the highest AUC on unseen brands is used by the gate')
    pickle.dump({'clfs': clfs, 'use': use}, open(f'{a.out}/critic2.pkl', 'wb'))
    json.dump(info, open(f'{a.out}/critic.json', 'w'), indent=1)
    json.dump([{'id': rows[i]['id'], 'label': rows[i]['label'], **{k: round(float(oofs[k][j]), 4) for k in oofs}} for j, i in enumerate(keep)], open(f'{a.out}/critic2_oof.json', 'w'))
    print(json.dumps(info))
else:
    from PIL import Image
    C = pickle.load(open(a.critic, 'rb')); clfs, use = C['clfs'], C['use']
    res = {}
    for f in sorted(x for x in glob.glob(a.dir + '/*.mp4') if '.tmp.' not in x):
        ft = feats(f, model, pre)
        if ft is None: continue
        cid = os.path.basename(f)[:-4]; ref = f'{a.dir}/_first/{cid}.jpg'
        row = {f'p_{k}': round(float(clfs[k].predict_proba(X_of([ft], k))[0, 1]), 4) for k in clfs}
        row['p'] = row[f'p_{use}']; row['motion'] = round(ft['motion'], 4)
        if os.path.exists(ref): row['fidelity'] = round(float((ft['E'] @ embed_frames([Image.open(ref).convert('RGB')], model, pre)[0]).mean()), 4)
        res[cid] = row
    json.dump(res, open(a.out, 'w'), indent=1)
    mean = lambda k: round(float(np.mean([r.get(k, 0) for r in res.values()])), 4)
    print(json.dumps({'clips': len(res), 'gate_uses': use, 'p': mean('p'), 'p_static': mean('p_static'), 'p_dyn': mean('p_dyn'), 'p_all': mean('p_all'), 'fidelity': mean('fidelity'), 'motion': mean('motion'), 'out': a.out}))
