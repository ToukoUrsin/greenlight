# The pipeline figure (Figure 2 of the paper) redrawn to read on the pitch screen: 1920x1080, large type, few words.
#   python3 gpu/train-ads/figs_slide.py  -> figs/pipeline_slide.png (white), pipeline_slide_t.png (transparent), pipeline_slide.pdf
# Numbers: RUNS/learn/ads-round1/machines.json totals, status/ads-train.md.
import json, os
import matplotlib
matplotlib.use('Agg')
import matplotlib.pyplot as plt
from matplotlib.patches import FancyBboxPatch, FancyArrowPatch
H = os.path.dirname(os.path.abspath(__file__)) + '/figs'
T = json.load(open('/bulk3/runs/arctichack/learn/ads-round1/machines.json'))['totals']
BLUE, ORANGE, GRAY, INK, INK2 = '#257de0', '#f47230', '#8a8a8a', '#191919', '#4d4d4d'
plt.rcParams.update({'font.family': 'DejaVu Sans', 'pdf.fonttype': 42})
fig, ax = plt.subplots(figsize=(12.8, 7.2)); fig.subplots_adjust(0, 0, 1, 1); ax.set_xlim(0, 16); ax.set_ylim(0, 9); ax.axis('off')
W, HH, X, YT, YB = 3.55, 3.3, [0.3, 4.25, 8.2, 12.15], 5.0, 0.75
BOXES = []
def box(x, y, title, body, col=BLUE, fill='#f1f7fe', lw=2.2):
    ax.add_patch(FancyBboxPatch((x, y), W, HH, boxstyle='round,pad=0.02,rounding_size=0.18', fc=fill, ec=col, lw=lw))
    t1 = ax.text(x + W / 2, y + HH - 0.42, title, ha='center', va='top', fontsize=18.5, fontweight='bold', color=INK)
    t2 = ax.text(x + W / 2, y + HH - 1.3, body, ha='center', va='top', fontsize=15.5, color=INK2, linespacing=1.45)
    BOXES.append((x, y, t1, t2))
def arr(x1, y1, x2, y2, col=INK2, ls='-'):
    ax.add_patch(FancyArrowPatch((x1, y1), (x2, y2), arrowstyle='-|>', mutation_scale=26, lw=2.4, color=col, ls=ls, shrinkA=0, shrinkB=0))
box(X[0], YT, 'Find real ads', 'Keenable search\nMeta Ad Library\n10,828 video ads')
box(X[1], YT, 'Label by outcome', 'ran 30+ days: worked\nstopped in 7: did not\nno AI judge')
box(X[2], YT, 'Cut into shots', '1,146 single shots\n328 brands\n40 brands held out')
box(X[3], YT, 'Fine-tune on Verda', f"LTX-2.3 video model\n20 versions, 7 methods\n{T['gpus']} GPUs · {T['gpu_hours_rented']} GPU-hours", ORANGE, '#fef3ec', 3.2)
box(X[3], YB, 'Test against base', 'same photo, same seed\nno version beats\nthe base model yet', ORANGE, '#fef3ec')
box(X[2], YB, 'Train the scorers', 'from the picture: 0.61\nfrom the words: 0.63\nfrom the motion: 0.50')
box(X[1], YB, 'Pick the shot', 'scored before rendering\nbeats a handheld shot\non 10 of 12 products')
box(X[0], YB, 'Our own ads', 'sold or not, by CREEM,\nbecomes the next label\n(none yet)', GRAY, '#f5f5f5')
for i in range(3): arr(X[i] + W + 0.06, YT + HH / 2, X[i + 1] - 0.06, YT + HH / 2)
arr(X[3] + W / 2, YT - 0.06, X[3] + W / 2, YB + HH + 0.06); arr(X[2] + W / 2, YT - 0.06, X[2] + W / 2, YB + HH + 0.06)
arr(X[2] - 0.06, YB + HH / 2, X[1] + W + 0.06, YB + HH / 2); arr(X[1] - 0.06, YB + HH / 2, X[0] + W + 0.06, YB + HH / 2)
arr(X[0] + W / 2, YB + HH + 0.06, X[0] + W / 2, YT - 0.06, GRAY, (0, (4, 3)))
ax.text(8, 0.28, 'Scores are AUC on brands never seen in fitting (0.50 = chance). NVIDIA B200 and RTX PRO 6000 on Verda, 3 December 2026.', ha='center', va='center', fontsize=11.5, color=GRAY)
# no text may leave its box: measure every text against its box with a margin, shrink if needed, fail if it still does not fit
fig.canvas.draw(); R = fig.canvas.get_renderer(); inv = ax.transData.inverted(); PAD = 0.22
for x, y, t1, t2 in BOXES:
    for t in (t1, t2):
        for _ in range(12):
            b = t.get_window_extent(R).transformed(inv)
            if b.x0 >= x + PAD and b.x1 <= x + W - PAD and b.y0 >= y + PAD: break
            t.set_fontsize(t.get_fontsize() - 0.5)
        else: raise SystemExit('text does not fit its box: ' + t.get_text()[:30])
        print(f"fits  {t.get_fontsize():.1f} pt  margin {min(b.x0 - x, x + W - b.x1):.2f}  {t.get_text().splitlines()[0]}")
fig.savefig(H + '/pipeline_slide.png', dpi=150, facecolor='white'); fig.savefig(H + '/pipeline_slide_t.png', dpi=150, transparent=True); fig.savefig(H + '/pipeline_slide.pdf'); print('wrote pipeline_slide')
