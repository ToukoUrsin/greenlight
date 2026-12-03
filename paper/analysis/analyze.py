"""Sections 1-7 of the analysis -> results.json (+ small CSVs the figures read). Run via run_all.py.
nice -n 19 python3 -I analyze.py
"""
import json, os, math, collections, subprocess, glob, time
import sys
import numpy as np
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common import *

T0 = time.time()
res = {'generated_utc': time.strftime('%Y-%m-%d %H:%M UTC', time.gmtime()), 'bootstrap_reps': REPS,
       'method': 'within-brand = brand fixed-effects linear probability model (y = performer) estimated on brands with both labels; '
                 'dP = change in P(performer) per unit (binary: present vs absent; continuous: per 1 SD); 95% CI = percentile brand-cluster bootstrap '
                 '(brands resampled, 2000 reps); p = normal approx with bootstrap SE; q = Benjamini-Hochberg within each family.'}

ads = load_ads()
clips = load_clips()
pix = load_pixel()
byad = collections.defaultdict(list)
for c in clips: byad[c['ad_id']].append(c)

# ---------------- 1. description ----------------
lab = [r for r in ads if r.get('label')]
def med(v): return float(np.median(v)) if len(v) else None
brands_lab = collections.defaultdict(set)
for r in lab: brands_lab[r['page_id']].add(r['label'])
paired = {b for b, s in brands_lab.items() if len(s) == 2}
stopped = [r for r in ads if not r.get('still_running')]
desc = {
    'ads_total': len(ads), 'ads_round1': 6845, 'round1_subset_of_round2': True, 'brands_total': len({r['page_id'] for r in ads}),
    'ads_labelled': len(lab), 'performer': sum(r['label'] == 'performer' for r in lab), 'non_performer': sum(r['label'] == 'non_performer' for r in lab),
    'unlabelled': len(ads) - len(lab), 'dropped_over_1m_likes': sum((r.get('page_like_count') or 0) > 1e6 for r in ads),
    'brands_labelled': len(brands_lab), 'paired_brands': len(paired), 'ads_in_paired_brands': sum(r['page_id'] in paired for r in lab),
    'performer_tierA': sum(r.get('tier') == 'A' for r in lab), 'performer_still_running': sum(r['label'] == 'performer' and r.get('still_running') for r in lab),
    'still_running_all': sum(bool(r.get('still_running')) for r in ads),
    'median_days': {'all': med([r['days_running'] for r in ads]), 'performer': med([r['days_running'] for r in lab if r['label'] == 'performer']),
                    'non_performer': med([r['days_running'] for r in lab if r['label'] == 'non_performer']), 'stopped_ads': med([r['days_running'] for r in stopped])},
    'stopped_ads': len(stopped), 'stopped_within_7d': sum(r['days_running'] <= 7 for r in stopped), 'stopped_8_29d': sum(7 < r['days_running'] < 30 for r in stopped),
    'stopped_30d_plus': sum(r['days_running'] >= 30 for r in stopped),
    'countries': collections.Counter(r.get('country') for r in ads).most_common(), 'segments': collections.Counter(r.get('segment') for r in ads).most_common(),
    'formats': collections.Counter(r.get('display_format') for r in ads).most_common(),
    'formats_labelled': {f: dict(collections.Counter(r['label'] for r in lab if r.get('display_format') == f)) for f in ('VIDEO', 'DCO')},
    'page_likes_median_labelled': med([r.get('page_like_count') or 0 for r in lab]),
    'start_date_median': {l: time.strftime('%Y-%m-%d', time.gmtime(med([r['start_date'] for r in lab if r['label'] == l]))) for l in ('performer', 'non_performer')},
    'clips_meta': len(clips), 'clips_ads': len(byad), 'clips_brands': len({c['page_id'] for c in clips}),
    'clips_by_label': dict(collections.Counter(c['label'] for c in clips)), 'clips_usable': sum(bool(c.get('usable')) for c in clips),
    'clips_usable_by_label': dict(collections.Counter(c['label'] for c in clips if c.get('usable'))),
    'clips_niche': sum(bool(c.get('cap_niche')) for c in clips), 'clips_hook': sum(bool(c['is_hook']) for c in clips),
    'clips_dropped_because': collections.Counter(c.get('dropped_because') for c in clips).most_common(),
    'clips_paired_brand': sum(bool(c.get('paired_brand')) for c in clips),
}
# per-brand performer share (how much of the label is a brand property)
bshare = [np.mean([r['label'] == 'performer' for r in lab if r['page_id'] == b]) for b in list(brands_lab)[:0]]
cnt = collections.defaultdict(lambda: [0, 0])
for r in lab: cnt[r['page_id']][r['label'] == 'performer'] += 1
desc['brand_ads_labelled_median'] = med([a + b for a, b in cnt.values()]); desc['brand_ads_labelled_max'] = int(max(a + b for a, b in cnt.values()))
desc['brands_all_performer'] = sum(1 for a, b in cnt.values() if a == 0); desc['brands_all_non_performer'] = sum(1 for a, b in cnt.values() if b == 0)
res['describe'] = desc
with open(os.path.join(HERE, 'days.csv'), 'w') as f:
    f.write('days_running,still_running,label\n')
    for r in ads: f.write(f"{r['days_running']},{int(bool(r.get('still_running')))},{r.get('label') or ''}\n")

