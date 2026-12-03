#!/usr/bin/env python3
"""Motion energy per clip: mean absolute difference between consecutive frames (0-255 scale, grey, 240 px wide),
and first-vs-last frame difference. usage: motion.py PROMPTS BASE_DIR LORA_DIR OUT.json"""
import json, os, re, sys
import av, numpy as np
P, A, B, O = sys.argv[1:5]
def by_seed(d):
    return {int(m.group(1)): os.path.join(d, f) for f in os.listdir(d) for m in [re.match(r'.*_(\d+)\.mp4$', f)] if m}
def stats(p):
    fr = [f.to_ndarray(format='gray', width=240, height=416).astype(np.float32) for f in av.open(p).decode(video=0)]
    d = [np.abs(fr[i + 1] - fr[i]).mean() for i in range(len(fr) - 1)]
    return {'frames': len(fr), 'step_diff': round(float(np.mean(d)), 3), 'first_last_diff': round(float(np.abs(fr[-1] - fr[0]).mean()), 3)}
a, b = by_seed(A), by_seed(B); rows = []
for line in open(P):
    if not line.strip(): continue
    s = int(re.search(r'--d (\d+)', line).group(1)); ph = os.path.splitext(os.path.basename(re.search(r'--i (\S+)', line).group(1)))[0]
    mo = 'push-in' if 'push-in' in line else 'arc' if 'arcs' in line else 'light'
    if s in a and s in b: rows.append({'photo': ph, 'motion': mo, 'seed': s, 'base': stats(a[s]), 'lora': stats(b[s])})
m = lambda k, w: round(float(np.mean([r[w][k] for r in rows])), 3)
out = {'n': len(rows), 'mean': {w: {k: m(k, w) for k in ('step_diff', 'first_last_diff')} for w in ('base', 'lora')}, 'rows': rows}
json.dump(out, open(O, 'w'), indent=1); print(json.dumps(out['mean']))
