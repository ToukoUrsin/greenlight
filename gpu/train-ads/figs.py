# Figures for the paper and the pitch, drawn only from the round files (figs/data.json is written from gate.json, critic.json, pref/*.json, policy result).
#   python3 gpu/train-ads/figs.py      -> gpu/train-ads/figs/*.pdf and *.png
import json, os, subprocess, sys
import numpy as np
import matplotlib
matplotlib.use('Agg')
import matplotlib.pyplot as plt
from matplotlib.patches import FancyBboxPatch, FancyArrowPatch
H = os.path.dirname(os.path.abspath(__file__)) + '/figs'
D = json.load(open(H + '/data.json'))
RUNS = '/bulk3/runs/arctichack/learn'
BLUE, ORANGE, GRAY, INK, INK2, GRID = '#257de0', '#f47230', '#8a8a8a', '#191919', '#666666', '#e6e6e6'
plt.rcParams.update({'font.size': 8, 'font.family': 'STIXGeneral', 'mathtext.fontset': 'stix', 'axes.titlesize': 8.5, 'axes.labelsize': 8, 'xtick.labelsize': 7.5, 'ytick.labelsize': 7.8, 'legend.fontsize': 7.6, 'axes.edgecolor': '#bbbbbb', 'axes.linewidth': 0.6, 'axes.labelcolor': INK2, 'xtick.color': INK2, 'ytick.color': INK, 'text.color': INK, 'axes.spines.top': False, 'axes.spines.right': False, 'pdf.fonttype': 42, 'savefig.bbox': 'tight', 'savefig.pad_inches': 0.05})
def save(fig, name):
    fig.savefig(f'{H}/{name}.pdf'); fig.savefig(f'{H}/{name}.png', dpi=220); plt.close(fig); print('wrote', name)

NAMES = {'pw': 'P wide (160 performer clips)', 'd10': 'P − N', 'd05': 'P − 0.5 N', 'p': 'P (performers only)', 'c': 'outcome tag in caption', 'c2': 'outcome tag (round 2)', 'r': 'random labels R', 'n': 'N alone (non-performers)', 'p20': 'P at strength 2', 'x2': '2P − N', 'x3': '3P − 2N',
  'slider15': 'slider × 1.5', 'slider': 'slider', 'slider20': 'slider × 2', 'nft': 'NFT, soft labels', 'nft20': 'NFT × 2', 'nft_r': 'NFT, shuffled labels', 'sd10': 'S + ($P_s$ − $N_s$)', 'sd20': 'S + 2($P_s$ − $N_s$)', 'ps': '$P_s$ (from shared start)', 'ns': '$N_s$ (non-performers)', 'dpo': 'Flow-DPO, same-brand pairs', 'rd10': 'S + ($R^1_s$ − $R^2_s$)', 's': 'shared start S (random labels)'}
CONTROL = {'r', 's', 'rd10', 'nft_r'}; NEG = {'n', 'ns'}