# ---------------- 2/4. ad-level features ----------------
def ad_row(r):
    f = ad_feats(r)
    cs = byad.get(r['ad_id'], [])
    if cs:
        c0 = cs[0]
        f['ad_seconds'] = c0.get('ad_seconds'); f['ad_shots'] = c0.get('ad_shots')
        f['cuts_per_sec'] = (c0['ad_shots'] - 1) / c0['ad_seconds'] if c0.get('ad_seconds') else None
        hk = [c for c in cs if c['is_hook']]
        if hk:
            for k, v in shot_feats(hk[0], pix).items(): f['hook:' + k] = v
    return f
AD_CONT = {'body_chars_log', 'n_platforms', 'ad_seconds', 'ad_shots', 'cuts_per_sec', 'hook:craft', 'hook:shot_seconds'} | {'hook:px_' + k for k in PIX}
rows = []
for r in lab:
    f = ad_row(r)
    niche = any(bool(c.get('cap_niche')) for c in byad.get(r['ad_id'], []))
    rows.append({'y': 1.0 if r['label'] == 'performer' else 0.0, 'g': r['page_id'], 'month': time.strftime('%Y-%m', time.gmtime(r['start_date'])), 'f': f, 'niche': niche, 'fmt': r.get('display_format'),
                 'stopped': not r.get('still_running'), 'has_clip': r['ad_id'] in byad, 'collation': r.get('collation_count') or 1, 'bf': brand_feats(r)})
feat_names = sorted({k for rw in rows for k in rw['f']})

def run_family(rows, names, cont, subsets, min_brands=15, strata=None):
    out = {}
    for sname, filt in subsets.items():
        rs = [rw for rw in rows if filt(rw)]
        st_ = (lambda rw: rw['g']) if strata is None else strata
        fam = {}
        for k in names:
            sub = [rw for rw in rs if rw['f'].get(k) is not None]
            if len(sub) < 30: continue
            y = np.array([rw['y'] for rw in sub]); x = np.array([rw['f'][k] for rw in sub], float); g = np.array([rw['g'] for rw in sub])
            if np.nanstd(x) == 0: continue
            if k in cont:  # winsorise continuous features at the 1st/99th percentile (ratio features such as centre-vs-edge have extreme tails)
                lo_, hi_ = np.percentile(x, [1, 99]); x = np.clip(x, lo_, hi_)
                if np.std(x) == 0: continue
            sd = float(np.std(x)); xs = (x - x.mean()) / sd if k in cont else x
            e = {'continuous': k in cont, 'sd': sd, 'pooled': pooled(y, x, g)}
            sg = np.array([st_(rw) for rw in sub])
            w = within_brand(y, xs, sg, cl=g)
            if w is None or w['n_brands_x_varies'] < min_brands: e['within'] = None
            else:
                e['within'] = w
                w['dmean_native'] = within_brand(y, x, sg, cl=g)['dmean_perf_minus_non']
            fam[k] = e
        ks = [k for k in fam if fam[k]['within']]
        qs = bh([fam[k]['within']['dP_per_unit']['p'] for k in ks])
        for k, q in zip(ks, qs):
            d = fam[k]['within']['dP_per_unit']; d['q'] = q
            d['verdict'] = 'effect' if (q < 0.05 and (d['lo'] > 0 or d['hi'] < 0)) else 'no detectable effect'
        qp = bh([fam[k]['pooled']['diff']['p'] for k in fam])
        for k, q in zip(fam, qp): fam[k]['pooled']['diff']['q'] = q
        out[sname] = fam
        print(sname, len(rs), 'rows', len(ks), 'features within', round(time.time() - T0), 's', flush=True)
    return out

