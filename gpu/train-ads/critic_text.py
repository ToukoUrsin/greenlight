#!/usr/bin/env python
"""Text critic: from the DESCRIPTION of a shot alone, how likely is it a shot of an ad that performed?

Why: critic2.py showed the outcome signal is in what a shot shows, not in how it moves, and a clip generated from the description of
a performer's shot scores like the real one. So the place to use the signal is before generation: when the director chooses and
writes shots. Fitted only on real outcomes (signal.jsonl: Ad Library run time, TikTok views against the account median); the
descriptions were written by a vision model that never saw the label. No language model scores anything here.

Two feature sets, each a logistic regression tested on brands it never saw (5 folds by brand, intervals by resampling brands):
  clip   CLIP ViT-L/14 text embedding, mean over the sentences of the description
  words  TF-IDF of words and word pairs (also gives the words that lean each way: a description of the data, not a law)

  python critic_text.py fit   --signal signal.jsonl --out DIR [--exclude-heldout]      # critic_text.pkl, critic_text.json
  python critic_text.py score --critic DIR/critic_text.pkl --jobs jobs.jsonl --out scores.json     # jobs: {id, prompt}
"""
import argparse, json, os, pickle, re
import numpy as np, torch

def sentences(t): return [s.strip() for s in re.split(r'(?<=[.!?])\s+', t) if len(s.strip()) > 3][:12] or [t[:300]]
STRIP = re.compile(r'^(High|Low)-performing ad shot\. ')

@torch.no_grad()
def clip_text(texts):
    import open_clip
    m, _, _ = open_clip.create_model_and_transforms('ViT-L-14-quickgelu', pretrained='openai'); m = m.eval().cuda().half(); tok = open_clip.get_tokenizer('ViT-L-14-quickgelu')
    out = []
    for t in texts:
        e = m.encode_text(tok(sentences(t)).cuda()).float(); e = e / e.norm(dim=-1, keepdim=True)
        v = e.mean(0); out.append((v / v.norm()).cpu().numpy())
    return np.stack(out)

ap = argparse.ArgumentParser(); ap.add_argument('cmd'); ap.add_argument('--signal'); ap.add_argument('--out'); ap.add_argument('--critic'); ap.add_argument('--jobs'); ap.add_argument('--exclude-heldout', action='store_true')
a = ap.parse_args()
from sklearn.linear_model import LogisticRegression
from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.pipeline import make_pipeline
if a.cmd == 'fit':
    from sklearn.model_selection import GroupKFold
    from sklearn.metrics import roc_auc_score
    rows = [json.loads(l) for l in open(a.signal) if l.strip()]
    rows = [r for r in rows if r.get('usable') and r.get('label') and r.get('caption') and not (a.exclude_heldout and r.get('heldout'))]
    T = [STRIP.sub('', r['caption']) for r in rows]; y = np.array([1 if r['label'] == 'performer' else 0 for r in rows]); g = np.array([r['brand_id'] for r in rows])
    Xc = clip_text(T)
    mk = {'clip': lambda: LogisticRegression(C=0.5, class_weight='balanced', max_iter=3000),
          'words': lambda: make_pipeline(TfidfVectorizer(ngram_range=(1, 2), min_df=5, max_df=0.6, sublinear_tf=True, stop_words='english'), LogisticRegression(C=0.3, class_weight='balanced', max_iter=3000))}
    data = {'clip': Xc, 'words': np.array(T, dtype=object)}
    rng = np.random.default_rng(0); brands = np.array(sorted(set(g))); bidx = {b: np.where(g == b)[0] for b in brands}
    info = {'excludes_heldout_brands': bool(a.exclude_heldout), 'clips': int(len(y)), 'performer': int(y.sum()), 'non_performer': int(len(y) - y.sum()), 'brands': int(len(brands)), 'variants': {}}; clfs = {}; oofs = {}
    def auc_ci(oof):
        boot = []
        for _ in range(500):
            i = np.concatenate([bidx[b] for b in rng.choice(brands, len(brands))])
            if 0 < y[i].sum() < len(i): boot.append(roc_auc_score(y[i], oof[i]))
        return {'auc_brand_heldout': round(float(roc_auc_score(y, oof)), 3), 'auc_ci90_brand_bootstrap': [round(float(np.percentile(boot, 5)), 3), round(float(np.percentile(boot, 95)), 3)], 'mean_score_performer': round(float(oof[y == 1].mean()), 3), 'mean_score_non_performer': round(float(oof[y == 0].mean()), 3)}
    for k in mk:
        X = data[k]; oof = np.zeros(len(y))
        for tr, te in GroupKFold(5).split(X, y, g): oof[te] = mk[k]().fit(X[tr], y[tr]).predict_proba(X[te])[:, 1]
        info['variants'][k] = auc_ci(oof); clfs[k] = mk[k]().fit(X, y); oofs[k] = oof; print(k, json.dumps(info['variants'][k]), flush=True)
    both = (oofs['clip'] + oofs['words']) / 2; info['variants']['both'] = auc_ci(both); print('both', json.dumps(info['variants']['both']), flush=True)
    use = max(info['variants'], key=lambda k: info['variants'][k]['auc_brand_heldout']); info['uses'] = use; info.update({k: info['variants'][use][k] for k in ('auc_brand_heldout', 'auc_ci90_brand_bootstrap')})
    vec, lr = clfs['words'].named_steps['tfidfvectorizer'], clfs['words'].named_steps['logisticregression']; names = np.array(vec.get_feature_names_out()); o = np.argsort(lr.coef_[0])
    info['words_leaning_performer'] = [str(w) for w in names[o[-40:]][::-1]]; info['words_leaning_non_performer'] = [str(w) for w in names[o[:40]]]
    os.makedirs(a.out, exist_ok=True); pickle.dump({'clfs': clfs, 'use': use}, open(f'{a.out}/critic_text.pkl', 'wb')); json.dump(info, open(f'{a.out}/critic_text.json', 'w'), indent=1)
    json.dump([{'id': r['id'], 'label': r['label'], 'clip': round(float(oofs['clip'][i]), 4), 'words': round(float(oofs['words'][i]), 4)} for i, r in enumerate(rows)], open(f'{a.out}/critic_text_oof.json', 'w'))
    print(json.dumps(info)[:3000])
else:
    C = pickle.load(open(a.critic, 'rb')); jobs = [json.loads(l) for l in open(a.jobs) if l.strip()]; T = [STRIP.sub('', j['prompt']) for j in jobs]
    pc = C['clfs']['clip'].predict_proba(clip_text(T))[:, 1]; pw = C['clfs']['words'].predict_proba(np.array(T, dtype=object))[:, 1]
    res = {j['id']: {'p_clip': round(float(pc[i]), 4), 'p_words': round(float(pw[i]), 4), 'p': round(float({'clip': pc[i], 'words': pw[i], 'both': (pc[i] + pw[i]) / 2}[C['use']]), 4)} for i, j in enumerate(jobs)}
    json.dump(res, open(a.out, 'w'), indent=1); print(json.dumps({'n': len(res), 'uses': C['use'], 'mean_p': round(float(np.mean([r['p'] for r in res.values()])), 4)}))