# 1. gate forest
def gate_fig():
    panels = [('r1', '(a) Round 1, image-to-video\n24 held-out product photos'), ('r2', '(b) Round 2, image-to-video\n24 held-out product photos'), ('t2v', '(c) Text-to-video\n32 held-out shot descriptions')]
    n = [len(D['gates'][k]['rows']) for k, _ in panels]
    fig, axs = plt.subplots(1, 3, figsize=(7.4, 0.17 * max(n) + 1.1), sharex=True)
    gap = D['critic']['static']['mean_score_performer'] - D['critic']['static']['mean_score_non_performer']
    for ax, (k, title) in zip(axs, panels):
        rows = sorted(D['gates'][k]['rows'], key=lambda r: r['d'])
        for i, r in enumerate(rows):
            kind = 'control' if r['name'] in CONTROL else 'neg' if r['name'] in NEG else 'cand'
            col = GRAY if kind == 'control' else ORANGE if kind == 'neg' else BLUE
            ax.plot([r['d'] - 2 * r['se'], r['d'] + 2 * r['se']], [i, i], color=col, lw=1.2, solid_capstyle='round')
            ax.plot(r['d'], i, 'o', ms=4, mfc='white' if kind == 'control' else col, mec=col, mew=1.1)
        ax.set_yticks(range(len(rows))); ax.set_yticklabels([NAMES.get(r['name'], r['name']) for r in rows])
        ax.axvline(0, color=INK2, lw=0.8); ax.axvline(gap, color=INK2, lw=0.8, ls=(0, (2, 2)))
        ax.set_title(title, fontsize=8.2, loc='left', color=INK); ax.grid(axis='x', color=GRID, lw=0.5); ax.set_axisbelow(True)
        ax.set_xlim(-0.024, 0.04); ax.set_ylim(-0.7, len(rows) - 0.3); ax.tick_params(length=0)
    fig.supxlabel('change in critic P(performer) against the base model, same input and seed (bar = ± 2 s.e.)', fontsize=8, color=INK2, y=0.07)
    hs = [plt.Line2D([], [], marker='o', color=BLUE, mfc=BLUE, lw=1.6, ms=5.5, label='fine-tune candidate'), plt.Line2D([], [], marker='o', color=GRAY, mfc='white', mew=1.4, lw=1.6, ms=5.5, label='control (random or shuffled labels)'), plt.Line2D([], [], marker='o', color=ORANGE, mfc=ORANGE, lw=1.6, ms=5.5, label='non-performer LoRA (should go down)'), plt.Line2D([], [], color=INK2, lw=0.8, ls=(0, (2, 2)), label=f'for scale: real performers minus real non-performers on this critic (+{gap:.3f})')]
    fig.legend(handles=hs, loc='lower center', ncol=2, frameon=False, bbox_to_anchor=(0.5, -0.1))
    fig.tight_layout(w_pad=1.2, rect=(0, 0.06, 1, 1)); save(fig, 'gate')

# 2. where the signal is
def signal_fig():
    c, t = D['critic'], D['ctext']
    rows = [('How the shot moves (motion features)', c['dyn']['auc_brand_heldout'], c['dyn']['auc_ci90_brand_bootstrap'], ORANGE),
            ('Frames and motion together', c['all']['auc_brand_heldout'], c['all']['auc_ci90_brand_bootstrap'], BLUE),
            ('What is in the frames (CLIP image)', c['static']['auc_brand_heldout'], c['static']['auc_ci90_brand_bootstrap'], BLUE),
            ('Description of the shot, CLIP text', t['clip']['auc_brand_heldout'], t['clip']['auc_ci90_brand_bootstrap'], BLUE),
            ('Description of the shot, words', t['words']['auc_brand_heldout'], t['words']['auc_ci90_brand_bootstrap'], BLUE),
            ('Description words, on 40 brands\nheld out of everything (102 clips)', t['ext']['p_words']['auc'], t['ext']['p_words']['ci90'], BLUE)]
    fig, ax = plt.subplots(figsize=(5.4, 2.2))
    for i, (lab, a, ci, col) in enumerate(rows):
        ax.plot(ci, [i, i], color=col, lw=1.8, solid_capstyle='round'); ax.plot(a, i, 'o', ms=6.5, color=col)
        ax.text(ci[1] + 0.006, i, f'{a:.2f}', va='center', fontsize=8, color=INK)
    ax.axvline(0.5, color=INK2, lw=0.8); ax.text(0.5, len(rows) - 0.35, 'chance', ha='center', va='bottom', fontsize=7.5, color=INK2)
    ax.set_yticks(range(len(rows))); ax.set_yticklabels([r[0] for r in rows]); ax.set_xlim(0.44, 0.74); ax.set_ylim(-0.6, len(rows) - 0.1)
    ax.set_xlabel('AUC, performer vs. non-performer, on brands unseen in fitting\n(bar = 90% interval, brands resampled)')
    ax.grid(axis='x', color=GRID, lw=0.5); ax.set_axisbelow(True); ax.tick_params(length=0)
    save(fig, 'signal_where')

