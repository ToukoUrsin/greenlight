#!/usr/bin/env python3
"""deck/tools/shoot.py: build, screenshot every step headless (1920x1080 and 1366x768), contact.png, keel-deck.pdf.
    python3 deck/tools/shoot.py [--nobuild]"""
import glob, json, os, subprocess, sys
from concurrent.futures import ThreadPoolExecutor
from PIL import Image, ImageDraw, ImageFont
HERE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
if '--nobuild' not in sys.argv: subprocess.check_call([sys.executable, HERE + '/build.py'])
s = open(HERE + '/js/data.js').read(); D = json.loads(s[s.index('window.DECK = ') + 14:].rstrip().rstrip(';'))
N = len(D['steps'])
exe = (sorted(glob.glob(os.path.expanduser('~/.cache/ms-playwright/chromium_headless_shell-*/chrome-*/headless_shell')) + glob.glob(os.path.expanduser('~/.cache/ms-playwright/chromium_headless_shell-*/chrome-*/chrome-headless-shell'))) or ['/usr/bin/google-chrome'])[-1]
os.makedirs(HERE + '/shots/small', exist_ok=True)
def shot(a):
    out, q, w, h = a
    cmd = [exe, '--headless', '--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--hide-scrollbars', '--allow-file-access-from-files', '--window-size=%d,%d' % (w, h), '--virtual-time-budget=5000', '--screenshot=' + out, 'file://' + HERE + '/index.html?still=1&present=1&' + q]
    r = subprocess.run(cmd, capture_output=True, text=True, timeout=240)
    return out if os.path.exists(out) else 'FAILED ' + out + ' ' + r.stderr[-300:]
jobs = []
for i in range(1, N + 1):
    jobs.append((HERE + '/shots/s%02d.png' % i, 'step=%d' % i, 1920, 1080)); jobs.append((HERE + '/shots/small/s%02d.png' % i, 'step=%d' % i, 1366, 768))
st = [k for k, x in enumerate(D['steps']) if x['id'] == 'l2'][0] + 1
jobs.append((HERE + '/shots/proof.png', 'step=%d&proof=1' % st, 1920, 1080)); jobs.append((HERE + '/shots/notes.png', 'step=%d&notes=1' % st, 1920, 1080))
jobs.append((HERE + '/shots/qa.png', 'step=%d&ov=q' % st, 1920, 1080)); jobs.append((HERE + '/shots/gfx.png', 'step=%d&ov=g' % st, 1920, 1080))
cl = [k for k, x in enumerate(D['steps']) if x.get('clip')]
if cl: jobs.append((HERE + '/shots/take.png', 'step=%d&ov=v' % (cl[0] + 1), 1920, 1080))
with ThreadPoolExecutor(8) as ex: res = list(ex.map(shot, jobs))
bad = [r for r in res if r.startswith('FAILED')]
for b in bad: print(b)
ims = [Image.open(HERE + '/shots/s%02d.png' % i).convert('RGB') for i in range(1, N + 1)]
cl = [k for k, x in enumerate(D['steps']) if x.get('clip')]; cols = 3; tw, th = 640, 360; rows = (N + 5 + cols - 1) // cols
sheet = Image.new('RGB', (cols * tw, rows * th), (0, 0, 0)); dr = ImageDraw.Draw(sheet)
XT = [('proof.png', 'proof (Enter)'), ('notes.png', 'notes (N)'), ('qa.png', 'questions (Q)'), ('gfx.png', 'chart (G)')] + ([('take.png', 'terminal take (V)')] if cl else [])
extra = [Image.open(HERE + '/shots/' + f).convert('RGB') for f, _ in XT]
for k, im in enumerate(ims + extra):
    sheet.paste(im.resize((tw, th), Image.LANCZOS), ((k % cols) * tw, (k // cols) * th))
    dr.rectangle([(k % cols) * tw, (k // cols) * th, (k % cols) * tw + 150, (k // cols) * th + 22], fill=(0, 0, 0)); dr.text(((k % cols) * tw + 6, (k // cols) * th + 5), ('step %d' % (k + 1)) if k < N else XT[k - N][1], fill=(255, 255, 255))
sheet.save(HERE + '/contact.png'); sheet.save(HERE + '/shots/contact.png')
ims[0].save(HERE + '/keel-deck.pdf', save_all=True, append_images=ims[1:] + extra[:1], resolution=144)
print('%d steps shot; contact.png %dx%d; keel-deck.pdf %d pages; failures %d' % (N, sheet.width, sheet.height, N + 1, len(bad)))