res['ad_level'] = run_family(rows, feat_names, AD_CONT, {
    'all_labelled': lambda rw: True,
    'niche': lambda rw: rw['niche'],
    'video_format_only': lambda rw: rw['fmt'] == 'VIDEO',
    'stopped_only': lambda rw: rw['stopped'],
})
res['ad_level_brand_x_start_month'] = run_family(rows, feat_names, AD_CONT, {'all_labelled': lambda rw: True}, strata=lambda rw: rw['g'] + '|' + rw['month'])['all_labelled']
res['ad_level_brand_x_start_month_note'] = 'strata = brand x calendar month the ad started (compares ads of one brand launched in the same month; removes cohort/censoring drift); bootstrap still resamples brands. n_brands counts brands with a mixed-label month.'
# pooled-only brand-level features + collation (descriptive only)
bl = {}
for k in ['page_likes_log10', 'country=ALL', 'segment=bakery', 'segment=cafe', 'segment=coffee-roastery']:
    y = np.array([rw['y'] for rw in rows]); x = np.array([rw['bf'][k] for rw in rows]); g = np.array([rw['g'] for rw in rows])
    bl[k] = pooled(y, x, g)
y = np.array([rw['y'] for rw in rows]); g = np.array([rw['g'] for rw in rows])
bl['collation_count_DESCRIPTIVE_ONLY_leaks_into_tier'] = pooled(y, np.array([min(rw['collation'], 50) for rw in rows], float), g)
res['ad_level_brand_constant_pooled_only'] = bl

# ---------------- 3/4. shot-level ----------------
SHOT_CONT = {'craft', 'shot_seconds'} | {'px_' + k for k in PIX}
crow = []
for c in clips:
    if c['label'] not in ('performer', 'non_performer'): continue
    f = shot_feats(c, pix)
    crow.append({'y': float(c['label'] == 'performer'), 'g': c['page_id'], 'f': f, 'niche': bool(c.get('cap_niche')), 'hook': bool(c['is_hook']),
                 'usable': bool(c.get('usable')), 'stopped': not c['signal'].get('still_running'), 'ad': c['ad_id']})
shot_names = sorted({k for rw in crow for k in rw['f']})
res['shot_level'] = run_family(crow, shot_names, SHOT_CONT, {
    'all_clips': lambda rw: True, 'niche_clips': lambda rw: rw['niche'], 'non_hook_clips': lambda rw: not rw['hook'],
})
res['shot_level_note'] = 'unit = clip (single shot); label inherited from the ad; several clips per ad, so ads are not independent: the brand bootstrap resamples whole brands (and therefore whole ads).'

# ---------------- 5. prediction ----------------
from sklearn.linear_model import LogisticRegression
from sklearn.preprocessing import StandardScaler
from sklearn.pipeline import make_pipeline
from sklearn.model_selection import GroupKFold
adrow_by = {r['ad_id']: r for r in lab}
def meta_vec(r):
    f = ad_feats(r); f.update(brand_feats(r)); return f
def cap_vec(c):
    f = shot_feats(c, pix); f = {k: v for k, v in f.items() if not k.startswith('px_') and k != 'shot_seconds'}
    f['niche'] = float(bool(c.get('cap_niche'))); return f
def pix_vec(c):
    f = shot_feats(c, pix); f = {k: v for k, v in f.items() if k.startswith('px_') or k == 'shot_seconds'}
    f['aspect'] = c['src_w'] / c['src_h'] if c.get('src_h') else None; return f
def struct_vec(c):
    return {'ad_seconds_log': math.log1p(c.get('ad_seconds') or 0), 'ad_shots_log': math.log1p(c.get('ad_shots') or 0),
            'cuts_per_sec': (c['ad_shots'] - 1) / c['ad_seconds'] if c.get('ad_seconds') else 0.0, 'is_hook': float(c['is_hook'])}
