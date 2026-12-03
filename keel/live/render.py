#!/usr/bin/env python3
"""live/render.py [cast] [out.mp4] [--card live/demo/card.json] : asciinema cast of the demo window -> mp4 (pyte + PIL + ffmpeg).
Real time until the keel side is done (compressed only if that is longer than --head seconds, the factor is shown), then the wait
for the plain side is fast-forwarded with a visible 'xN' tag (never cut), then the final card is held 6 s."""
import json, os, subprocess, sys
import pyte
from PIL import Image, ImageDraw, ImageFont

HERE = os.path.dirname(os.path.abspath(__file__))
args = [a for a in sys.argv[1:] if not a.startswith('--')]
opt = lambda k, d: sys.argv[sys.argv.index(k) + 1] if k in sys.argv else d
cast = args[0] if args else HERE + '/demo/pair.cast'; out = args[1] if len(args) > 1 else HERE + '/demo/pair.mp4'
card = json.load(open(opt('--card', HERE + '/demo/card.json')))
head_s = float(opt('--head', 75)); tail_s = float(opt('--tail', 20)); fps = int(opt('--fps', 10))
if '--card' in sys.argv: args = [a for a in args if a != opt('--card', '')]
lines = open(cast).read().split('\n'); hdr = json.loads(lines[0]); ev = [json.loads(l) for l in lines[1:] if l.strip()]
ev = [(e[0], e[2]) for e in ev if e[1] == 'o']
cols, rows = hdr['width'], hdr['height']; T = ev[-1][0]
# when did the start key land / the keel side finish, in cast time: the card says how long each side took
t_go = next((t for t, d in ev if 'time to done' in d), 0.0)
t_keel = min(T, t_go + card['time_keel'] + 2.0)
s1 = max(1.0, (t_keel - 0) / head_s); s2 = max(1.0, (T - t_keel - 6.0) / tail_s)
F = ImageFont.truetype('/usr/share/fonts/truetype/dejavu/DejaVuSansMono.ttf', 14); FB = ImageFont.truetype('/usr/share/fonts/truetype/dejavu/DejaVuSansMono-Bold.ttf', 14)
BIG = ImageFont.truetype('/usr/share/fonts/truetype/dejavu/DejaVuSansMono-Bold.ttf', 30)
cw = int(round(F.getlength('M'))); ch = 18; W, H = cols * cw + 8, rows * ch + 8; W += W % 2; H += H % 2
NAMED = dict(black='#000000', red='#cd3131', green='#0dbc79', brown='#e5e510', blue='#2472c8', magenta='#bc3fbc', cyan='#11a8cd', white='#e5e5e5', default=None,
             brightblack='#666666', brightred='#f14c4c', brightgreen='#23d18b', brightbrown='#f5f543', brightblue='#3b8eea', brightmagenta='#d670d6', brightcyan='#29b8db', brightwhite='#ffffff')
def col(c, dflt):
    if c in NAMED: return NAMED[c] or dflt
    return '#' + c if len(c) == 6 else dflt
class Scr(pyte.Screen):
    # pyte 0.8 clamps a cursor that sits BELOW the scroll region into the region on every line feed and then scrolls
    # the region (tmux sets a region for a pane, then draws another pane below it): that put a stray "h" from the
    # card on the pane border. A real terminal just moves the cursor down; do the same.
    def index(self):
        top, bottom = self.margins or (0, self.lines - 1)
        if top <= self.cursor.y <= bottom: return super().index()
        if self.cursor.y < self.lines - 1: self.cursor.y += 1
    def reverse_index(self):
        top, bottom = self.margins or (0, self.lines - 1)
        if top <= self.cursor.y <= bottom: return super().reverse_index()
        if self.cursor.y > 0: self.cursor.y -= 1
scr = Scr(cols, rows); st = pyte.Stream(scr)
def frame(tag=None):
    im = Image.new('RGB', (W, H), '#0c0c0c'); d = ImageDraw.Draw(im)
    for y in range(rows):
        row = scr.buffer[y]; x = 0
        while x < cols:
            c = row[x]; fg = col(c.fg, '#d0d0d0'); bg = col(c.bg, None)
            if c.reverse: fg, bg = (bg or '#0c0c0c'), fg
            x2 = x; txt = ''
            while x2 < cols:   # run of cells with the same style
                c2 = row[x2]; f2 = col(c2.fg, '#d0d0d0'); b2 = col(c2.bg, None)
                if c2.reverse: f2, b2 = (b2 or '#0c0c0c'), f2
                if (f2, b2, c2.bold) != (fg, bg, c.bold): break
                txt += c2.data or ' '; x2 += 1
            if bg: d.rectangle([4 + x * cw, 4 + y * ch, 4 + x2 * cw, 4 + (y + 1) * ch], fill=bg)
            if txt.strip():
                for i, g in enumerate(txt):   # per glyph: keeps the grid exact for symbols the font draws wider
                    if g != ' ': d.text((4 + (x + i) * cw, 4 + y * ch + 1), g, font=FB if c.bold else F, fill=fg)
            x = x2
    if tag:
        tw = BIG.getlength(tag); d.rectangle([W - tw - 40, 10, W - 12, 56], fill='#b58900'); d.text((W - tw - 26, 14), tag, font=BIG, fill='#000000')
    return im
ff = subprocess.Popen(['ffmpeg', '-loglevel', 'error', '-y', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-s', '%dx%d' % (W, H), '-r', str(fps), '-i', '-', '-c:v', 'libx264', '-preset', 'veryfast',
                       '-pix_fmt', 'yuv420p', '-crf', '23', '-threads', '4', out], stdin=subprocess.PIPE)
i = 0; n = 0; vt = 0.0   # vt = cast time of the next frame
while vt <= T:
    while i < len(ev) and ev[i][0] <= vt: st.feed(ev[i][1]); i += 1
    sp = s1 if vt < t_keel else s2
    tag = ('x%d' % round(sp)) if sp >= 1.5 else None
    if vt >= t_keel and vt < T - 6.0 and tag: tag += '  waiting for the plain side'
    ff.stdin.write(frame(tag).tobytes()); n += 1; vt += sp / fps
while i < len(ev): st.feed(ev[i][1]); i += 1
last = frame().tobytes()
for _ in range(6 * fps): ff.stdin.write(last); n += 1
ff.stdin.close(); ff.wait()
print(json.dumps(dict(out=out, seconds=round(n / fps, 1), frames=n, cast_seconds=round(T, 1), head_speed=round(s1, 2), tail_speed=round(s2, 2), keel_done_at=round(t_keel, 1), size='%dx%d' % (W, H))))
