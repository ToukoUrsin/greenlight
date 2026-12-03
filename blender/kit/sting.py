"""Logo / wordmark sting: extruded type (and an SVG logo if given) in brushed metal, gold or glass, a push-in with a small arc and a light crossing the bevels.
blender -b --factory-startup -P sting.py -- --text "Greenlight" [--logo logo.svg|logo.png] --out DIR [--material metal|gold|glass] [--palette bg,accent] [--still N] [--frames a-b]"""
import bpy, sys, os, json, argparse, time, glob, math
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import kit

p = argparse.ArgumentParser()
p.add_argument('--text', default=''); p.add_argument('--logo'); p.add_argument('--out', required=True); p.add_argument('--material', default='metal')
p.add_argument('--palette'); p.add_argument('--seconds', type=float, default=2.0); p.add_argument('--fps', type=int, default=30); p.add_argument('--size', default='1080x1920')
p.add_argument('--samples', type=int, default=48); p.add_argument('--frames'); p.add_argument('--still', type=int); p.add_argument('--font'); p.add_argument('--cpu', action='store_true'); p.add_argument('--sweep', type=float, default=1.0); p.add_argument('--view', default='AgX'); p.add_argument('--exposure', type=float)
a = p.parse_args(sys.argv[sys.argv.index('--') + 1:])
t0 = time.time()
pal = [c.strip() for c in a.palette.split(',')] if a.palette else []
bg = pal[0] if pal else '#101114'
accent = pal[1] if len(pal) > 1 else '#e8632c'
w, h = [int(x) for x in a.size.lower().split('x')]
n = int(round(a.seconds * a.fps))
scene = kit.new_scene(w, h, a.fps, n)
mat = {'metal': lambda: kit.mat_metal('#d4d6da', 0.24, 0.5), 'gold': lambda: kit.mat_foil('#e2c27a'), 'glass': lambda: kit.mat_glass('#ffffff', 0.03)}.get(a.material, lambda: kit.mat_metal())()
font = a.font or next(iter(glob.glob('/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf') + glob.glob('/usr/share/fonts/**/*Bold*.ttf', recursive=True)), None)
# a flat logo face is one big mirror: a rougher copy of the material keeps the sweep a soft band instead of a white-out
mat_logo = {'metal': lambda: kit.mat_metal('#d4d6da', 0.40, 0.3), 'gold': lambda: kit.mat_foil('#e2c27a'), 'glass': lambda: kit.mat_glass('#ffffff', 0.12)}.get(a.material, lambda: kit.mat_metal())()
if a.material == 'gold':
    next(n for n in mat_logo.node_tree.nodes if n.type == 'BSDF_PRINCIPLED').inputs['Roughness'].default_value = 0.38
objs = []
z = 0.0
if a.text:
    lines = a.text.split('\\n') if '\\n' in a.text else a.text.split('|')
    size = min(0.11, 0.62 / max(1, max(len(l) for l in lines)) * 1.55)
    for i, line in enumerate(reversed(lines)):
        t = kit.text3d(line.strip(), size=size, depth=size * 0.28, material=mat, font=font, bevel=size * 0.02, name='text%d' % i)
        t.location.z += z; z += size * 1.3
        objs.append(t)
if a.logo:
    if a.logo.lower().endswith('.svg'):
        lg = kit.logo_extrude(a.logo, width=0.26, depth=0.03, material=mat_logo)
    else:
        lg = kit.card(a.logo, height=0.2, max_width=0.3)
    lg.location = (0, 0, z + 0.015)
    objs.append(lg)
kit.sweep(bg, roughness=0.3)
dark = sum(kit.B._hex(bg)) / 3 < 0.4
k = 3.2 if dark else 1.0                           # a dark set swallows light: lift the lamps, the backdrop stays dark
L = kit.three_point(accent=accent, key=14 * k, fill=4 * k, glow=30 * k, world='#ffffff', world_strength=0.2 if dark else 0.55)
for name in ('key', 'fill'):
    L[name].visible_glossy = True                   # metal needs soft boxes to mirror
top = kit.area_light('top', (0, -0.4, 1.5), (0, 0, 0.1), 26 * k, (2.4, 1.2)); top.visible_glossy = True
sw = kit.light_sweep(scene, watts=(2.4 if dark else 6) * k * a.sweep * (0.3 if a.logo else 1.0),   # 16 * k on a dark set clipped the logo to white at mid-shot
                     x0=-1.1, x1=1.1, y=-0.9, z=0.25, size=(0.12, 1.6), t0=0.1, t1=0.9)
kit.rig(scene, objs, rig='push-in', lens=60, frm=dict(az=-14, elev=3, fill=.34, y_frac=.5), to=dict(az=5, elev=5, fill=.47, y_frac=.5), ease='ease-out', fstop=16.0)   # everything sharp: a logo above the wordmark must not blur
# AgX rolls highlights off instead of clipping them to white (Standard clipped the logo face at mid-shot)
device = kit.render_setup(scene, samples=a.samples, gpu=not a.cpu, view=a.view, look='AgX - Medium High Contrast' if a.view == 'AgX' else None, exposure=a.exposure if a.exposure is not None else (0.15 if a.view == 'AgX' else 0.0))
os.makedirs(a.out, exist_ok=True)
if a.still:
    kit.render_still(scene, os.path.join(a.out, 'still_%04d.png' % a.still), a.still)
else:
    f0, f1 = ([int(x) for x in a.frames.split('-')] if a.frames else (1, n))
    kit.render_frames(scene, os.path.join(a.out, 'frames'), f0, f1)
json.dump(dict(kind='sting', frames=n, fps=a.fps, width=w, height=h, samples=a.samples, device=device, bg=bg, accent=accent, material=a.material, render_s=round(time.time() - t0, 2)),
          open(os.path.join(a.out, 'sting_blender.json'), 'w'))
print('STING_DONE %.1f s' % (time.time() - t0))
