#!/usr/bin/env python
"""Caption critic (round-3 data): from what a small business wrote under its own short video, and how long the video is,
how likely is it one of that account's videos that did far better than its usual?

Data: RUNS/learn/ads-round3/keenable/account-videos.jsonl (label = views against the SAME account's median; rule in its README).
No language model, no pictures: caption words, video length and a few counts. Tested on accounts never seen (5 folds by account).
Two numbers per variant: pooled AUC on unseen accounts, and the mean AUC INSIDE each unseen account (the fair one: it cannot
come from knowing which accounts are big).

  python critic_caption.py --data account-videos.jsonl --out DIR
"""
import argparse, json, os, re, pickle
import numpy as np
from scipy import sparse
from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.linear_model import LogisticRegression
from sklearn.model_selection import GroupKFold
from sklearn.metrics import roc_auc_score
from sklearn.preprocessing import StandardScaler

ap = argparse.ArgumentParser(); ap.add_argument('--data'); ap.add_argument('--out'); a = ap.parse_args(); os.makedirs(a.out, exist_ok=True)
rows = []
for l in open(a.data):
    if '"label":null' in l: continue
    r = json.loads(l)
    if r.get('label') in ('performer', 'non_performer'): rows.append(r)
y = np.array([r['label'] == 'performer' for r in rows], dtype=int); g = np.array([r['advertiser_key'] for r in rows])
def secs(d):
    try:
        p = [int(x) for x in str(d).split(':')]; return p[-1] + 60 * (p[-2] if len(p) > 1 else 0) + 3600 * (p[-3] if len(p) > 2 else 0)
    except Exception: return -1
cap = [(r.get('caption') or '') for r in rows]; dur = np.array([secs(r.get('duration')) for r in rows], dtype=float)
EMO = re.compile('[\U0001F300-\U0001FAFF\u2600-\u27BF]')
num = np.array([[np.log1p(max(d, 0)), float(d < 0), np.log1p(len(c)), c.count('#'), c.count('@'), float('?' in c), float('!' in c), len(EMO.findall(c)), float(len(c.strip()) == 0), float(bool(re.search(r'\d', c)))] for c, d in zip(cap, dur)])
print(json.dumps({'videos': len(rows), 'performer': int(y.sum()), 'non_performer': int(len(y) - y.sum()), 'accounts': int(len(set(g)))}), flush=True)

def fit_pred(tr, te, kind):
    parts_tr, parts_te = [], []
    if kind in ('words', 'all'):
        v = TfidfVectorizer(ngram_range=(1, 2), min_df=20, max_df=0.5, sublinear_tf=True, max_features=200000, token_pattern=r'(?u)#?\\w\\w+'.replace('\\\\', '\\'))
        parts_tr.append(v.fit_transform([cap[i] for i in tr])); parts_te.append(v.transform([cap[i] for i in te]))
    if kind in ('length', 'all'):
        cols = [0, 1] if kind == 'length' else list(range(num.shape[1]))
        s = StandardScaler().fit(num[tr][:, cols]); parts_tr.append(sparse.csr_matrix(s.transform(num[tr][:, cols]))); parts_te.append(sparse.csr_matrix(s.transform(num[te][:, cols])))
    Xtr, Xte = sparse.hstack(parts_tr).tocsr(), sparse.hstack(parts_te).tocsr()
    return LogisticRegression(C=0.3, class_weight='balanced', max_iter=300, solver='liblinear').fit(Xtr, y[tr]).predict_proba(Xte)[:, 1]

def within(p, idx_by_acc, accs):
    out = []
    for k in accs:
        i = idx_by_acc[k]; yy = y[i]
        if 0 < yy.sum() < len(yy): out.append(roc_auc_score(yy, p[i]))
    return np.array(out)

idx_by_acc = {}
for i, k in enumerate(g): idx_by_acc.setdefault(k, []).append(i)
idx_by_acc = {k: np.array(v) for k, v in idx_by_acc.items()}; accs = np.array(sorted(idx_by_acc))
res = {'data': a.data, 'videos': len(rows), 'performer': int(y.sum()), 'non_performer': int(len(y) - y.sum()), 'accounts': int(len(accs)), 'label': 'views against the same account median (performer >= max(3 x median, 10,000); non-performer <= median / 3; videos older than 14 days)', 'variants': {}}
oofs = {}
for kind in ('length', 'words', 'all'):
    oof = np.zeros(len(y))
    for tr, te in GroupKFold(5).split(cap, y, g): oof[te] = fit_pred(tr, te, kind)
    oofs[kind] = oof; w = within(oof, idx_by_acc, accs)
    rng = np.random.default_rng(0); bs_p, bs_w = [], []
    both = [k for k in accs if 0 < y[idx_by_acc[k]].sum() < len(idx_by_acc[k])]
    wmap = dict(zip(both, w))
    for _ in range(200):
        s = rng.choice(accs, len(accs)); ii = np.concatenate([idx_by_acc[k] for k in s]); bs_p.append(roc_auc_score(y[ii], oof[ii])); bs_w.append(np.mean([wmap[k] for k in s if k in wmap]))
    res['variants'][kind] = {'auc_pooled_unseen_accounts': round(float(roc_auc_score(y, oof)), 4), 'pooled_ci90': [round(float(np.percentile(bs_p, 5)), 4), round(float(np.percentile(bs_p, 95)), 4)],
                             'auc_within_account_mean': round(float(w.mean()), 4), 'within_ci90': [round(float(np.percentile(bs_w, 5)), 4), round(float(np.percentile(bs_w, 95)), 4)], 'accounts_with_both': int(len(w)), 'share_of_accounts_above_half': round(float((w > 0.5).mean()), 3)}
    print(kind, json.dumps(res['variants'][kind]), flush=True)
# plain description of the data: performer share by video length (labelled videos only)
b = [(0, 8), (8, 15), (15, 30), (30, 60), (60, 180), (180, 1e9)]
res['performer_share_by_seconds'] = [{'from': lo, 'to': (hi if hi < 1e9 else None), 'videos': int(((dur >= lo) & (dur < hi)).sum()), 'performer_share': round(float(y[(dur >= lo) & (dur < hi)].mean()), 3)} for lo, hi in b if ((dur >= lo) & (dur < hi)).sum() > 0]
res['performer_share_all'] = round(float(y.mean()), 3)
# words that lean each way, from a fit on everything (a description of this data, not a law)
v = TfidfVectorizer(ngram_range=(1, 2), min_df=20, max_df=0.5, sublinear_tf=True, max_features=200000); X = v.fit_transform(cap); lr = LogisticRegression(C=0.3, class_weight='balanced', max_iter=300, solver='liblinear').fit(X, y)
names = np.array(v.get_feature_names_out()); o = np.argsort(lr.coef_[0]); res['words_leaning_performer'] = [str(x) for x in names[o[-40:]][::-1]]; res['words_leaning_non_performer'] = [str(x) for x in names[o[:40]]]
json.dump(res, open(a.out + '/critic_caption.json', 'w'), indent=1); pickle.dump({'vec': v, 'lr': lr}, open(a.out + '/critic_caption.pkl', 'wb'))
print('done', flush=True)
