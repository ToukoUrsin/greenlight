"""Hero shot of the real product from one photo: blender -b --factory-startup -P hero.py -- --prep DIR --out DIR [--style S] [--palette bg,accent] [--frames a-b] [--still N]"""
import bpy, sys, os, json, argparse, time
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import kit

p = argparse.ArgumentParser()
p.add_argument('--prep', required=True); p.add_argument('--out', required=True); p.add_argument('--style', default='studio-orbit')
p.add_argument('--palette'); p.add_argument('--seconds', type=float, default=3.0); p.add_argument('--fps', type=int, default=30)
p.add_argument('--size', default='1080x1920'); p.add_argument('--samples', type=int, default=20); p.add_argument('--frames'); p.add_argument('--still', type=int)
p.add_argument('--cpu', action='store_true'); p.add_argument('--light', type=float, default=1.0); p.add_argument('--depth-scale', type=float, default=0.22)
a = p.parse_args(sys.argv[sys.argv.index('--') + 1:])
t0 = time.time()
prep = json.load(open(os.path.join(a.prep, 'prep.json')))
pal = [c.strip() for c in a.palette.split(',')] if a.palette else []
bg = pal[0] if pal else '#e9e4da'
accent = pal[1] if len(pal) > 1 else prep.get('product_mean', '#c4572f')
w, h = [int(x) for x in a.size.lower().split('x')]
n = int(round(a.seconds * a.fps))
scene = kit.new_scene(w, h, a.fps, n)
cut, dep = os.path.join(a.prep, 'cutout.png'), os.path.join(a.prep, 'depth.png')
prod = kit.relief(cut, dep, depth_scale=a.depth_scale) if prep['mode'] == 'relief' else kit.card(cut)
kit.shadow_body(prod)
kit.sweep(bg)
dark = sum(kit.B._hex(bg)) / 3 < 0.35
lights = kit.three_point(accent=accent, world_strength=0.62 if not dark else 0.45)
style = a.style
if style == 'pedestal-reveal':
    kit.pedestal(kit.shade(bg, 0.82))
    kit.rig(scene, [prod], rig='push-in', lens=70, frm=dict(az=7, elev=9, fill=.40, y_frac=.54), to=dict(az=-4, elev=6, fill=.52, y_frac=.54), ease='ease-out')
    kit.fade_light(scene, lights['key'], 0.0, 1.1, low=0.04); kit.fade_light(scene, lights['fill'], 0.2, 1.3, low=0.0)
    kit.light_sweep(scene, t0=0.35, t1=0.95)
elif style == 'macro-sweep':
    kit.rig(scene, [prod], rig='macro-sweep', lens=100, frm=dict(az=-8, elev=4, fill=1.25, target_z=.38), to=dict(az=8, elev=7, fill=1.25, target_z=.62), ease='ease-in-out', fstop=4.0)
    kit.light_sweep(scene, watts=14, t0=0.05, t1=0.95)
else:
    style = 'studio-orbit'
    kit.rig(scene, [prod], rig='orbit', lens=70, frm=dict(az=-10, elev=6, fill=.50, y_frac=.53), to=dict(az=10, elev=6, fill=.54, y_frac=.53), ease='ease-in-out')
    kit.light_sweep(scene)
for ob in bpy.data.objects:                      # one master dimmer over every light, keyframed ones included
    if ob.type == 'LIGHT':
        ad = ob.data.animation_data
        if ad and ad.action:
            for i in range(scene.frame_start, scene.frame_end + 1):
                scene.frame_set(i); ob.data.energy = ob.data.energy * a.light; ob.data.keyframe_insert('energy', frame=i)
        else:
            ob.data.energy *= a.light
scene.frame_set(scene.frame_start)
device = kit.render_setup(scene, samples=a.samples, gpu=not a.cpu)
os.makedirs(a.out, exist_ok=True)
if a.still:
    kit.render_still(scene, os.path.join(a.out, 'still_%04d.png' % a.still), a.still)
else:
    f0, f1 = ([int(x) for x in a.frames.split('-')] if a.frames else (1, n))
    kit.render_frames(scene, os.path.join(a.out, 'frames'), f0, f1)
json.dump(dict(style=style, frames=n, fps=a.fps, width=w, height=h, samples=a.samples, device=device, bg=bg, accent=accent, mode=prep['mode'], render_s=round(time.time() - t0, 2)),
          open(os.path.join(a.out, 'hero_blender.json'), 'w'))
print('HERO_DONE %.1f s' % (time.time() - t0))
