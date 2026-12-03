# Figure for the caption critic on the round-3 data (same style as figs.py).  python3 gpu/train-ads/figs_caption.py -> figs/caption.pdf, .png
import json, os
import matplotlib
matplotlib.use('Agg')
import matplotlib.pyplot as plt
H = os.path.dirname(os.path.abspath(__file__)) + '/figs'
D = json.load(open('/bulk3/runs/arctichack/learn/ads-round3/critic_caption/critic_caption.json'))
BLUE, GRAY, INK, INK2, GRID = '#257de0', '#8a8a8a', '#191919', '#666666', '#e6e6e6'
plt.rcParams.update({'font.size': 8, 'font.family': 'STIXGeneral', 'mathtext.fontset': 'stix', 'axes.titlesize': 8.5, 'axes.labelsize': 8, 'xtick.labelsize': 7.5, 'ytick.labelsize': 7.8, 'axes.edgecolor': '#bbbbbb', 'axes.linewidth': 0.6, 'axes.labelcolor': INK2, 'xtick.color': INK2, 'ytick.color': INK, 'axes.spines.top': False, 'axes.spines.right': False, 'pdf.fonttype': 42})
fig, (a, b) = plt.subplots(1, 2, figsize=(7.0, 2.3), gridspec_kw={'width_ratios': [1.15, 1]})
S = D['performer_share_by_seconds']; lab = [('under 8 s' if s['from'] == 0 else f"{s['from']}–{s['to']} s" if s['to'] else f"over {s['from']} s") for s in S]
y = range(len(S))[::-1]
a.barh(list(y), [100 * s['performer_share'] for s in S], height=0.62, color=BLUE)
for yy, s in zip(y, S): a.text(100 * s['performer_share'] + 1.2, yy, f"{100 * s['performer_share']:.0f}%  (n = {s['videos']:,})", va='center', fontsize=7.6, color=INK, bbox=dict(fc='white', ec='none', pad=0.6))
a.set_yticks(list(y)); a.set_yticklabels(lab); a.set_xlim(0, 96); a.set_ylim(-0.6, len(S) - 0.05); a.tick_params(length=0); a.grid(axis='x', color=GRID, lw=0.5); a.set_axisbelow(True)
a.set_xlabel(f"share of labelled videos that are the account's hits (%); all lengths: {100 * D['performer_share_all']:.0f}%"); a.set_title(f"(a) Video length, {D['videos']:,} labelled videos of {D['accounts']:,} accounts", loc='left', color=INK, fontsize=8.2)
V = D['variants']; rows = [('Caption words alone', V['words']), ('Video length alone', V['length']), ('Words, length and counts', V['all'])]
for i, (l, v) in enumerate(rows):
    b.plot(v['within_ci90'], [i, i], color=BLUE, lw=1.8, solid_capstyle='round'); b.plot(v['auc_within_account_mean'], i, 'o', ms=6.5, color=BLUE)
    b.text(v['within_ci90'][1] + 0.006, i, f"{v['auc_within_account_mean']:.2f}", va='center', fontsize=8, color=INK)
b.axvline(0.5, color=INK2, lw=0.8); b.text(0.5, len(rows) - 0.42, 'chance', ha='center', va='bottom', fontsize=7.3, color=INK2)
b.set_yticks(range(len(rows))); b.set_yticklabels([r[0] for r in rows]); b.set_xlim(0.46, 0.72); b.set_ylim(-0.6, len(rows) - 0.05); b.tick_params(length=0); b.grid(axis='x', color=GRID, lw=0.5); b.set_axisbelow(True)
b.set_xlabel('AUC inside an account unseen in fitting\n(bar = 90% interval, accounts resampled)'); b.set_title(f"(b) Hit or miss inside {V['all']['accounts_with_both']:,} unseen accounts", loc='left', color=INK, fontsize=8.2)
fig.tight_layout(w_pad=2.0); fig.savefig(H + '/caption.pdf'); fig.savefig(H + '/caption.png', dpi=220); print('wrote caption')