# 3. policy test
def policy_fig():
    pc, ts = D['policy_clips'], D['text_scores']
    photos = sorted({k.split('__')[0] for k in pc}); moves = ['hand', 'daylight', 'pullback', 'pushin', 'orbit']
    lab = {'hand': 'a hand enters the frame', 'daylight': 'soft daylight', 'pullback': 'pull-back', 'pushin': 'push-in (default)', 'orbit': 'orbit', 'handheld': 'handheld'}
    fig, (a, b) = plt.subplots(1, 2, figsize=(7.4, 2.3), gridspec_kw={'width_ratios': [1.15, 1]})
    tm = {m: np.mean([ts[f'{p}__{m}']['p'] for p in photos]) for m in moves + ['handheld']}
    order = sorted(moves, key=lambda m: tm[m])
    for i, m in enumerate(order):
        d = np.array([pc[f'{p}__{m}']['p'] - pc[f'{p}__handheld']['p'] for p in photos]); mu, se = d.mean(), d.std(ddof=1) / np.sqrt(len(d))
        a.plot([mu - 2 * se, mu + 2 * se], [i, i], color=BLUE, lw=1.8, solid_capstyle='round'); a.plot(mu, i, 'o', ms=6.5, color=BLUE)
        a.text(mu + 2 * se + 0.0012, i, f'+{mu:.3f}' if mu > 0 else f'{mu:.3f}', va='center', fontsize=7.8)
    a.axvline(0, color=INK2, lw=0.8); a.set_yticks(range(len(order))); a.set_yticklabels([f'{lab[m]}  (predicted {tm[m]:.2f})' for m in order])
    a.set_xlabel('frame critic after generation, against handheld (predicted ' + f'{tm["handheld"]:.2f}' + ')\nsame photo and seed, 12 photos, bar = ± 2 s.e.'); a.set_title('(a) Each move against the lowest-ranked move', fontsize=8.2, loc='left')
    a.set_xlim(-0.012, 0.038); a.grid(axis='x', color=GRID, lw=0.5); a.set_axisbelow(True); a.tick_params(length=0)
    d = sorted([((pc[f'{p}__hand']['p'] + pc[f'{p}__daylight']['p']) / 2 - pc[f'{p}__handheld']['p']) for p in photos])
    for i, v in enumerate(d):
        col = BLUE if v > 0 else GRAY
        b.plot([0, v], [i, i], color=col, lw=1.8, solid_capstyle='round'); b.plot(v, i, 'o', ms=6, color=col)
    b.axvline(0, color=INK2, lw=0.8); b.set_yticks([]); b.set_ylabel('12 held-out product photos, sorted')
    up = sum(v > 0 for v in d); b.set_title(f'(b) Hand and daylight against handheld: {up} of {len(d)} photos up', fontsize=8.2, loc='left')
    b.set_xlabel('difference in frame critic P(performer)'); b.grid(axis='x', color=GRID, lw=0.5); b.set_axisbelow(True); b.tick_params(length=0)
    fig.tight_layout(w_pad=2.5); save(fig, 'policy')

# 4. held-out preference test
def pref_fig():
    nm = {'r1_p': 'P (round 1)', 'r1_n': 'N (round 1)', 'r1_d05': 'P − 0.5 N', 'r1_d10': 'P − N', 'r1_x2': '2P − N', 's': 'shared start S (random labels)', 'ps': '$P_s$', 'ns': '$N_s$', 'sd10': 'S + ($P_s$ − $N_s$)', 'dpo': 'Flow-DPO', 'slider': 'slider at +1', 'slider_m1': 'slider at −1', 'slider_s': 'slider from S at +1', 'slider_s_m1': 'slider from S at −1'}
    single = [r for r in D['pref'] if not r.get('A') and r['file'] in nm and r.get('ci')]
    con = [r for r in D['pref'] if r.get('A') and r.get('ci')]
    rows = [(nm[r['file']], r, GRAY if r['file'] == 's' else ORANGE if r['file'] in ('r1_n', 'ns', 'slider_m1', 'slider_s_m1') else BLUE) for r in sorted(single, key=lambda r: r['auc'])]
    crow = [(f"{nm.get(r['A'], r['A'])}  against  {nm.get(r['B'], r['B'])}", r, BLUE) for r in sorted(con, key=lambda r: r['auc'])]
    fig, (a, b) = plt.subplots(2, 1, figsize=(5.8, 0.18 * (len(rows) + len(crow)) + 1.3), gridspec_kw={'height_ratios': [len(rows), len(crow)]}, sharex=True)
    for ax, rr, title in ((a, rows, '(a) One LoRA against the base: does it fit unseen performers better?'), (b, crow, '(b) Contrast of two LoRAs (removes what all ad-trained LoRAs share)')):
        for i, (lab, r, col) in enumerate(rr):
            ax.plot(r['ci'], [i, i], color=col, lw=1.6, solid_capstyle='round'); ax.plot(r['auc'], i, 'o', ms=5.5, mfc='white' if col == GRAY else col, mec=col, mew=1.4)
        ax.axvline(0.5, color=INK2, lw=0.8); ax.set_yticks(range(len(rr))); ax.set_yticklabels([x[0] for x in rr]); ax.set_ylim(-0.6, len(rr) - 0.4)
        ax.set_title(title, fontsize=8.5, loc='left'); ax.grid(axis='x', color=GRID, lw=0.5); ax.set_axisbelow(True); ax.tick_params(length=0)
    b.set_xlabel('AUC on 54 performer and 48 non-performer clips of 40 unseen brands\n(bar = 95% interval, brands resampled; 0.5 = no preference)')
    hs = [plt.Line2D([], [], marker='o', color=BLUE, mfc=BLUE, lw=1.6, ms=5.5, label='performer side'), plt.Line2D([], [], marker='o', color=ORANGE, mfc=ORANGE, lw=1.6, ms=5.5, label='non-performer side (expected below 0.5)'), plt.Line2D([], [], marker='o', color=GRAY, mfc='white', mew=1.4, lw=1.6, ms=5.5, label='random labels')]
    fig.legend(handles=hs, loc='lower center', ncol=3, frameon=False, bbox_to_anchor=(0.5, -0.06)); fig.tight_layout(); save(fig, 'preference')

