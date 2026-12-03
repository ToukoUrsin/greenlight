"""Figures for the paper (vector PDF, serif, muted palette). Reads results.json, days.csv.
nice -n 19 python3 -P figs.py
"""
import json, os, sys, csv
import numpy as np
import matplotlib
matplotlib.use('Agg')
import matplotlib.pyplot as plt
HERE = os.path.dirname(os.path.abspath(__file__)); FIG = os.path.join(os.path.dirname(HERE), 'figs')
os.makedirs(FIG, exist_ok=True)
res = json.load(open(os.path.join(HERE, 'results.json')))
INK, INK2, GRID = '#191919', '#666666', '#d9d9d9'
BLUE, ORANGE, GRAY = '#257de0', '#f47230', '#9c9c9c'
plt.rcParams.update({'font.family': 'serif', 'font.serif': ['DejaVu Serif', 'Times New Roman', 'Times'], 'font.size': 9, 'axes.edgecolor': INK2,
                     'axes.labelcolor': INK, 'xtick.color': INK2, 'ytick.color': INK, 'axes.spines.top': False, 'axes.spines.right': False,
                     'pdf.fonttype': 42, 'axes.linewidth': 0.6, 'xtick.major.width': 0.6, 'ytick.major.width': 0})

NAMES = {
 'format=DCO': 'Dynamic creative (DCO) format', 'format=VIDEO': 'Plain single-video format', 'multi_video': 'More than one video in the ad',
 'body_price': 'Price in ad text', 'body_discount': 'Discount / offer words in text', 'body_emoji': 'Emoji in ad text', 'body_question': 'Question in ad text',
 'body_hashtag': 'Hashtag in ad text', 'body_chars_log': 'Ad text length (per SD)', 'has_title': 'Headline present',
 'n_platforms': 'Number of placements (per SD)', 'on_instagram': 'Runs on Instagram', 'on_audience_network': 'Runs on Audience Network',
 'link=instagram/facebook': 'Links to Instagram/Facebook', 'link=app_store': 'Links to an app store',
 'ad_seconds': 'Ad length (per SD)', 'ad_shots': 'Number of shots (per SD)', 'cuts_per_sec': 'Cuts per second (per SD)',
 'cta=none': 'No CTA button',
}
def nice(k):
    if k in NAMES: return NAMES[k]
    pre = ''
    if k.startswith('hook:'): pre, k = 'Hook shot: ', k[5:]
    m = {'face': 'face visible', 'overlay=any': 'any text overlay', 'overlay=heavy': 'heavy text overlay', 'craft': 'craft score (per SD)',
         'shot_seconds': 'shot length (per SD)', 'px_bright': 'brightness (per SD)', 'px_sat': 'saturation (per SD)', 'px_colorful': 'colourfulness (per SD)',
         'px_contrast': 'contrast (per SD)', 'px_sharp': 'detail/sharpness (per SD)', 'px_centre': 'centre-vs-edge detail (per SD)', 'px_motion': 'motion (per SD)'}
    if k in m: s = m[k]
    elif k.startswith('hook='): s = k[5:].replace('-', ' ')
    elif k.startswith('camera='): s = 'camera ' + k[7:]
    elif k.startswith('content='): s = 'content ' + k[8:]
    elif k.startswith('cta='): s = 'CTA "' + k[4:] + '"'
    else: s = k
    return (pre + s) if pre else s[0].upper() + s[1:]

def rows(fam, keys=None):
    out = []
    for k, e in fam.items():
        w = e.get('within')
        if not w: continue
        if keys is not None and k not in keys: continue
        d = w['dP_per_unit']; out.append((k, d['est'] * 100, d['lo'] * 100, d['hi'] * 100, d['q'], d['verdict'], w['n_brands_x_varies'], w['n_rows']))
    return out

def forest(rs, path, width, title=None, note=None, fs=9):
    rs = sorted(rs, key=lambda r: r[1])
    h = 0.9 + (0.24 if fs <= 9 else 0.3) * len(rs)
    plt.rcParams['font.size'] = fs
    fig, ax = plt.subplots(figsize=(width, h))
    y = np.arange(len(rs))
    for i, (k, est, lo, hi, q, v, nb, n) in enumerate(rs):
        c = BLUE if v == 'effect' else GRAY
        ax.plot([lo, hi], [i, i], color=c, lw=1.6 if v == 'effect' else 1.1, solid_capstyle='round')
        ax.plot(est, i, 'o', ms=6.5 if v == 'effect' else 5, color=c, mec='white', mew=1.2, zorder=3)
    ax.axvline(0, color=INK2, lw=0.8, zorder=0)
    ax.set_yticks(y); ax.set_yticklabels([nice(r[0]) for r in rs])
    for t, r in zip(ax.get_yticklabels(), rs): t.set_color(INK if r[5] == 'effect' else INK2); t.set_fontweight('bold' if r[5] == 'effect' else 'normal')
    ax.set_xlabel('Within-brand change in P(performer), pp (95% CI)', fontsize=fs - 1, loc='right')
    ax.xaxis.grid(True, color=GRID, lw=0.5); ax.set_axisbelow(True); ax.set_ylim(-0.7, len(rs) - 0.3)
    if title: ax.set_title(title, loc='left', fontsize=10, color=INK)
    if note: fig.text(0.01, 0.005, note, fontsize=7, color=INK2, ha='left', va='bottom', wrap=True)
    fig.tight_layout(rect=(0, 0.45 / h if note else 0, 1, 1))
    fig.savefig(path); plt.close(fig); plt.rcParams['font.size'] = 9

