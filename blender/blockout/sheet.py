#!/usr/bin/env python3
"""Contact sheet over blockout output folders: per shot first / middle / last frame, edges, depth, with the name. Standard library + ffmpeg.
    python3 sheet.py ROOT --out sheet.jpg [--cols 3] [--cell-h 300]
"""
import argparse, glob, json, os, subprocess, sys

def font():
    for pat in ('/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf', '/usr/share/fonts/**/DejaVuSans*.ttf', '/usr/share/fonts/**/*.ttf'):
        g = glob.glob(pat, recursive=True)
        if g: return g[0]
    return None

def main():
    p = argparse.ArgumentParser(); p.add_argument('root'); p.add_argument('--out', required=True); p.add_argument('--cols', type=int, default=3); p.add_argument('--cell-h', type=int, default=300)
    a = p.parse_args()
    dirs = sorted(d for d in glob.glob(os.path.join(a.root, '*')) if os.path.exists(os.path.join(d, 'meta.json')))
    if not dirs: raise SystemExit('no blockout folders in ' + a.root)
    order = os.path.join(a.root, 'order.json')
    if os.path.exists(order):
        names = json.load(open(order)); dirs.sort(key=lambda d: names.index(os.path.basename(d)) if os.path.basename(d) in names else 999)
    f = font()
    strips = []
    for d in dirs:
        m = json.load(open(os.path.join(d, 'meta.json')))
        cw = int(round(a.cell_h * m['width'] / m['height'] / 2) * 2)
        imgs = ['frame0.png', 'frame_mid.png', 'frame_last.png', 'edges0.png', 'depth0.png']
        ins = []
        for i in imgs: ins += ['-i', os.path.join(d, i)]
        label = '%s   %dx%d  %d f @ %d' % (os.path.basename(d), m['width'], m['height'], m['frames'], m['fps'])
        fc = ''.join('[%d]scale=%d:%d[s%d];' % (i, cw, a.cell_h, i) for i in range(5)) + ''.join('[s%d]' % i for i in range(5)) + 'hstack=inputs=5,pad=iw+8:ih+34:4:30:color=0x101010'
        if f:
            fc += ",drawtext=fontfile=%s:text='%s':x=8:y=7:fontsize=17:fontcolor=white" % (f, label.replace(':', '\\:'))
        s = os.path.join(d, 'strip.png')
        subprocess.run(['ffmpeg', '-y', '-loglevel', 'error'] + ins + ['-filter_complex', fc, '-frames:v', '1', s], check=True)
        strips.append(s)
    cols = min(a.cols, len(strips))
    rows = -(-len(strips) // cols)
    ins = []
    for s in strips: ins += ['-i', s]
    n = len(strips)
    pad = rows * cols - n
    fc = ''
    labels = ['[%d]' % i for i in range(n)]
    if pad:
        fc += '[0]drawbox=c=0x101010:t=fill,split=%d%s;' % (pad, ''.join('[p%d]' % i for i in range(pad)))
        labels += ['[p%d]' % i for i in range(pad)]
    rowl = []
    for r in range(rows):
        seg = labels[r * cols:(r + 1) * cols]
        if len(seg) == 1: fc += '%scopy[r%d];' % (seg[0], r)
        else: fc += '%shstack=inputs=%d[r%d];' % (''.join(seg), len(seg), r)
        rowl.append('[r%d]' % r)
    fc += ('%svstack=inputs=%d' % (''.join(rowl), rows)) if rows > 1 else '%scopy' % rowl[0]
    subprocess.run(['ffmpeg', '-y', '-loglevel', 'error'] + ins + ['-filter_complex', fc, '-frames:v', '1', '-q:v', '3', a.out], check=True)
    print(a.out)

if __name__ == '__main__':
    main()