P = [c for c in clips if c['label'] in ('performer', 'non_performer') and c['ad_id'] in adrow_by and c['clip_id'] in pix]
def mat(dicts):
    ks = sorted({k for d in dicts for k in d})
    X = np.array([[np.nan if d.get(k) is None else d[k] for k in ks] for d in dicts], float)
    med_ = np.nanmedian(X, 0); ii = np.where(np.isnan(X)); X[ii] = np.take(med_, ii[1]); return X, ks
sets = {}
M = [meta_vec(adrow_by[c['ad_id']]) for c in P]; S = [struct_vec(c) for c in P]; Cp = [cap_vec(c) for c in P]; Px = [pix_vec(c) for c in P]
sets['metadata (text, CTA, format, platforms, page likes, segment)'] = M
sets['metadata + ad structure (length, shots, cuts/s)'] = [dict(a, **b) for a, b in zip(M, S)]
sets['caption features (hook type, camera, content, face, overlay, craft)'] = Cp
sets['pixel features (brightness, colour, contrast, motion, ...)'] = Px
sets['all'] = [dict(a, **b, **c, **d) for a, b, c, d in zip(M, S, Cp, Px)]
yP = np.array([float(c['label'] == 'performer') for c in P]); gP = np.array([c['page_id'] for c in P])
usable = np.array([bool(c.get('usable')) for c in P]); niche = np.array([bool(c.get('cap_niche')) for c in P])
def oof(X, y, g):
    s = np.zeros(len(y))
    for tr, te in GroupKFold(5).split(X, y, g):
        m = make_pipeline(StandardScaler(), LogisticRegression(C=0.1, class_weight='balanced', max_iter=3000))
        m.fit(X[tr], y[tr]); s[te] = m.decision_function(X[te])
    return s
pred = {'unit': 'clip (Meta Ad Library), label of its ad', 'cv': 'GroupKFold(5) by brand; standardised logistic regression, L2 C=0.1, balanced classes',
        'n_clips': int(len(P)), 'n_pos': int(yP.sum()), 'n_brands': int(len(set(gP))), 'models': {}}
for name, ds in sets.items():
    X, ks = mat(ds)
    s = oof(X, yP, gP)
    e = {'n_features': len(ks), 'all_clips': auc_ci(yP, s, gP), 'within_brand_pairwise': pairwise_within(yP, s, gP)}
    # same model refit restricted to usable clips (closest to the critic's 507-clip set)
    su = oof(X[usable], yP[usable], gP[usable]); e['usable_clips'] = auc_ci(yP[usable], su, gP[usable])
    e['usable_within_brand_pairwise'] = pairwise_within(yP[usable], su, gP[usable])
    sn = oof(X[niche], yP[niche], gP[niche]); e['niche_clips'] = auc_ci(yP[niche], sn, gP[niche])
    pred['models'][name] = e
    print('pred', name, e['all_clips']['auc'], round(time.time() - T0), 's', flush=True)
# ad-level metadata model on every labelled ad
Xa, ka = mat([meta_vec(r) for r in lab]); ya = np.array([float(r['label'] == 'performer') for r in lab]); ga = np.array([r['page_id'] for r in lab])
sa = oof(Xa, ya, ga)
pred['ad_level_metadata_all_labelled_ads'] = {'all': auc_ci(ya, sa, ga), 'within_brand_pairwise': pairwise_within(ya, sa, ga)}
# brand-only baseline: page likes + segment + country only (how much is brand, not creative)
Xb, kb = mat([brand_feats(r) for r in lab]); sb = oof(Xb, ya, ga)
pred['ad_level_brand_constant_only'] = {'all': auc_ci(ya, sb, ga)}
pred['lane_clip_critic_cited'] = {'auc': 0.593, 'ci90': [0.542, 0.638], 'n': 507, 'n_brands': 160, 'source': 'RUNS/learn/ads-round1/critic/critic.json (CLIP ViT-L/14 4-frame mean + logistic regression, brand-held-out 5 folds)'}
res['prediction'] = pred

