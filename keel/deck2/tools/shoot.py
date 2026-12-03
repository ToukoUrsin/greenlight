#!/usr/bin/env python3
"""deck2/tools/shoot.py: screenshot every step at 1920x1080 (one headless chromium, software GL), contact sheet, PDF fallback.
    python3 deck2/tools/shoot.py [--build] [--steps 1,5,8] [--only s04,qa,pair] [--half] [--small]
    On a shared box: nice -n 15 taskset -c 0-3 python3 deck2/tools/shoot.py"""
import json, os, subprocess, sys, time
from PIL import Image, ImageDraw
from playwright.sync_api import sync_playwright
HERE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
if '--build' in sys.argv: subprocess.check_call([sys.executable, HERE + '/build.py'])
s = open(HERE + '/js/data.js').read(); D = json.loads(s[s.index('window.DECK = ') + 14:].rstrip().rstrip(';'))
N = len(D['steps']); only = None
if '--steps' in sys.argv: only = [int(x) for x in sys.argv[sys.argv.index('--steps') + 1].split(',')]
W, Hh = (960, 540) if '--half' in sys.argv else (1366, 768) if '--small' in sys.argv else (1920, 1080)
PFX = 'small-' if '--small' in sys.argv else ''
os.makedirs(HERE + '/shots', exist_ok=True)
jobs = [('s%02d.png' % k, 'step=%d' % k) for k in range(1, N + 1) if not only or k in only]
if not only: jobs += [('proof.png', 'step=3&proof=1'), ('qa.png', 'step=3&qa=1'), ('pair.png', 'step=3&pair=1'), ('lite.png', 'step=4&lite=1')]
if '--only' in sys.argv:   # by file name: --only s04,s07,qa,pair
    pick = set(sys.argv[sys.argv.index('--only') + 1].split(',')); jobs = [j for j in jobs if j[0][:-4] in pick]
errs = []
with sync_playwright() as p:
    b = p.chromium.launch(headless=True, args=['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--allow-file-access-from-files', '--hide-scrollbars'])
    pg = b.new_page(viewport={'width': W, 'height': Hh}); pg.on('console', lambda m: errs.append(m.text) if m.type == 'error' else None); pg.on('pageerror', lambda e: errs.append(str(e)))
    for out, q in jobs:
        t = time.time(); pg.goto('file://' + HERE + '/index.html?still=1&' + q, timeout=120000, wait_until='domcontentloaded')
        try: pg.wait_for_function('window.__ready === true', timeout=240000)
        except Exception as e: errs.append('timeout ' + q)
        pg.wait_for_timeout(250); pg.screenshot(path=HERE + '/shots/' + PFX + out, timeout=240000); print(out, '%.1fs' % (time.time() - t), flush=True)
    b.close()
for e in sorted(set(errs))[:12]: print('ERR', e[:300])
names = ['s%02d.png' % k for k in range(1, N + 1)] + ['proof.png', 'qa.png', 'pair.png', 'lite.png']
if not only and W == 1920 and all(os.path.exists(HERE + '/shots/' + n) for n in names):
    ims = [Image.open(HERE + '/shots/' + n).convert('RGB') for n in names]; cols, tw, th = 4, 640, 360; rows = (len(ims) + cols - 1) // cols
    sheet = Image.new('RGB', (cols * tw, rows * th), (0, 0, 0)); dr = ImageDraw.Draw(sheet)
    for k, im in enumerate(ims):
        x, y = (k % cols) * tw, (k // cols) * th; sheet.paste(im.resize((tw, th), Image.LANCZOS), (x, y)); dr.text((x + 8, y + 6), names[k][:-4], fill=(120, 120, 130))
    sheet.save(HERE + '/shots/contact.png')
    ims[0].save(HERE + '/keel-deck2.pdf', save_all=True, append_images=ims[1:N], resolution=144)
    print('contact.png %dx%d; keel-deck2.pdf %d pages' % (sheet.width, sheet.height, N))