# 5. data funnel
def data_fig():
    c = D['counts2']
    fig, (a, b) = plt.subplots(2, 1, figsize=(5.6, 2.9), gridspec_kw={'height_ratios': [4, 5]})
    steps = [('single shots cut and described', c['clips_captioned']), ('usable after screening', c['usable']), ('performer clips', c['by_label']['performer']), ('non-performer clips', c['by_label']['non_performer'])]
    for i, (l, v) in enumerate(steps[::-1]):
        a.barh(i, v, height=0.55, color=BLUE); a.text(v + 60, i, f'{v:,}', va='center', fontsize=8.5)
    a.set_yticks(range(len(steps))); a.set_yticklabels([s[0] for s in steps[::-1]]); a.set_xlim(0, c['clips_captioned'] * 1.15); a.set_title(f"(a) Round 2 clips: {c['brands']} brands, {c['paired_brands']} with both labels", fontsize=8.2, loc='left'); a.tick_params(length=0); a.set_xticks([])
    for s in ('bottom', 'left'): a.spines[s].set_visible(False)
    dr = sorted(c['dropped'].items(), key=lambda x: x[1])
    for i, (l, v) in enumerate(dr):
        b.barh(i, v, height=0.55, color=GRAY); b.text(v + 40, i, f'{v:,}', va='center', fontsize=8.5)
    b.set_yticks(range(len(dr))); b.set_yticklabels([x[0] for x in dr]); b.set_xlim(0, max(v for _, v in dr) * 1.15); b.set_title('(b) Dropped at screening (label not visible to the screener)', fontsize=8.2, loc='left'); b.tick_params(length=0); b.set_xticks([])
    for s in ('bottom', 'left'): b.spines[s].set_visible(False)
    fig.tight_layout(h_pad=1.2); save(fig, 'data')

# 6. loss curves
def loss_fig():
    fig, ax = plt.subplots(figsize=(4.8, 2.1))
    for name, lab, col, ls in (('p', 'P (performers)', BLUE, '-'), ('n', 'N (non-performers)', ORANGE, '-'), ('r', 'R (random labels)', GRAY, '-')):
        f = f'{RUNS}/ads-round1/runs/{name}/loss.jsonl'
        if not os.path.exists(f): continue
        L = np.array([json.loads(l)['train/loss'] for l in open(f) if 'train/loss' in l]); k = 50
        sm = np.convolve(L, np.ones(k) / k, mode='valid'); x = np.arange(k, len(L) + 1)
        ax.plot(x, sm, color=col, lw=1.8, label=lab); ax.text(x[-1] + 6, sm[-1], lab, color=INK, fontsize=8, va='center')
    ax.set_xlabel('training step (mean of the last 50 steps)'); ax.set_ylabel('flow-matching loss'); ax.set_xlim(0, 760); ax.grid(axis='y', color=GRID, lw=0.5); ax.set_axisbelow(True); ax.tick_params(length=0)
    save(fig, 'loss')

