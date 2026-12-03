#!/usr/bin/env python3
"""Loss curve from musubi's tensorboard logs -> JSON + PNG.  usage: loss.py LOGDIR OUT_JSON OUT_PNG [NAME]
The per-step flow-matching loss depends mostly on the noise level drawn at that step, so a flat, noisy curve is normal.
The honest reading is the mean of the first third of steps against the last third (written into summary)."""
import glob, json, sys
from tensorboard.backend.event_processing.event_accumulator import EventAccumulator
logdir, oj, op = sys.argv[1:4]; name = sys.argv[4] if len(sys.argv) > 4 else 'gl-wan-v1'
pts = {}
for f in sorted(glob.glob(logdir + '/**/events.out.tfevents.*', recursive=True)):
    ea = EventAccumulator(f); ea.Reload()
    for tag in ea.Tags().get('scalars', []):
        for e in ea.Scalars(tag): pts.setdefault(tag, []).append([e.step, e.value])
cur = sorted(pts.get('loss/current', [])); avg = sorted(pts.get('loss/average', []))
def m(xs): return round(sum(x[1] for x in xs) / len(xs), 4) if xs else None
n = len(cur); t = max(1, n // 3); k = max(1, n // 10)
summ = {'steps': n, 'first_third_mean': m(cur[:t]), 'last_third_mean': m(cur[-t:]), 'first_10pct_mean': m(cur[:k]), 'last_10pct_mean': m(cur[-k:]),
        'min': round(min(x[1] for x in cur), 4) if cur else None, 'max': round(max(x[1] for x in cur), 4) if cur else None,
        'note': 'per-step loss mostly reflects the noise level drawn at that step; compare the first-third and last-third means, not single steps'}
if summ['first_third_mean'] and summ['last_third_mean']:
    d = summ['last_third_mean'] - summ['first_third_mean']; summ['change_pct'] = round(100 * d / summ['first_third_mean'], 1)
json.dump({**pts, 'summary': summ}, open(oj, 'w'))
try:
    import matplotlib; matplotlib.use('Agg'); import matplotlib.pyplot as plt
    fig, ax = plt.subplots(figsize=(8, 4.5), dpi=150)
    ax.plot([p[0] for p in cur], [p[1] for p in cur], color='#9db4c0', lw=0.8, label='loss per step')
    ax.plot([p[0] for p in avg], [p[1] for p in avg], color='#1f4e5f', lw=2, label='running average')
    if n >= 3:
        ax.hlines([summ['first_third_mean']], cur[0][0], cur[t-1][0], colors='#c0392b', lw=1.5, label=f"first third mean {summ['first_third_mean']:.4f}")
        ax.hlines([summ['last_third_mean']], cur[-t][0], cur[-1][0], colors='#27ae60', lw=1.5, label=f"last third mean {summ['last_third_mean']:.4f}")
    ax.set_xlabel('step'); ax.set_ylabel('flow-matching loss')
    fig.suptitle(f'{name}: Wan 2.2 I2V-A14B LoRA, round 1 (clips picked by a stand-in judge score, not sales)', fontsize=10)
    ax.set_title('per-step loss swings with the noise level drawn; read the thirds, not single steps', fontsize=8, color='#555')
    for s in ('top', 'right'): ax.spines[s].set_visible(False)
    ax.legend(frameon=False, fontsize=7); fig.tight_layout(); fig.savefig(op)
except Exception as e:
    print('no png:', e)
print(json.dumps(summ))
