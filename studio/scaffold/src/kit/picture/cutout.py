#!/usr/bin/env python3
"""Cut the product out of a photo for the picture kit (2.5D parallax, light sweep, product wipe).

  python3 cutout.py IN.jpg OUTDIR [--name NAME] [--rect x0,y0,x1,y1] [--keep 1] [--grow 0]

Writes OUTDIR/NAME-cut.png   (RGBA, same size as the photo, product only, soft 1-2 px edge)
       OUTDIR/NAME-plate.jpg (the photo with the product painted out: the background layer)
       OUTDIR/NAME-cut.json  ({w, h, bbox:[x0,y0,x1,y1] normalised 0..1, centre:[x,y], method})
Uses rembg when it is installed; otherwise a colour-distance threshold against the border colour,
refined with OpenCV GrabCut. Works best on a product on a plain or studio background.
--rect limits the subject to a box (normalised 0..1) when the photo has props around it.
--keep N keeps the N largest pieces (default 1; 0 keeps every piece, e.g. bar plus broken squares).
Look at NAME-cut.png before you use it: a bad edge is worse than no cut-out.
"""
import argparse, json, os, sys
import numpy as np
import cv2

ap = argparse.ArgumentParser()
ap.add_argument('src'); ap.add_argument('outdir')
ap.add_argument('--name'); ap.add_argument('--rect'); ap.add_argument('--keep', type=int, default=1)
ap.add_argument('--grow', type=int, default=0, help='px to grow (+) or shrink (-) the mask at full size')
ap.add_argument('--no-rembg', action='store_true')
a = ap.parse_args()
name = a.name or os.path.splitext(os.path.basename(a.src))[0]
os.makedirs(a.outdir, exist_ok=True)
img = cv2.imread(a.src, cv2.IMREAD_COLOR)
if img is None: sys.exit('cannot read ' + a.src)
H, W = img.shape[:2]
s = min(1.0, 1024 / max(H, W))
small = cv2.resize(img, (int(W * s), int(H * s)), interpolation=cv2.INTER_AREA)
h, w = small.shape[:2]
method = None
mask = None

if not a.no_rembg:
    try:
        from rembg import remove  # type: ignore
        from PIL import Image
        rgba = np.array(remove(Image.open(a.src).convert('RGB')))
        full = rgba[:, :, 3].astype(np.float32) / 255.0
        method = 'rembg'
    except Exception:
        full = None
else:
    full = None

if full is None:
    lab = cv2.cvtColor(small, cv2.COLOR_BGR2LAB).astype(np.float32)
    b = max(4, int(min(h, w) * 0.02))
    border = np.concatenate([lab[:b].reshape(-1, 3), lab[-b:].reshape(-1, 3), lab[:, :b].reshape(-1, 3), lab[:, -b:].reshape(-1, 3)])
    bg = np.median(border, axis=0)
    # the background may have a gradient (studio light): model it as a smooth plane from heavy blur of the border-matched pixels
    # shadows on the table are darker but the same hue: count darkening at a third, so the cut stops at the product edge
    dl = lab[:, :, 0] - bg[0]
    dl = np.where(dl > 0, dl, dl * 0.33)
    d = np.sqrt(dl ** 2 + (lab[:, :, 1] - bg[1]) ** 2 + (lab[:, :, 2] - bg[2]) ** 2)
    # threshold just above the border's own spread, so a white label on a cream table still counts as product
    dborder = np.concatenate([d[:b].ravel(), d[-b:].ravel(), d[:, :b].ravel(), d[:, -b:].ravel()])
    thr = float(np.percentile(dborder, 99.5)) + 2.5
    d = cv2.GaussianBlur(d, (0, 0), 1.5)
    th = (d > thr).astype(np.uint8) * 255
    th = cv2.morphologyEx(th, cv2.MORPH_CLOSE, np.ones((9, 9), np.uint8))
    th = cv2.morphologyEx(th, cv2.MORPH_OPEN, np.ones((5, 5), np.uint8))
    if a.rect:
        x0, y0, x1, y1 = [float(v) for v in a.rect.split(',')]
        r = np.zeros_like(th); r[int(y0 * h):int(y1 * h), int(x0 * w):int(x1 * w)] = 255
        th = cv2.bitwise_and(th, r)
    n, lbl, stats, _ = cv2.connectedComponentsWithStats(th)
    order = sorted(range(1, n), key=lambda i: -stats[i, cv2.CC_STAT_AREA])
    keep = order if a.keep == 0 else order[:a.keep]
    keep = [i for i in keep if stats[i, cv2.CC_STAT_AREA] > 0.002 * h * w]
    th = np.isin(lbl, keep).astype(np.uint8) * 255
    # fill holes (white labels on a light background)
    ff = th.copy(); m2 = np.zeros((h + 2, w + 2), np.uint8); cv2.floodFill(ff, m2, (0, 0), 255)
    th = th | cv2.bitwise_not(ff)
    gc = np.full((h, w), cv2.GC_BGD, np.uint8)
    ring = cv2.dilate(th, np.ones((31, 31), np.uint8))
    gc[ring > 0] = cv2.GC_PR_BGD
    gc[th > 0] = cv2.GC_PR_FGD
    gc[cv2.erode(th, np.ones((21, 21), np.uint8)) > 0] = cv2.GC_FGD
    try:
        bgm = np.zeros((1, 65), np.float64); fgm = np.zeros((1, 65), np.float64)
        cv2.grabCut(small, gc, None, bgm, fgm, 6, cv2.GC_INIT_WITH_MASK)
        m = np.where((gc == cv2.GC_FGD) | (gc == cv2.GC_PR_FGD), 255, 0).astype(np.uint8)
        method = 'threshold+grabcut'
    except Exception:
        m = th; method = 'threshold'
    n, lbl, stats, _ = cv2.connectedComponentsWithStats(m)
    order = sorted(range(1, n), key=lambda i: -stats[i, cv2.CC_STAT_AREA])
    keep = order if a.keep == 0 else order[:max(1, a.keep)]
    keep = [i for i in keep if stats[i, cv2.CC_STAT_AREA] > 0.002 * h * w]
    m = np.isin(lbl, keep).astype(np.uint8) * 255
    ff = m.copy(); m2 = np.zeros((h + 2, w + 2), np.uint8); cv2.floodFill(ff, m2, (0, 0), 255)
    m = m | cv2.bitwise_not(ff)
    m = cv2.morphologyEx(m, cv2.MORPH_OPEN, np.ones((3, 3), np.uint8))
    full = cv2.resize(m, (W, H), interpolation=cv2.INTER_LINEAR).astype(np.float32) / 255.0
    full = cv2.GaussianBlur(full, (0, 0), max(1.0, 1.2 / s))
    full = np.clip((full - 0.5) * 2.2 + 0.5, 0, 1)

