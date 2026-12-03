#!/usr/bin/env python
"""The critic: does a clip look like the ads that ran long, or like the ads that were stopped?

Trained on the real ads themselves: CLIP ViT-L/14 embeddings of 4 frames per clip (mean), logistic regression,
performer against non-performer. Honest test: 5-fold cross-validation where a brand is never on both sides, AUC reported.
An AUC near 0.5 means the look of a single shot does not separate the two, and the critic then says so in critic.json.

  python critic.py fit   --signal signal.jsonl --out /workspace/data/ads-round1/critic      # critic.pkl, critic.json
  python critic.py score --critic DIR/critic.pkl --dir CLIPS_DIR --out critic.json          # per mp4: p, fidelity, motion (no language model)
"""
import argparse, glob, json, os, pickle, subprocess, sys, tempfile
import numpy as np, torch

def load_model():
    import open_clip
    m, _, pre = open_clip.create_model_and_transforms('ViT-L-14-quickgelu', pretrained='openai')
    return m.eval().cuda().half(), pre

def frames(path, n=4):
    from PIL import Image
    d = tempfile.mkdtemp()
    nf = int(subprocess.run(['ffprobe', '-v', 'error', '-count_packets', '-select_streams', 'v:0', '-show_entries', 'stream=nb_read_packets', '-of', 'csv=p=0', path], capture_output=True, text=True).stdout.strip() or 49)
    idx = [round(i * (nf - 1) / (n - 1)) for i in range(n)]
    sel = '+'.join(f'eq(n\\,{i})' for i in idx)
    subprocess.run(['ffmpeg', '-v', 'error', '-y', '-i', path, '-vf', f"select='{sel}',scale=-2:448", '-vsync', '0', '-q:v', '3', f'{d}/%d.jpg'], check=False)
    return [Image.open(f).convert('RGB') for f in sorted(glob.glob(f'{d}/*.jpg'))]

@torch.no_grad()
def embed_frames(fr, model, pre):
    x = torch.stack([pre(f) for f in fr]).cuda().half()
    e = model.encode_image(x).float()
    return (e / e.norm(dim=-1, keepdim=True)).cpu().numpy()

def embed(paths, model, pre):
    out = []
    for i, p in enumerate(paths):
        fr = frames(p)
        out.append(embed_frames(fr, model, pre).mean(0) if fr else None)
        if i % 100 == 99: print(f'[critic] embedded {i + 1}/{len(paths)}', flush=True)
    return out

ap = argparse.ArgumentParser(); ap.add_argument('cmd'); ap.add_argument('--signal'); ap.add_argument('--out'); ap.add_argument('--critic'); ap.add_argument('--dir')
a = ap.parse_args()
model, pre = load_model()
if a.cmd == 'fit':
    from sklearn.linear_model import LogisticRegression
    from sklearn.model_selection import GroupKFold
    from sklearn.metrics import roc_auc_score
    rows = [json.loads(l) for l in open(a.signal) if l.strip()]
    rows = [r for r in rows if r.get('usable') and r.get('label') and os.path.exists(r['clip'])]
    E = embed([r['clip'] for r in rows], model, pre)
    keep = [i for i, e in enumerate(E) if e is not None]
    X = np.stack([E[i] for i in keep]); y = np.array([1 if rows[i]['label'] == 'performer' else 0 for i in keep]); g = np.array([rows[i]['brand_id'] for i in keep])
    oof = np.zeros(len(y)); folds = min(5, len(set(g[y == 0])))
    for tr, te in GroupKFold(folds).split(X, y, g):
        oof[te] = LogisticRegression(C=0.5, class_weight='balanced', max_iter=2000).fit(X[tr], y[tr]).predict_proba(X[te])[:, 1]
    auc = float(roc_auc_score(y, oof))
    rng = np.random.default_rng(0); boot = []
    for _ in range(500):
        i = rng.integers(0, len(y), len(y))
        if 0 < y[i].sum() < len(i): boot.append(roc_auc_score(y[i], oof[i]))
    clf = LogisticRegression(C=0.5, class_weight='balanced', max_iter=2000).fit(X, y)
    os.makedirs(a.out, exist_ok=True)
    pickle.dump(clf, open(f'{a.out}/critic.pkl', 'wb'))
    info = {'clips': int(len(y)), 'performer': int(y.sum()), 'non_performer': int(len(y) - y.sum()), 'brands': int(len(set(g))), 'folds': folds, 'auc_brand_heldout': round(auc, 3), 'auc_ci90': [round(float(np.percentile(boot, 5)), 3), round(float(np.percentile(boot, 95)), 3)],
            'mean_score_performer': round(float(oof[y == 1].mean()), 3), 'mean_score_non_performer': round(float(oof[y == 0].mean()), 3), 'embedding': 'open_clip ViT-L-14 openai, 4 frames mean', 'model': 'logistic regression, balanced'}
    json.dump(info, open(f'{a.out}/critic.json', 'w'), indent=1)
    json.dump([{'id': rows[i]['id'], 'label': rows[i]['label'], 'oof': round(float(oof[k]), 4)} for k, i in enumerate(keep)], open(f'{a.out}/critic_oof.json', 'w'))
    print(json.dumps(info))
else:
    # Scores for generated clips, none of them from a language model:
    #   p         P(performer) by the critic, which was fitted only on real ads and how they actually did
    #   fidelity  CLIP similarity of the clip's frames to the input photo (<dir>/_first/<id>.jpg): the product stays the product
    #   motion    mean change between sampled frames (0 = frozen)
    from PIL import Image
    clf = pickle.load(open(a.critic, 'rb'))
    files = sorted(f for f in glob.glob(a.dir + '/*.mp4') if '.tmp.' not in f)
    res = {}
    for f in files:
        fr = frames(f, 6)
        if len(fr) < 2: continue
        E = embed_frames(fr, model, pre); cid = os.path.basename(f)[:-4]; ref = f'{a.dir}/_first/{cid}.jpg'
        g = [np.asarray(x.convert('L').resize((88, 160)), dtype='float32') / 255 for x in fr]
        row = {'p': round(float(clf.predict_proba(E.mean(0)[None])[0, 1]), 4), 'motion': round(float(np.mean([np.abs(g[i + 1] - g[i]).mean() for i in range(len(g) - 1)])), 4)}
        if os.path.exists(ref): row['fidelity'] = round(float((E @ embed_frames([Image.open(ref).convert('RGB')], model, pre)[0]).mean()), 4)
        res[cid] = row
    json.dump(res, open(a.out, 'w'), indent=1)
    print(json.dumps({'clips': len(res), 'p': round(float(np.mean([r['p'] for r in res.values()])), 4), 'fidelity': round(float(np.mean([r.get('fidelity', 0) for r in res.values()])), 4), 'motion': round(float(np.mean([r['motion'] for r in res.values()])), 4), 'out': a.out}))