fam = res['ad_level']['all_labelled']; d = res['describe']
NOTE = (f"Brand fixed effects; {d['paired_brands']} brands with both labels. Blue = q<0.05 (Benjamini-Hochberg) and CI excludes 0;\n"
        f"grey = no detectable effect. 95% CI from brand-cluster bootstrap (2,000 reps). Continuous features per 1 SD.")
PITCH = ['format=DCO', 'multi_video', 'body_price', 'body_discount', 'body_emoji', 'body_question', 'body_chars_log', 'cuts_per_sec', 'ad_seconds',
         'hook:face', 'hook:hook=person-to-camera', 'hook:hook=hands-with-product', 'hook:hook=making-or-pouring', 'hook:hook=product-closeup',
         'hook:hook=reveal', 'hook:content=product', 'hook:overlay=any', 'hook:craft', 'hook:px_motion', 'hook:px_sat', 'hook:px_bright']
forest(rows(fam, set(PITCH)), os.path.join(FIG, 'forest_within.pdf'), 6.5, note=NOTE, fs=11)
forest(rows(fam), os.path.join(FIG, 'forest_within_full.pdf'), 6.5, note=NOTE)
forest(rows(res['shot_level']['all_clips']), os.path.join(FIG, 'forest_within_shots.pdf'), 6.5,
       note='Unit = single-shot clip (label of its ad). ' + NOTE.split('. ', 1)[1])

# (b) days running
dr = list(csv.DictReader(open(os.path.join(HERE, 'days.csv'))))
st = np.array([float(r['days_running']) for r in dr if r['still_running'] == '0']); ru = np.array([float(r['days_running']) for r in dr if r['still_running'] == '1'])
fig, (ax, ax2) = plt.subplots(1, 2, figsize=(6.5, 2.6), gridspec_kw={'width_ratios': [1.7, 1]})
bins = np.arange(0, 366, 5)
ax.hist([np.clip(st, 0, 364), np.clip(ru, 0, 364)], bins=bins, stacked=True, color=[BLUE, GRAY], label=[f'Stopped (n={len(st):,})', f'Still running, right-censored (n={len(ru):,})'], edgecolor='white', linewidth=0.4)
for x, t in ((7, 'non-performer\n(stopped, $\\leq$7 d)'), (30, 'performer ($\\geq$30 d)')):
    ax.axvline(x, color=INK, lw=0.9, ls='--')
ax.text(5.5, ax.get_ylim()[1] * 0.95, '7 d', fontsize=8, color=INK, ha='right'); ax.text(31.5, ax.get_ylim()[1] * 0.95, '30 d', fontsize=8, color=INK)
ax.set_xlabel('Days the ad was shown (clipped at 365)'); ax.set_ylabel('Ads'); ax.set_xlim(0, 365)
ax.legend(frameon=False, fontsize=8); ax.yaxis.grid(True, color=GRID, lw=0.5); ax.set_axisbelow(True)
ss = np.sort(st); ax2.step(ss, np.arange(1, len(ss) + 1) / len(ss), where='post', color=BLUE, lw=1.4)
for x in (7, 30): ax2.axvline(x, color=INK, lw=0.9, ls='--')
f7 = (st <= 7).mean(); f30 = (st < 30).mean()
ax2.text(9, f7 - 0.02, f'{f7:.0%} by 7 d', fontsize=7.5, color=INK, va='top'); ax2.text(32, f30 - 0.02, f'{f30:.0%} by 30 d', fontsize=7.5, color=INK, va='top')
ax2.set_xscale('symlog', linthresh=10); ax2.set_xlim(0, 400); ax2.set_ylim(0, 1); ax2.set_xticks([0, 7, 30, 100, 365]); ax2.set_xticklabels(['0', '7', '30', '100', '365'])
ax2.set_xlabel('Days shown (stopped ads)'); ax2.set_ylabel('Share stopped by day'); ax2.yaxis.grid(True, color=GRID, lw=0.5); ax2.set_axisbelow(True)
fig.tight_layout(); fig.savefig(os.path.join(FIG, 'days_running.pdf')); plt.close(fig)

