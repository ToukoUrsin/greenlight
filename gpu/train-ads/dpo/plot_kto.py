#!/usr/bin/env python
"""loss.jsonl of a KTO run -> loss.png: KTO loss, implied accuracy (w (h - z) > 0, last 50), d per label (moving average)."""
import json, sys
from pathlib import Path
import matplotlib; matplotlib.use('Agg'); import matplotlib.pyplot as plt
run = Path(sys.argv[1]); title = sys.argv[2] if len(sys.argv) > 2 else run.name
rows = [json.loads(l) for l in open(run / 'loss.jsonl') if l.strip()]
def ema(pts, a=0.06):
    e, out, n = 0.0, [], 0
    for s, v in pts: n += 1; e = a * v + (1 - a) * e; out.append((s, e / (1 - (1 - a) ** n)))
    return out
fig, ax = plt.subplots(3, 1, figsize=(9, 9), dpi=150, sharex=True)
ax[0].plot([r['step'] for r in rows], [r['loss'] for r in rows], color='#b9c0c8', lw=0.6)
ax[0].plot(*zip(*ema([(r['step'], r['loss']) for r in rows])), color='#0b6e4f', lw=2); ax[0].axhline(0.5, color='#999', ls='--', lw=0.8); ax[0].set_ylabel('KTO loss')
ax[1].plot([r['step'] for r in rows], [r['implied_acc_mean50'] for r in rows], color='#1f5fa8', lw=1.8); ax[1].axhline(0.5, color='#999', ls='--', lw=0.8)
ax[1].set_ylim(0, 1); ax[1].set_ylabel('implied accuracy\n(last 50)')
for lab, col in (('performer', '#0b6e4f'), ('non_performer', '#c0392b')):
    p = [(r['step'], r['d']) for r in rows if r['label'] == lab]
    if p: ax[2].plot(*zip(*ema(p)), color=col, lw=1.8, label=f'd {lab} (theta - ref)')
ax[2].axhline(0, color='#999', lw=0.8); ax[2].legend(frameon=False); ax[2].set_xlabel('step'); ax[2].set_ylabel('loss change vs base')
ax[0].set_title(title, loc='left', fontsize=11)
for x in ax: x.spines[['top', 'right']].set_visible(False)
fig.tight_layout(); fig.savefig(run / 'loss.png'); print('wrote', run / 'loss.png')