# ---------------- 6. TikTok ----------------
from scipy.stats import spearmanr
tt = load_clips(tiktok=True)
tv = []
for c in tt:
    sg = c.get('signal') or {}
    if not sg.get('ratio'): continue
    f = shot_feats(c, pix)
    f['ad_seconds'] = c.get('ad_seconds'); f['ad_shots'] = c.get('ad_shots')
    f['cuts_per_sec'] = (c['ad_shots'] - 1) / c['ad_seconds'] if c.get('ad_seconds') else None
    tv.append({'r': math.log(sg['ratio']), 'g': c['page_id'], 'f': f, 'label': c['label'], 'hook': c['is_hook'], 'ad': c['ad_id']})
ttres = {'clips': len(tt), 'videos': len({c['ad_id'] for c in tt}), 'accounts': len({c['page_id'] for c in tt}),
         'label_counts_clips': dict(collections.Counter(c['label'] for c in tt)),
         'label_counts_videos': dict(collections.Counter(c['label'] for c in {c['ad_id']: c for c in tt}.values())),
         'ratio_by_label': {l: {'min': float(min(c['signal']['ratio'] for c in tt if c['label'] == l)), 'max': float(max(c['signal']['ratio'] for c in tt if c['label'] == l)),
                                'median': float(np.median([c['signal']['ratio'] for c in tt if c['label'] == l]))} for l in ('performer', 'non_performer')},
         'example_why': list({c['label']: c['why'] for c in tt}.values()), 'features': {}}
rng = np.random.default_rng(SEED + 3)
for k in sorted({k for v in tv for k in v['f']}):
    sub = [v for v in tv if v['f'].get(k) is not None]
    if len(sub) < 30: continue
    x = np.array([v['f'][k] for v in sub], float); r_ = np.array([v['r'] for v in sub]); g = np.array([v['g'] for v in sub])
    if np.std(x) == 0 or (len(set(x)) == 2 and min(np.sum(x == x.min()), np.sum(x == x.max())) < 8): continue
    rho = spearmanr(x, r_).correlation
    ug = np.unique(g); idx = [np.where(g == u)[0] for u in ug]; bs = []
    for _ in range(REPS):
        ii = np.concatenate([idx[j] for j in rng.integers(0, len(ug), len(ug))])
        if np.std(x[ii]) > 0: bs.append(spearmanr(x[ii], r_[ii]).correlation)
    bs = np.array(bs); bs = bs[np.isfinite(bs)]; se = float(np.std(bs, ddof=1)); lo, hi = np.percentile(bs, [2.5, 97.5])
    ttres['features'][k] = {'n': len(sub), 'rho': float(rho), 'lo': float(lo), 'hi': float(hi), 'p': float(math.erfc(abs(rho / se) / math.sqrt(2))) if se > 0 else 1.0}
ks = list(ttres['features']); qs = bh([ttres['features'][k]['p'] for k in ks])
for k, q in zip(ks, qs):
    e = ttres['features'][k]; e['q'] = q; e['verdict'] = 'effect' if q < 0.05 and (e['lo'] > 0 or e['hi'] < 0) else 'no detectable effect'
res['tiktok'] = ttres

# ---------------- 7. sound ----------------
snd = {'fields_mentioning_audio_in_ads_jsonl': [k for k in ads[0] if any(w in k.lower() for w in ('audio', 'sound', 'music', 'voice'))]}
probe = []
for p in sorted(glob.glob(R + '/ads-round1/clips/*.mp4'))[:8]:
    try:
        o = subprocess.run(['nice', '-n', '19', 'ffprobe', '-v', 'error', '-show_entries', 'stream=codec_type', '-of', 'csv=p=0', p], capture_output=True, text=True, timeout=30).stdout.split()
        probe.append({'clip': os.path.basename(p), 'streams': o})
    except Exception as ex:
        probe.append({'clip': os.path.basename(p), 'error': str(ex)})
snd['ffprobe_round1_clips'] = probe
snd['clips_with_audio_stream'] = sum('audio' in (x.get('streams') or []) for x in probe)
res['sound'] = snd

json.dump(res, open(os.path.join(HERE, 'results.json'), 'w'), indent=1, default=lambda o: o.item() if hasattr(o, 'item') else str(o))
print('done', round(time.time() - T0), 's')