# (c) hook-type shares by label (opening shots), pooled with brand-bootstrap CI
famh = res['ad_level']['all_labelled']
hk = [(k, e['pooled']) for k, e in famh.items() if k.startswith('hook:hook=')]
hk.sort(key=lambda t: -(t[1]['mean_perf'] + t[1]['mean_non']))
fig, ax = plt.subplots(figsize=(6.5, 3.0))
yy = np.arange(len(hk))
for i, (k, p) in enumerate(hk):
    ax.barh(i - 0.2, p['mean_perf'] * 100, height=0.38, color=BLUE, label='Performer' if i == 0 else None)
    ax.barh(i + 0.2, p['mean_non'] * 100, height=0.38, color=ORANGE, label='Non-performer' if i == 0 else None)
    ax.plot([v * 100 for v in p['mean_perf_ci']], [i - 0.2] * 2, color=INK, lw=0.8); ax.plot([v * 100 for v in p['mean_non_ci']], [i + 0.2] * 2, color=INK, lw=0.8)
    w = famh[k].get('within')
    if w:
        dd = w['dP_per_unit']
        ax.text(max(p['mean_perf_ci'][1], p['mean_non_ci'][1]) * 100 + 0.8, i, f"within-brand {dd['est']*100:+.0f} pp [{dd['lo']*100:+.0f}, {dd['hi']*100:+.0f}]", va='center', fontsize=7, color=INK2)
    else:
        ax.text(max(p['mean_perf_ci'][1], p['mean_non_ci'][1]) * 100 + 0.8, i, 'too few brands for within-brand', va='center', fontsize=7, color=INK2)
ax.set_yticks(yy); ax.set_yticklabels([k[10:].replace('-', ' ') for k, _ in hk]); ax.invert_yaxis()
ax.set_xlabel('Share of opening shots (%)'); ax.xaxis.grid(True, color=GRID, lw=0.5); ax.set_axisbelow(True)
n = famh[hk[0][0]]['pooled']['n_rows']
ax.legend(frameon=False, fontsize=8, loc='lower right'); ax.set_xlim(0, max(max(p['mean_perf_ci'][1], p['mean_non_ci'][1]) for _, p in hk) * 100 + 30)
fig.text(0.01, 0.005, f'Opening shots of {n:,} labelled ads; black lines = 95% brand-bootstrap CI of each share.\nAnnotation: within-brand change in P(performer), pp, with 95% brand-bootstrap CI.', fontsize=7, color=INK2)
fig.tight_layout(rect=(0, 0.07, 1, 1)); fig.savefig(os.path.join(FIG, 'hook_types.pdf')); plt.close(fig)

# (d) AUC comparison
pr = res['prediction']; M = pr['models']
items = [('CLIP critic (lane, 507 clips;\n90% CI)', 0.593, 0.542, 0.638, ORANGE)]
lab = {'pixel features': 'Pixel features', 'caption features': 'Caption features', 'metadata (text': 'Metadata', 'metadata + ad': 'Metadata + ad structure', 'all': 'All features'}
for k, e in M.items():
    nm = next(v for kk, v in lab.items() if k.startswith(kk))
    a = e['all_clips']; items.append((nm, a['auc'], a['lo'], a['hi'], BLUE))
pw = []
for k, e in M.items():
    nm = next(v for kk, v in lab.items() if k.startswith(kk)); w = e['within_brand_pairwise']; pw.append((nm, w['acc'], w['lo'], w['hi']))
fig, axs = plt.subplots(1, 2, figsize=(6.5, 2.7), sharey=False)
for ax, data, ttl in ((axs[0], items, 'Brand-held-out AUC (clips)'), (axs[1], [(items[0][0], None, None, None, None)] + [(a, b, c, d, BLUE) for a, b, c, d in pw], 'Within-brand pairwise accuracy')):
    for i, (nm, v, lo, hi, c) in enumerate(data):
        if v is None:
            ax.text(0.41, i, 'not reported', va='center', fontsize=7, color=INK2); continue
        ax.plot([lo, hi], [i, i], color=c, lw=1.6, solid_capstyle='round'); ax.plot(v, i, 'o', color=c, ms=6, mec='white', mew=1.2, zorder=3)
        ax.text(hi + 0.01, i, f'{v:.2f}', va='center', fontsize=7.5, color=INK2)
    ax.axvline(0.5, color=INK2, lw=0.8, ls='--'); ax.set_yticks(range(len(data))); ax.set_yticklabels([d[0] for d in data] if ax is axs[0] else [''] * len(data))
    ax.set_xlim(0.4, 0.9); ax.set_title(ttl, fontsize=9, loc='left', color=INK); ax.xaxis.grid(True, color=GRID, lw=0.5); ax.set_axisbelow(True); ax.invert_yaxis()
fig.text(0.01, 0.005, f"GroupKFold(5) by brand; {pr['n_clips']:,} clips, {pr['n_brands']} brands; 95% brand-bootstrap CI (critic: its own 90% CI). Dashed = chance.", fontsize=7, color=INK2)
fig.tight_layout(rect=(0, 0.04, 1, 1)); fig.savefig(os.path.join(FIG, 'auc.pdf')); plt.close(fig)
print('figs ok')