# 7. pipeline diagram
def pipeline_fig():
    fig, ax = plt.subplots(figsize=(7.4, 3.3)); ax.set_xlim(0, 11); ax.set_ylim(0, 4.8); ax.axis('off'); B = []
    def box(x, y, w, h, title, body, col=BLUE, fill='#f3f8fe'):
        ax.add_patch(FancyBboxPatch((x, y), w, h, boxstyle='round,pad=0.02,rounding_size=0.08', fc=fill, ec=col, lw=0.9))
        t1 = ax.text(x + w / 2, y + h - 0.2, title, ha='center', va='top', fontsize=7.4, fontweight='bold'); t2 = ax.text(x + w / 2, y + h - 0.6, body, ha='center', va='top', fontsize=6.2, color=INK2, linespacing=1.3)
        B.append((x, y, w, t1, t2))
    def arr(x1, y1, x2, y2, col=INK2, ls='-', rad=0.0):
        ax.add_patch(FancyArrowPatch((x1, y1), (x2, y2), arrowstyle='-|>', mutation_scale=8, lw=0.9, color=col, ls=ls, connectionstyle=f'arc3,rad={rad}'))
    YT, HT, YB, HB = 2.65, 2.0, 0.2, 1.9; MT, MB = YT + HT / 2, YB + HB / 2
    box(0.1, YT, 2.3, HT, '1. Find real ads', 'Keenable search: small\nbusinesses and their accounts\nMeta Ad Library: every video\nad, start and stop date')
    box(2.8, YT, 2.3, HT, '2. Label by outcome', 'performer: ran 30+ days, or\nviews 3x the account median\nnon-performer: stopped in 7 days,\nor a third of the median\nno model scores anything')
    box(5.5, YT, 2.3, HT, '3. Cut and describe', 'single shots, 704x1280\ndescribed and screened\nwithout seeing the label\n1,146 clips, 328 brands\n40 brands held out')
    box(8.2, YT, 2.7, HT, '4a. Fine-tune on Verda GPUs', 'LTX-2.3 22B LoRAs: P, N, P − N,\nshared start, slider, NFT, DPO, tag\ncontrols: random and shuffled labels\nalso Wan 2.2\n4 B200, 4 RTX PRO 6000: 20.6 GPU-h', ORANGE, '#fef5ef')
    box(8.2, YB, 2.7, HB, '5a. Gate', 'same photo, prompt and seed\nthrough base and candidate\noutcome critic, fidelity, motion\n20 candidates: none passes\nthe base model is served', ORANGE, '#fef5ef')
    box(5.5, YB, 2.3, HB, '4b. Fit outcome critics', 'frames: AUC 0.61\nmotion: AUC 0.50\ndescription: AUC 0.63\n(brands never seen)')
    box(2.8, YB, 2.3, HB, '5b. Choose the shot', 'score shot descriptions\nbefore any GPU is spent\nchosen moves: +0.011 after\ngeneration, 10 of 12 photos')
    box(0.1, YB, 2.3, HB, '6. Own ads', 'sent, opened, watched, paid\njoin the signal as rows with\nreal sales outcomes\n(none yet)', GRAY, '#f6f6f6')
    arr(2.4, MT, 2.8, MT); arr(5.1, MT, 5.5, MT); arr(7.8, MT, 8.2, MT); arr(9.55, YT, 9.55, YB + HB); arr(6.65, YT, 6.65, YB + HB); arr(5.5, MB, 5.1, MB); arr(2.8, MB, 2.4, MB); arr(1.25, YB + HB, 1.25, YT, GRAY, (0, (3, 2)))
    arr(8.2, MB, 7.8, MB, GRAY, (0, (3, 2)))
    # no text may leave its box: measure, shrink if needed, fail if it still does not fit
    fig.canvas.draw(); R = fig.canvas.get_renderer(); inv = ax.transData.inverted(); PAD = 0.09
    for x, y, w, t1, t2 in B:
        for t in (t1, t2):
            for _ in range(10):
                b = t.get_window_extent(R).transformed(inv)
                if b.x0 >= x + PAD and b.x1 <= x + w - PAD and b.y0 >= y + PAD: break
                t.set_fontsize(t.get_fontsize() - 0.2)
            else: raise SystemExit('pipeline: text does not fit its box: ' + t.get_text()[:30])
    save(fig, 'pipeline')

