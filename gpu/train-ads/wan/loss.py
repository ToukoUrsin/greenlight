#!/usr/bin/env python3
"""Loss curve from musubi's tensorboard logs -> JSON + PNG.  usage: loss.py LOGDIR OUT_JSON OUT_PNG [TITLE]"""
import glob, json, sys
from tensorboard.backend.event_processing.event_accumulator import EventAccumulator
logdir, oj, op = sys.argv[1:4]
pts = {}
for f in sorted(glob.glob(logdir + '/**/events.out.tfevents.*', recursive=True)):
    ea = EventAccumulator(f); ea.Reload()
    for tag in ea.Tags().get('scalars', []):
        for e in ea.Scalars(tag): pts.setdefault(tag, []).append([e.step, e.value])
json.dump(pts, open(oj, 'w'))
cur = pts.get('loss/current', []); avg = pts.get('loss/average', [])
try:
    import matplotlib; matplotlib.use('Agg'); import matplotlib.pyplot as plt
    fig, ax = plt.subplots(figsize=(8, 4.5), dpi=150)
    ax.plot([p[0] for p in cur], [p[1] for p in cur], color='#9db4c0', lw=0.8, label='loss per step')
    ax.plot([p[0] for p in avg], [p[1] for p in avg], color='#1f4e5f', lw=2, label='moving average')
    ax.set_xlabel('step'); ax.set_ylabel('flow-matching loss'); ax.set_title(sys.argv[4] if len(sys.argv) > 4 else 'Wan 2.2 I2V-A14B LoRA')
    for s in ('top', 'right'): ax.spines[s].set_visible(False)
    ax.legend(frameon=False); fig.tight_layout(); fig.savefig(op)
except Exception as e:
    print('no png:', e)
print(json.dumps({k: len(v) for k, v in pts.items()}))
