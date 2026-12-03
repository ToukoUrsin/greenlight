#!/usr/bin/env python3
"""Real business product photos -> 480x832 portrait frames. Wide or square shots are fitted to the width and padded
top/bottom with the mean colour of their own top/bottom edge (packshots on plain backgrounds stay whole);
tall shots are cover-cropped.  usage: prep_biz.py SRC_DIR OUT_DIR"""
import os, sys
from PIL import Image, ImageStat
src, out = sys.argv[1:3]; os.makedirs(out, exist_ok=True)
W, H = 480, 832
for f in sorted(os.listdir(src)):
    if not f.lower().endswith(('.jpg', '.png', '.jpeg')): continue
    im = Image.open(os.path.join(src, f)).convert('RGB'); w, h = im.size
    if w / h > 0.7:
        nh = round(h * W / w); im2 = im.resize((W, nh), Image.LANCZOS)
        top = tuple(int(c) for c in ImageStat.Stat(im2.crop((0, 0, W, 6))).mean)
        bot = tuple(int(c) for c in ImageStat.Stat(im2.crop((0, nh - 6, W, nh))).mean)
        can = Image.new('RGB', (W, H), top); y = (H - nh) // 2
        can.paste(Image.new('RGB', (W, H - y - nh), bot), (0, y + nh)); can.paste(im2, (0, y))
    else:
        s = max(W / w, H / h); im2 = im.resize((round(w * s), round(h * s)), Image.LANCZOS)
        x = (im2.width - W) // 2; y = (im2.height - H) // 2; can = im2.crop((x, y, x + W, y + H))
    can.save(os.path.join(out, os.path.splitext(f)[0] + '.jpg'), quality=95)
print(len(os.listdir(out)))