def frame(mp4, t, out):
    subprocess.run(['nice', '-n', '15', 'ffmpeg', '-v', 'error', '-y', '-ss', str(t), '-i', mp4, '-frames:v', '1', '-q:v', '3', out], check=True)

# 8. qualitative: base against the slider LoRA over time (pair videos: base left, slider right, 80 px label band on top)
def qual_lora_fig(ids):
    T = [0.1, 1.5, 2.9]; tmp = H + '/_tmp'; os.makedirs(tmp, exist_ok=True); n = len(ids)
    fig = plt.figure(figsize=(7.4, 2.3 * 2 * ((n + 1) // 2) + 0.2)); wr = [1, 1, 1, 0.12, 1, 1, 1]
    gs = fig.add_gridspec(2 * ((n + 1) // 2), 7, width_ratios=wr, wspace=0.03, hspace=0.04)
    for e, cid in enumerate(ids):
        r0, c0 = 2 * (e // 2), 4 * (e % 2)
        for j, t in enumerate(T):
            o = f'{tmp}/{cid}_{j}.jpg'; frame(f'{RUNS}/ads-round2/proof/slider/pairs/{cid}.mp4', t, o)
            im = plt.imread(o)[80:]; w = im.shape[1] // 2
            for k, half in enumerate((im[:, :w], im[:, w:])):
                ax = fig.add_subplot(gs[r0 + k, c0 + j]); ax.imshow(half); ax.set_xticks([]); ax.set_yticks([])
                for s in ax.spines.values(): s.set_visible(False)
                if k == 0 and r0 == 0: ax.set_title(f'$t$ = {t:.1f} s', fontsize=8)
                if j == 0 and c0 == 0: ax.set_ylabel('Base' if k == 0 else 'Slider LoRA', fontsize=8.5, color=INK)
    fig.savefig(f'{H}/qual_lora.jpg', dpi=220, pil_kwargs={'quality': 90}); plt.close(fig); print('wrote qual_lora')

# 9. qualitative: shot choice on the base model (lowest-ranked move against the chosen move)
def qual_choice_fig(photos):
    tmp = H + '/_tmp'; os.makedirs(tmp, exist_ok=True); pc = D['policy_clips']
    src = '/bulk2/runs/arctichack/learn/ads-evalclips/ads1/ads-round2-policy/v0'; n = len(photos)
    fig, axs = plt.subplots(2, n, figsize=(7.4, 7.4 / n * 1280 / 704 * 2 + 0.35), gridspec_kw={'wspace': 0.03, 'hspace': 0.09})
    for i, p in enumerate(photos):
        best = 'hand' if pc[f'{p}__hand']['p'] >= pc[f'{p}__daylight']['p'] else 'daylight'
        for k, m in enumerate(('handheld', best)):
            o = f'{tmp}/{p}__{m}.jpg'; frame(f'{src}/{p}__{m}.mp4', 2.4, o)
            ax = axs[k][i]; ax.imshow(plt.imread(o)); ax.set_xticks([]); ax.set_yticks([])
            for s in ax.spines.values(): s.set_visible(False)
            lab = {'handheld': 'handheld', 'hand': 'hand enters', 'daylight': 'soft daylight'}[m]
            ax.set_xlabel(f"{lab}: {pc[f'{p}__{m}']['p']:.3f}", fontsize=8, color=INK, labelpad=2)
            if i == 0: ax.set_ylabel('Lowest-ranked move' if k == 0 else 'Chosen by outcome critic', fontsize=8.5, color=INK)
    fig.savefig(f'{H}/qual_choice.jpg', dpi=220, pil_kwargs={'quality': 90}); plt.close(fig); print('wrote qual_choice')

for f in (gate_fig, signal_fig, policy_fig, pref_fig, data_fig, loss_fig, pipeline_fig):
    try: f()
    except Exception as e: print('FAILED', f.__name__, repr(e))
try: qual_lora_fig(sys.argv[1].split(','))
except Exception as e: print('FAILED qual_lora', repr(e))
try: qual_choice_fig(sys.argv[2].split(','))
except Exception as e: print('FAILED qual_choice', repr(e))