if a.grow:
    k = np.ones((abs(a.grow) * 2 + 1,) * 2, np.uint8)
    u = (full * 255).astype(np.uint8)
    u = cv2.dilate(u, k) if a.grow > 0 else cv2.erode(u, k)
    full = u.astype(np.float32) / 255.0

alpha = (full * 255).astype(np.uint8)
rgba = cv2.cvtColor(img, cv2.COLOR_BGR2BGRA); rgba[:, :, 3] = alpha
cv2.imwrite(os.path.join(a.outdir, name + '-cut.png'), rgba)

# plate: paint the product out so the background can move on its own
# inpaint at low resolution: the fill takes the surface's average tone and gradient, no streaks, no halo
ts = 192 / max(H, W)
tw_, th_ = max(8, int(W * ts)), max(8, int(H * ts))
tiny = cv2.resize(img, (tw_, th_), interpolation=cv2.INTER_AREA)
mt = cv2.resize(alpha, (tw_, th_), interpolation=cv2.INTER_AREA)
mt = (mt > 8).astype(np.uint8) * 255
# also paint out the product's own cast shadow (darker table next to it): the kit draws a new, moving shadow
labt = cv2.cvtColor(tiny, cv2.COLOR_BGR2LAB).astype(np.float32)
bt = max(2, int(min(th_, tw_) * 0.03))
bord = np.concatenate([labt[:bt].reshape(-1, 3), labt[-bt:].reshape(-1, 3), labt[:, :bt].reshape(-1, 3), labt[:, -bt:].reshape(-1, 3)])
bgt = np.median(bord, axis=0)
dt = np.linalg.norm(labt - bgt, axis=2)
dbt = np.linalg.norm(bord - bgt, axis=1)
near = cv2.dilate(mt, np.ones((9, 9), np.uint8))
sh = ((dt > float(np.percentile(dbt, 98)) + 1.5) & (near > 0)).astype(np.uint8) * 255
mt = cv2.dilate(mt | sh, np.ones((5, 5), np.uint8))
filled = cv2.inpaint(tiny, mt, 6, cv2.INPAINT_TELEA)
filled = cv2.GaussianBlur(filled, (0, 0), 1.2)
big = cv2.resize(filled, (W, H), interpolation=cv2.INTER_CUBIC)
# keep the photo's own grain on the fill so it does not look like a smudge
hf = img.astype(np.float32) - cv2.GaussianBlur(img, (0, 0), 3).astype(np.float32)
bb = max(8, int(min(H, W) * 0.03))
sd = float(np.std(np.concatenate([hf[:bb].ravel(), hf[-bb:].ravel()])))
rng = np.random.default_rng(7)
grain = cv2.GaussianBlur(rng.normal(0, 1, (H, W)).astype(np.float32), (0, 0), 0.7)
grain = (grain / (grain.std() + 1e-6) * sd * 0.9)[:, :, None]
big = np.clip(big.astype(np.float32) + grain, 0, 255)
mb = cv2.resize(mt, (W, H), interpolation=cv2.INTER_LINEAR).astype(np.float32) / 255.0
mb = cv2.GaussianBlur(mb, (0, 0), max(W, H) / 192 * 1.5).reshape(H, W, 1)
plate = (img.astype(np.float32) * (1 - mb) + big.astype(np.float32) * mb).astype(np.uint8)
cv2.imwrite(os.path.join(a.outdir, name + '-plate.jpg'), plate, [cv2.IMWRITE_JPEG_QUALITY, 92])

ys, xs = np.where(alpha > 128)
bbox = [float(xs.min() / W), float(ys.min() / H), float(xs.max() / W), float(ys.max() / H)] if len(xs) else [0, 0, 1, 1]
info = {'w': W, 'h': H, 'bbox': [round(v, 4) for v in bbox], 'centre': [round((bbox[0] + bbox[2]) / 2, 4), round((bbox[1] + bbox[3]) / 2, 4)], 'method': method}
json.dump(info, open(os.path.join(a.outdir, name + '-cut.json'), 'w'))
print(json.dumps({'name': name, **info}))
