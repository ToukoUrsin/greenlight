#!/usr/bin/env python
"""loss.jsonl of a DPO run -> loss.png: DPO loss, implied accuracy (share of pairs with d_w < d_l, moving 50), and d_w, d_l."""
import json, sys
from pathlib import Path
import matplotlib; matplotlib.use('Agg'); import matplotlib.pyplot as plt

run = Path(sys.argv[1]); title = sys.argv[2] if len(sys.argv) > 2 else run.name
rows = [json.loads(l) for l in open(run / 'loss.jsonl') if l.strip()]
st = [r['step'] for r in rows]
def ema(xs, a=0.04):
    e, out = 0.0, []
    for i, v in enumerate(xs): e = a * v + (1 - a) * e; out.append(e / (1 - (1 - a) ** (i + 1)))
    return out
fig, ax = plt.subplots(3, 1, figsize=(9, 9), dpi=150, sharex=True)
ax[0].plot(st, [r['loss'] for r in rows], color='#b9c0c8', lw=0.6, label='per pair'); ax[0].plot(st, ema([r['loss'] for r in rows]), color='#0b6e4f', lw=2, label='moving average')
ax[0].axhline(0.6931, color='#999', ls='--', lw=0.8, label='log 2 (no preference)'); ax[0].set_ylabel('DPO loss'); ax[0].legend(frameon=False)
ax[1].plot(st, [r['implied_acc_mean50'] for r in rows], color='#1f5fa8', lw=1.8); ax[1].axhline(0.5, color='#999', ls='--', lw=0.8)
ax[1].set_ylabel('implied accuracy\n(d_w < d_l, last 50)'); ax[1].set_ylim(0, 1)
ax[2].plot(st, ema([r['d_w'] for r in rows]), color='#0b6e4f', lw=1.8, label='d_w performer (theta - ref)')
ax[2].plot(st, ema([r['d_l'] for r in rows]), color='#c0392b', lw=1.8, label='d_l non-performer (theta - ref)')
ax[2].axhline(0, color='#999', lw=0.8); ax[2].set_ylabel('loss change vs base\n(moving average)'); ax[2].legend(frameon=False); ax[2].set_xlabel('pair step')
ax[0].set_title(title, loc='left', fontsize=11)
for x in ax: x.spines[['top', 'right']].set_visible(False)
fig.tight_layout(); fig.savefig(run / 'loss.png'); print('wrote', run / 'loss.png')
