"""Pixel features from the 4 frames of every clip, at <=160 px. Cached to paper/analysis/pixel.csv.
Features (per clip, mean over the 4 frames unless noted):
  bright   mean luma (0-1)
  sat      mean HSV saturation (0-1)
  colorful Hasler-Suesstrunk colourfulness (on 0-255 RGB)
  contrast std of luma (RMS contrast)
  sharp    mean gradient magnitude of luma (edge density / detail)
  centre   centre-vs-edge saliency proxy: mean gradient magnitude in the centre 50% box / in the rest
  motion   mean abs luma difference between consecutive frames (3 pairs)
Run: nice -n 19 python3 -I pixel.py
"""
import json, os, csv, sys
import numpy as np
from PIL import Image
R = '/bulk3/runs/arctichack/learn'
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'pixel.csv')
DIRS = [R + '/ads-round2/frames', R + '/ads-round1/frames']
clips = [json.loads(l) for f in ('clips.jsonl', 'clips_tiktok.jsonl') for l in open(R + '/ads-round2/' + f) if l.strip()]
done = set()
if os.path.exists(OUT):
    done = {r['clip_id'] for r in csv.DictReader(open(OUT))}
cols = ['clip_id', 'n_frames', 'bright', 'sat', 'colorful', 'contrast', 'sharp', 'centre', 'motion']
new = not os.path.exists(OUT)
fo = open(OUT, 'a', newline=''); w = csv.writer(fo)
if new: w.writerow(cols)
def load(cid, k):
    for d in DIRS:
        p = f'{d}/{cid}_{k}.jpg'
        if os.path.exists(p):
            im = Image.open(p); im.draft('RGB', (160, 160)); im = im.convert('RGB'); im.thumbnail((160, 160))
            return np.asarray(im, dtype=np.float32)
    return None
miss = 0
for i, c in enumerate(clips):
    cid = c['clip_id']
    if cid in done: continue
    fr = [load(cid, k) for k in range(4)]; fr = [f for f in fr if f is not None]
    if not fr:
        miss += 1; w.writerow([cid, 0] + [''] * 7); continue
    shp = fr[0].shape; fr = [f for f in fr if f.shape == shp]
    b, s, cf, ct, sh, ce, lum = [], [], [], [], [], [], []
    for f in fr:
        r, g, bl = f[..., 0], f[..., 1], f[..., 2]
        y = (0.299 * r + 0.587 * g + 0.114 * bl) / 255.0; lum.append(y)
        mx = f.max(-1); mn = f.min(-1); s.append(float(np.where(mx > 0, (mx - mn) / np.maximum(mx, 1e-6), 0).mean()))
        rg = r - g; yb = 0.5 * (r + g) - bl
        cf.append(float(np.sqrt(rg.std() ** 2 + yb.std() ** 2) + 0.3 * np.sqrt(rg.mean() ** 2 + yb.mean() ** 2)))
        b.append(float(y.mean())); ct.append(float(y.std()))
        gy, gx = np.gradient(y); gm = np.hypot(gx, gy); sh.append(float(gm.mean()))
        H, W = y.shape; m = np.zeros_like(y, bool); m[H // 4:3 * H // 4, W // 4:3 * W // 4] = True
        ce.append(float(gm[m].mean() / max(gm[~m].mean(), 1e-6)))
    mo = float(np.mean([np.abs(lum[j + 1] - lum[j]).mean() for j in range(len(lum) - 1)])) if len(lum) > 1 else ''
    w.writerow([cid, len(fr)] + [round(float(np.mean(v)), 5) for v in (b, s, cf, ct, sh, ce)] + [mo if mo == '' else round(mo, 5)])
    if i % 250 == 0: fo.flush(); print(i, file=sys.stderr, flush=True)
fo.close(); print('missing frames for', miss, 'clips')
