"""Blockout presets for product ads. Pure Python (no bpy): python3 presets.py NAME --product bottle --palette '#bg,#fg,#accent' --aspect 9:16 -> scene.json on stdout.

Each preset is a function (shape, aspect) -> scene dict. The product proxy stands at the origin facing -Y (the camera side).
Colours are palette roles ($bg set surfaces, $fg dark props, $accent the product), so storyboard.palette drops straight in.
"""
import json, math, sys

PROD = {
    'bottle': dict(prim='bottle', size=[.075, .075, .26]),
    'bag':    dict(prim='bag', size=[.14, .075, .24]),
    'box':    dict(prim='pbox', size=[.14, .10, .18]),
    'cup':    dict(prim='cup', size=[.09, .09, .11]),
    'jar':    dict(prim='jar', size=[.09, .09, .12]),
    'can':    dict(prim='can', size=[.066, .066, .122]),
    'tube':   dict(prim='tube', size=[.055, .04, .17]),
    'plate':  dict(prim='plate', size=[.26, .26, .035]),
}
NOUN = {'bottle': 'bottle', 'bag': 'paper bag of coffee', 'box': 'product box', 'cup': 'cup', 'jar': 'glass jar', 'can': 'can', 'tube': 'tube', 'plate': 'plate of food'}
UPRIGHT_ONLY = ('plate', 'cup', 'jar')

def dims(shape):
    s = PROD[shape]['size']
    return s[0], s[1], s[2]

def product(shape, pos=(0, 0, 0), name='product', role='product', color='$accent', color2='$accent>$fg@0.35', **kw):      # cap / lid a darker body tone: no white patch for a video model to print on
    d = dict(PROD[shape]); d.update(name=name, role=role, pos=list(pos), color=color, color2=color2); d.update(kw)
    return d

def O(prim, size, pos, color, name=None, role='set', **kw):
    d = dict(prim=prim, size=list(size), pos=list(pos), color=color, role=role)
    if name: d['name'] = name
    d.update(kw)
    return d

def shift(objs, dx, dy, dz):
    for o in objs:
        if o.get('parent'): continue
        o['pos'] = [o['pos'][0] + dx, o['pos'][1] + dy, o['pos'][2] + dz]
        for k in o.get('anim', []):
            if 'pos' in k: k['pos'] = [k['pos'][0] + dx, k['pos'][1] + dy, k['pos'][2] + dz]
    return objs

def lift(shape, cam):
    """Flat products (plate) need a higher camera to read."""
    if shape == 'plate':
        for k in ('from', 'to'):
            cam.setdefault(k, {})
            cam[k]['elev'] = cam[k].get('elev', 12) + 24
    return cam

def table(depth=0.9, width=1.7, color='$bg*0.80'):
    return [O('box', [width, depth, .05], [0, 0.12, -.05], color, 'table'),
            O('box', [.07, .07, .75], [-width / 2 + .1, -depth / 2 + .22, -.8], '$bg*0.6', 'leg_l'),
            O('box', [.07, .07, .75], [width / 2 - .1, -depth / 2 + .22, -.8], '$bg*0.6', 'leg_r')]

def room(wall_y=1.3, floor_z=-.8):
    return [O('box', [6, .1, 3.4], [0, wall_y, floor_z], '$bg', 'wall'),
            O('plane', [8, 8], [0, 0, floor_z], '$bg*0.7', 'floor'),
            O('box', [1.0, .05, 1.3], [-1.0, wall_y - .06, .25], '$white', 'window')]

# ------------------------------------------------------------------ presets
def tabletop_push_in(shape, aspect):
    w, d, h = dims(shape)
    objs = table() + room() + [
        O('cylinder', [.10, .10, .15], [-.27, .26, 0], '$bg>$fg@0.45', 'prop_pot', 'prop'),
        O('box', [.24, .16, .03], [.27, .22, 0], '$bg>$fg@0.6', 'prop_board', 'prop'),
        O('sphere', [.07, .07, .07], [.24, .21, .03], '$bg>$accent@0.4', 'prop_fruit', 'prop'),
        O('sphere', [.06, .06, .06], [.32, .25, .03], '$bg>$accent@0.4', 'prop_fruit2', 'prop'),
        product(shape)]
    return dict(objects=objs, camera=lift(shape, dict(rig='push-in')), light=dict(dir=[-55, 45]),
                desc='Product on a table by a window, slow push-in.',
                prompt_hint='slow push-in toward a %s standing on a wooden table, soft daylight from a window on the left, props out of focus behind' % NOUN[shape])

def pedestal_orbit(shape, aspect):
    w, d, h = dims(shape)
    ph = .22
    objs = [O('sweep', [7, 6, 3.2], [0, .2, 0], '$bg', 'sweep'),
            O('cylinder', [max(.26, w * 2.2), max(.26, w * 2.2), ph], [0, 0, 0], '$bg*0.86', 'pedestal', seg=24),
            O('box', [.5, .08, 1.7], [-1.0, 1.2, 0], '$bg*0.9', 'flag_l', rot=[0, 0, 24]),
            O('box', [.5, .08, 1.3], [1.1, 1.0, 0], '$bg*0.9', 'flag_r', rot=[0, 0, -28]),
            O('sphere', [.12, .12, .12], [.26, .1, 0], '$bg>$accent@0.35', 'prop_ball', 'prop'),
            product(shape, pos=(0, 0, ph))]
    return dict(objects=shift(objs, 0, 0, -ph), camera=lift(shape, dict(rig='orbit')), light=dict(dir=[-40, 55]),
                desc='Product on a pedestal in a studio sweep, 64 degree orbit at constant speed.',
                prompt_hint='camera orbits slowly around a %s on a round stone pedestal in a seamless studio, soft key light, clean product photography' % NOUN[shape])

def pour(shape, aspect):
    w, d, h = dims(shape)
    receiver = shape in ('cup', 'plate', 'jar')
    objs = table() + room()
    if receiver:
        rh = h
        objs.append(product(shape))
        jug = O('bottle', [.10, .10, .21], [.21, 0, rh + .13], '$bg>$fg@0.5', 'jug', 'prop', color2='$fg')
        L = .21
    else:
        rh = .12
        objs.append(O('cup', [.09, .09, rh], [0, 0, 0], '$white', 'glass', 'prop', color2='$bg>$accent@0.5'))
        jug = product(shape, pos=(L_ := max(h, .14), 0, rh + .13))
        L = h
        jug['pos'][0] = L * math.sin(math.radians(100)) + .005
    x0 = jug['pos'][0]
    jug['anim'] = [dict(t=0.0, rot=[0, 0, 0]), dict(t=0.25, rot=[0, 0, 0]), dict(t=1.25, rot=[0, -100, 0], ease='ease-in-out')]
    objs.append(jug)
    jw = jug['size'][0]                                 # a hand and forearm hold the pouring vessel (blocks parented to it, so they tilt with it)
    objs.append(O('box', [jw * .55, jw * 1.25, L * .32], [jw * .52, 0, L * .30], '$bg>$fg@0.30', 'hand', 'prop', parent=jug.get('name', 'product')))
    objs.append(O('cylinder', [.062, .062, .8], [jw * .75, 0, L * .46], '$bg>$fg@0.30', 'forearm', 'prop', parent=jug.get('name', 'product'), rot=[0, 121, 0]))
    top_z = jug['pos'][2] + L * math.cos(math.radians(100))
    sx = x0 - L * math.sin(math.radians(100))
    objs.append(O('cylinder', [.014, .014, top_z - rh * .55], [sx, 0, top_z], '$bg>$accent@0.7', 'stream', 'prop', rot=[180, 0, 0], scale=[1, 1, .001],
                  anim=[dict(t=1.05, scale=[1, 1, .001]), dict(t=1.4, scale=[1, 1, 1], ease='ease-in')]))
    objs.append(O('box', [.2, .14, .03], [-.28, .25, 0], '$bg>$fg@0.6', 'prop_board', 'prop'))
    cam = dict(rig='push-in', lens=50, subject=[[-.08, -.08, 0], [x0 + .08, .08, rh + .13 + .12]],
               **{'from': dict(az=-10, elev=9, fill=.62), 'to': dict(az=-3, elev=7, fill=.78)})
    return dict(objects=objs, camera=cam, light=dict(dir=[-55, 45]),
                desc='A pour: a hand tilts the product and pours into a glass (or a jug into the cup, plate or jar). Tilt at 0.25-1.25 s, stream from 1.05 s.',
                prompt_hint='a hand holding a %s tilts it and pours a smooth stream of liquid into a %s on a table, slow push-in, daylight' % (('jug', NOUN[shape]) if receiver else (NOUN[shape], 'glass')))

def slide_in(shape, aspect):
    objs = table(width=2.4) + room() + [
        O('box', [.22, .22, .12], [.34, .26, 0], '$bg>$fg@0.5', 'prop_block', 'prop'),
        O('cylinder', [.08, .08, .2], [.38, .26, .12], '$bg>$fg@0.3', 'prop_vase', 'prop'),
        product(shape, anim=[dict(t=0.0, pos=[-.75, 0, 0]), dict(t=0.2, pos=[-.75, 0, 0]), dict(t=1.5, pos=[0, 0, 0], ease='ease-out')])]
    cam = lift(shape, dict(rig='push-in', frame_at=2.0, ease='linear', **{'from': dict(az=6, elev=11, fill=.38), 'to': dict(az=3, elev=10, fill=.44)}))
    return dict(objects=objs, camera=cam, light=dict(dir=[-55, 45]),
                frame0_product=False,
                desc='The product slides in from the left and settles at centre by 1.5 s; near-static camera. frame0 has no product: control only, not i2v.',
                prompt_hint='a %s slides in from the left across a table and stops in the centre of frame, camera almost still' % NOUN[shape])

def storefront_dolly(shape, aspect):
    w, d, h = dims(shape)
    sc = .42 / h
    px, py, pz = -.6, 1.05, 1.02
    objs = [O('plane', [40, 40], [0, 0, 0], '$bg>$fg@0.55', 'road'),
            O('box', [14, 2.6, .12], [0, .9, 0], '$bg*0.78', 'pavement'),
            O('box', [18, .3, 4.6], [0, 2.1, 0], '$bg', 'facade'),
            O('box', [2.7, .06, 1.75], [-.6, 1.93, .75], '$fg', 'shop_window'),
            O('box', [1.0, .06, 2.15], [1.95, 1.93, .12], '$bg>$fg@0.7', 'door'),
            O('wedge', [3.1, .95, .45], [-.6, 1.5, 2.65], '$accent', 'awning'),
            O('box', [2.3, .08, .42], [-.6, 1.92, 3.3], '$white', 'sign'),
            O('box', [.9, .06, .9], [-3.1, 1.93, 1.1], '$fg', 'window_l'),
            O('box', [.9, .06, .9], [3.5, 1.93, 1.1], '$fg', 'window_r'),
            O('box', [.55, .55, .9], [px, py, .12], '$bg*0.88', 'stand'),
            O('box', [.5, .5, .5], [2.9, 1.35, .12], '$bg>$fg@0.5', 'planter', 'prop'),
            O('sphere', [.75, .75, .75], [2.9, 1.35, .6], '$bg>$fg@0.3', 'bush', 'prop'),
            O('cylinder', [.1, .1, 3.6], [-3.6, .2, .12], '$fg', 'lamp_post', 'prop'),
            product(shape, pos=(px, py, pz), scale=sc)]
    cam = dict(rig='dolly', lens=32, ease='linear', dir=[.10, 1, .03], **{'from': dict(pos=[-2.9, -3.6, 1.5]), 'to': dict(pos=[.9, -3.6, 1.5])})
    return dict(objects=shift(objs, -px, -py, -pz), camera=dict(cam, **{'from': dict(pos=[-2.9 - px, -3.6 - py, 1.5 - pz]), 'to': dict(pos=[.9 - px, -3.6 - py, 1.5 - pz])}),
                light=dict(dir=[-35, 50]),
                desc='Street-level dolly past a shop front: window, door, awning in the accent colour, an oversized product on a stand outside.',
                prompt_hint='camera dollies sideways along the pavement past a small shop front with an awning and a display window, a %s displayed on a stand outside, morning light' % NOUN[shape])

def shelf_pan(shape, aspect):
    w, d, h = dims(shape)
    gap = max(.36, h * 1.45)
    sp = max(w * 1.55, .11)
    objs = [O('box', [3.4, .05, gap * 3 + .3], [0, .2, -gap - .15], '$bg', 'back')]
    for i in (-1, 0, 1):
        objs.append(O('box', [3.3, .34, .03], [0, .02, i * gap - .03], '$bg*0.78', 'shelf%d' % (i + 1)))
    tones = ['$bg>$fg@0.25', '$bg>$fg@0.45', '$bg>$fg@0.35', '$bg>$fg@0.55']
    n = 0
    for k in range(-7, 8):
        if k == 0: continue
        objs.append(product(shape, pos=(k * sp, 0, 0), name='item_%d' % n, role='prop', color=tones[n % 4], color2='$bg*1.05')); n += 1
    alt = 'jar' if shape != 'jar' else 'box'
    aw = PROD[alt]['size'][0]
    for row in (-1, 1):
        for k in range(-6, 7):
            objs.append(product(alt, pos=(k * aw * 1.9 + .04 * row, 0, row * gap), name='item_%d' % n, role='prop', color=tones[(n + row) % 4], color2='$bg*1.05')); n += 1
    objs.append(product(shape))
    cam = dict(rig='dolly', lens=50, fill=.46, span=sp * 6, look_at='product', ease='linear')
    return dict(objects=objs, camera=cam, light=dict(dir=[-20, 60]),
                desc='Shop shelf full of look-alike items, the product in the accent colour at centre; lateral pan that keeps looking at it.',
                prompt_hint='camera slides along a shop shelf lined with products and settles on one %s that stands out, warm retail light' % NOUN[shape])

def macro_sweep(shape, aspect):
    objs = table() + [O('sweep', [6, 5, 3], [0, .4, 0], '$bg', 'sweep'),
                      O('box', [.3, .2, .22], [-.34, .5, 0], '$bg>$fg@0.4', 'prop_block', 'prop'),
                      O('cylinder', [.12, .12, .3], [.36, .55, 0], '$bg>$fg@0.3', 'prop_cyl', 'prop'),
                      product(shape)]
    cam = dict(rig='macro-sweep')
    if shape == 'plate':
        cam.update({'from': dict(az=-24, elev=24, fill=1.3, target_z=.5), 'to': dict(az=18, elev=32, fill=1.3, target_z=.5)})
    return dict(objects=objs, camera=cam, light=dict(dir=[-60, 35]),
                desc='Macro: 85 mm, the product larger than the frame, the camera sweeps 42 degrees and climbs from base to shoulder.',
                prompt_hint='extreme close-up macro shot gliding across the surface of a %s, shallow depth of field, light raking across the label and texture' % NOUN[shape])

def _lying(shape, x=0.0, y=0.0, z=0.0, **kw):
    w, d, h = dims(shape)
    if shape in UPRIGHT_ONLY:
        return product(shape, pos=(x, y, z), **kw), (w, d)
    return product(shape, pos=(x, y - h / 2, z + d / 2), rot=[-90, 0, 0], **kw), (w, h)

def topdown_unboxing(shape, aspect):
    w, d, h = dims(shape)
    prod, (fx, fy) = _lying(shape, z=.012)
    bx, by = fx + .09, fy + .09
    bh = (h * .8 if shape in UPRIGHT_ONLY else d + .03)
    t = .008
    objs = [O('plane', [4, 4], [0, 0, 0], '$bg*0.88', 'table'),
            O('box', [bx, by, .012], [0, 0, 0], '$bg>$fg@0.35', 'box_base'),
            O('box', [bx, t, bh], [0, -by / 2, 0], '$bg>$fg@0.45', 'box_front'),
            O('box', [bx, t, bh], [0, by / 2, 0], '$bg>$fg@0.45', 'box_back'),
            O('box', [t, by, bh], [-bx / 2, 0, 0], '$bg>$fg@0.4', 'box_left'),
            O('box', [t, by, bh], [bx / 2, 0, 0], '$bg>$fg@0.4', 'box_right'),
            O('box', [bx + .02, by + .02, .02], [0, 0, bh], '$bg>$fg@0.6', 'lid', 'prop',
              anim=[dict(t=0, pos=[0, 0, bh], rot=[0, 0, 0]), dict(t=0.3, pos=[0, 0, bh], rot=[0, 0, 0]), dict(t=1.7, pos=[bx * 1.22, .03, 0], rot=[0, 0, 11], ease='ease-in-out')]),
            O('box', [.11, .07, .003], [-bx * .95, -by * .3, 0], '$white', 'card', 'prop', rot=[0, 0, 18]),
            O('cylinder', [.07, .07, .04], [-bx * .95, by * .32, 0], '$bg>$accent@0.5', 'ribbon', 'prop'),
            prod]
    cam = dict(rig='top-down', subject=[[-bx / 2, -by / 2, 0], [bx / 2, by / 2, bh]], ease='ease-out',
               **{'from': dict(elev=90, fill=.36, roll=-4), 'to': dict(elev=90, fill=.46, roll=6)})
    return dict(objects=objs, camera=cam, light=dict(dir=[-45, 60]),
                desc='Top-down unboxing: the lid slides off (0.3-1.7 s) to show the product in its box; the camera descends with a slow roll.',
                prompt_hint='overhead top-down shot, the lid slides off a gift box to reveal a %s nested inside, on a clean table, soft even light' % NOUN[shape])

def cafe_counter(shape, aspect):
    f = -1.0
    objs = [O('plane', [10, 10], [0, 0, f], '$bg*0.65', 'floor'),
            O('box', [2.8, .7, .96], [0, .12, f], '$bg*0.8', 'counter'),
            O('box', [2.9, .8, .04], [0, .12, -.04], '$bg>$fg@0.7', 'counter_top'),
            O('box', [6, .1, 3.3], [0, 2.0, f], '$bg', 'back_wall'),
            O('box', [2.8, .5, .9], [0, 1.62, f], '$bg*0.74', 'back_counter'),
            O('box', [.62, .42, .42], [.75, 1.58, -.1], '$bg>$fg@0.75', 'espresso_machine', 'prop'),
            O('cylinder', [.07, .07, .1], [.62, 1.36, .02], '$fg', 'group_head_l', 'prop'),
            O('cylinder', [.07, .07, .1], [.88, 1.36, .02], '$fg', 'group_head_r', 'prop'),
            O('box', [2.3, .22, .03], [-.2, 1.84, .58], '$bg>$fg@0.6', 'wall_shelf'),
            O('box', [1.25, .04, .6], [.9, 1.93, .75], '$fg', 'menu_board'),
            O('box', [.72, .42, .34], [-.82, .16, 0], '$white', 'pastry_case', 'prop'),
            O('box', [.26, .26, .2], [.8, .1, 0], '$bg>$fg@0.6', 'till', 'prop'),
            O('cone', [.3, .3, .2], [-.45, .15, .62], '$accent*0.9', 'lamp_l', 'prop', top=.25),
            O('cone', [.3, .3, .2], [.5, .15, .62], '$accent*0.9', 'lamp_r', 'prop', top=.25),
            O('cylinder', [.012, .012, 1.6], [-.45, .15, .82], '$fg', 'cord_l', 'prop'),
            O('cylinder', [.012, .012, 1.6], [.5, .15, .82], '$fg', 'cord_r', 'prop')]
    for i in range(7):
        objs.append(O('cylinder', [.08, .08, .09], [-1.15 + i * .3, 1.84, .61], '$white', 'shelf_cup%d' % i, 'prop'))
    objs.append(product(shape))
    cam = lift(shape, dict(rig='push-in', lens=35, ease='ease-out', **{'from': dict(az=-24, elev=9, fill=.20), 'to': dict(az=-9, elev=7, fill=.33)}))
    return dict(objects=objs, camera=cam, light=dict(dir=[30, 55]),
                desc='The product on a cafe counter: espresso machine, shelf of cups, menu board and pendant lamps behind; arc and push-in.',
                prompt_hint='a %s on the counter of a small cosy cafe, espresso machine and shelves behind, warm pendant lamps, the camera arcs and pushes in slowly' % NOUN[shape])

def street_exterior(shape, aspect):
    px, py, pz = .3, 1.0, .87
    objs = [O('plane', [60, 60], [0, 10, 0], '$bg>$fg@0.6', 'road'),
            O('box', [3.4, 40, .12], [.2, 12, 0], '$bg*0.8', 'pavement'),
            O('box', [5, 7, 7.5], [4.4, 2.5, 0], '$bg', 'building_1'),
            O('box', [5, 7, 9.5], [4.4, 9.6, 0], '$bg*0.9', 'building_2'),
            O('box', [5, 7, 6.5], [4.4, 16.7, 0], '$bg*0.95', 'building_3'),
            O('box', [6, 30, 8], [-8.5, 12, 0], '$bg*0.85', 'buildings_far_side'),
            O('box', [.06, 3.0, 1.9], [1.88, 2.6, .6], '$fg', 'shop_window'),
            O('wedge', [3.2, .95, .4], [1.45, 2.6, 2.6], '$accent', 'awning', rot=[0, 0, -90]),
            O('cylinder', [.62, .62, .03], [px, py, .84], '$bg>$fg@0.5', 'table_top', seg=20),
            O('cylinder', [.06, .06, .72], [px, py, .12], '$fg', 'table_leg'),
            O('box', [.4, .4, .46], [px + .6, py + .25, .12], '$bg>$fg@0.6', 'chair_r', 'prop'),
            O('box', [.4, .05, .45], [px + .78, py + .25, .58], '$bg>$fg@0.6', 'chair_r_back', 'prop'),
            O('box', [.4, .4, .46], [px - .65, py + .3, .12], '$bg>$fg@0.6', 'chair_l', 'prop')]
    for i in range(3):
        objs.append(O('cylinder', [.16, .16, 2.2], [-1.25, 4 + i * 6, .12], '$fg', 'trunk%d' % i, 'prop'))
        objs.append(O('sphere', [2.0, 2.0, 2.2], [-1.25, 4 + i * 6, 2.0], '$bg>$fg@0.35', 'crown%d' % i, 'prop'))
    objs.append(O('cylinder', [.42, .26, 1.45], [-.75, 10.5, .12], '$bg>$fg@0.7', 'person', 'prop', seg=10,
                  anim=[dict(t=0, pos=[-.75, 10.5, .12]), dict(t=4, pos=[-.75, 7.3, .12], ease='linear')]))
    objs.append(O('sphere', [.24, .24, .26], [0, 0, 1.47], '$bg>$fg@0.5', 'person_head', 'prop', parent='person'))
    objs.append(product(shape, pos=(px, py, pz)))
    cam = lift(shape, dict(rig='crane', lens=35, **{'from': dict(az=-13, elev=17, fill=.11, y_frac=.62), 'to': dict(az=-6, elev=5, fill=.30, y_frac=.56)}))
    return dict(objects=shift(objs, -px, -py, -pz), camera=cam, light=dict(dir=[-50, 40]),
                desc='Street exterior: crane down from above the pavement to the product on a cafe table; shop front with awning, trees, a passer-by.',
                prompt_hint='crane shot descending over a quiet city pavement to a %s on a small cafe table outside a shop, trees and old buildings, a person walks by in the distance, morning sun' % NOUN[shape])

def flatlay_rotate(shape, aspect):
    prod, (fx, fy) = _lying(shape, z=.0)
    R = max(fx, fy) * .5 + .15
    props = [('plate', [.17, .17, .022], '$white'), ('box', [.1, .065, .012], '$bg>$fg@0.55'), ('sphere', [.045, .045, .04], '$bg>$accent@0.5'),
             ('cylinder', [.06, .06, .045], '$bg>$fg@0.35'), ('box', [.13, .13, .008], '$bg>$accent@0.3'), ('cup', [.08, .08, .07], '$white'),
             ('sphere', [.04, .04, .035], '$bg>$accent@0.5'), ('box', [.16, .03, .012], '$fg')]
    objs = [O('plane', [4, 4], [0, 0, 0], '$bg*0.9', 'surface')]
    for i, (prim, size, col) in enumerate(props):
        a = 2 * math.pi * i / len(props) + .3
        rr = R * (1.0 + .18 * ((i * 7) % 3 - 1))
        objs.append(O(prim, size, [rr * math.cos(a), rr * math.sin(a), 0], col, 'prop_%d' % i, 'prop', rot=[0, 0, (i * 53) % 90 - 30]))
    objs.append(prod)
    cam = dict(rig='top-down', ease='linear', subject=[[-R, -R, 0], [R, R, .05]], **{'from': dict(elev=90, fill=.52, roll=-12), 'to': dict(elev=90, fill=.52, roll=22)})
    return dict(objects=objs, camera=cam, light=dict(dir=[-45, 55]),
                desc='Flat-lay from straight above: the product among props, the camera rotates 34 degrees at constant speed.',
                prompt_hint='overhead flat-lay of a %s surrounded by neatly arranged props on a textured surface, the camera rotates slowly, soft daylight with gentle shadows' % NOUN[shape])

def reveal_from_darkness(shape, aspect):
    w, d, h = dims(shape)
    ph = .3
    objs = [O('plane', [12, 12], [0, 0, 0], '$fg*0.35', 'floor'),
            O('box', [8, .1, 4], [0, 2.2, 0], '$fg*0.3', 'back_wall'),
            O('cylinder', [max(.24, w * 2), max(.24, w * 2), ph], [0, 0, 0], '$fg*0.6', 'pedestal', seg=24),
            O('box', [1.6, .05, 3.2], [-.8, -.42, 0], '$fg*0.2', 'panel_l', 'prop',
              anim=[dict(t=0, pos=[-.8, -.42, 0]), dict(t=0.15, pos=[-.8, -.42, 0]), dict(t=1.9, pos=[-2.1, -.42, 0], ease='ease-in-out')]),
            O('box', [1.6, .05, 3.2], [.8, -.42, 0], '$fg*0.2', 'panel_r', 'prop',
              anim=[dict(t=0, pos=[.8, -.42, 0]), dict(t=0.15, pos=[.8, -.42, 0]), dict(t=1.9, pos=[2.1, -.42, 0], ease='ease-in-out')]),
            O('box', [.12, .12, 2.6], [-.75, .9, 0], '$accent*0.55', 'light_bar_l', 'prop'),
            O('box', [.12, .12, 2.6], [.75, .9, 0], '$accent*0.55', 'light_bar_r', 'prop'),
            product(shape, pos=(0, 0, ph))]
    cam = lift(shape, dict(rig='push-in', ease='ease-out', **{'from': dict(az=0, elev=5, fill=.27), 'to': dict(az=0, elev=5, fill=.44)}))
    return dict(objects=shift(objs, 0, 0, -ph), camera=cam, light=dict(dir=[25, 60], shadow_intensity=.5), world=dict(color='$black'),
                frame0_product=False,
                desc='Reveal from darkness: two dark panels part (0.15-1.9 s) and the camera pushes in on the product on a pedestal in a dark room. frame0 is dark: control only, not i2v.',
                prompt_hint='two dark doors slide apart to reveal a %s on a pedestal in a dark room, a single beam of light finds it, slow push-in, dramatic low-key lighting' % NOUN[shape])

def hero_low_crane(shape, aspect):
    w, d, h = dims(shape)
    objs = [O('sweep', [9, 7, 4.5], [0, .6, 0], '$bg', 'sweep'),
            O('cylinder', [1.3, 1.3, .08], [0, 0, 0], '$bg*0.8', 'step_1', seg=28),
            O('cylinder', [.85, .85, .08], [0, 0, .08], '$bg*0.86', 'step_2', seg=28),
            O('cylinder', [.45, .45, .08], [0, 0, .16], '$bg*0.92', 'step_3', seg=28)]
    for i, x in enumerate((-1.5, -.75, .75, 1.5)):
        objs.append(O('box', [.26, .26, 2.4 + .5 * (i % 2)], [x, 1.7, 0], '$bg>$fg@0.25', 'pillar_%d' % i))
    objs.append(product(shape, pos=(0, 0, .24)))
    cam = lift(shape, dict(rig='crane', lens=35, ease='ease-in-out', **{'from': dict(az=-16, elev=-5, fill=.56), 'to': dict(az=10, elev=15, fill=.42)}))
    return dict(objects=shift(objs, 0, 0, -.24), camera=cam, light=dict(dir=[-40, 50]),
                desc='Hero from below: the camera starts under the product looking up and cranes up and around it; stepped plinth, pillars.',
                prompt_hint='low-angle hero shot of a %s on a stepped plinth, the camera rises and arcs around it, monumental, tall columns behind, soft studio light' % NOUN[shape])

def lineup_dolly(shape, aspect):
    w, d, h = dims(shape)
    sp = max(.2, w * 2.3)
    objs = [O('sweep', [9, 6, 3.2], [0, .4, 0], '$bg', 'sweep'),
            O('box', [sp * 9, .36, .06], [0, 0, -.06], '$bg*0.8', 'bar')]
    tones = ['$bg>$fg@0.3', '$bg>$fg@0.5', '$bg>$fg@0.4', '$bg>$fg@0.6']
    for i, k in enumerate((-4, -3, -2, -1, 1, 2)):
        objs.append(product(shape, pos=(k * sp, 0, 0), name='sibling_%d' % i, role='prop', color=tones[i % 4], color2='$bg*1.05'))
    objs.append(product(shape))
    dd = dist_for(h, w, .42, 50, aspect)
    cam = dict(rig='dolly', lens=50, ease='ease-out', dir=[0, 1, -.06], **{'from': dict(pos=[-3.4 * sp, -dd, h * .68]), 'to': dict(pos=[0, -dd, h * .68])})
    return dict(objects=objs, camera=cam, light=dict(dir=[-40, 50]),
                desc='A row of grey siblings; the camera tracks along the line and eases to a stop on the product in the accent colour.',
                prompt_hint='camera tracks along a row of identical items and comes to rest on one %s in a different colour, studio backdrop' % NOUN[shape])

def turntable(shape, aspect):
    w, d, h = dims(shape)
    objs = [O('sweep', [7, 6, 3.2], [0, .2, 0], '$bg', 'sweep'),
            O('cylinder', [.44, .44, .035], [0, 0, -.035], '$bg*0.8', 'disc', seg=28, anim=[dict(t=0, rot=[0, 0, 0]), dict(t=4, rot=[0, 0, 150], ease='linear')]),
            O('box', [.05, .05, .012], [.17, 0, .035], '$fg', 'marker', 'prop', parent='disc'),
            O('sphere', [.07, .07, .07], [-.13, .08, .035], '$bg>$accent@0.4', 'prop_ball', 'prop', parent='disc'),
            product(shape, anim=[dict(t=0, rot=[0, 0, 0]), dict(t=4, rot=[0, 0, 150], ease='linear')])]
    cam = lift(shape, dict(rig='static', **{'from': dict(az=0, elev=11, fill=.5), 'to': dict(az=0, elev=11, fill=.5)}))
    return dict(objects=objs, camera=cam, light=dict(dir=[-40, 50]),
                desc='Locked camera, the product turns 150 degrees on a turntable at constant speed.',
                prompt_hint='a %s rotates slowly on a turntable in a seamless studio, locked-off camera, soft light, clean product shot' % NOUN[shape])

def dist_for(h, w, fill, lens, aspect, sensor=36.0):
    aw, ah = [float(x) for x in aspect.split(':')]
    a = aw / ah
    long_fov = 2 * math.atan(sensor / 2 / lens)
    short_fov = 2 * math.atan(math.tan(long_fov / 2) * min(a, 1 / a))
    vf, hf = (long_fov, short_fov) if a < 1 else (short_fov, long_fov)
    return max(h / fill / (2 * math.tan(vf / 2)), w / min(.8, fill * 1.7) / (2 * math.tan(hf / 2)))

PRESETS = {
    'tabletop-push-in': tabletop_push_in, 'pedestal-orbit': pedestal_orbit, 'pour': pour, 'slide-in': slide_in,
    'storefront-dolly': storefront_dolly, 'shelf-pan': shelf_pan, 'macro-sweep': macro_sweep, 'topdown-unboxing': topdown_unboxing,
    'cafe-counter': cafe_counter, 'street-exterior': street_exterior, 'flatlay-rotate': flatlay_rotate, 'reveal-from-darkness': reveal_from_darkness,
    'hero-low-crane': hero_low_crane, 'lineup-dolly': lineup_dolly, 'turntable': turntable,
}

def make(name, shape='bottle', palette=None, aspect='9:16', seconds=4.0, fps=24):
    if name not in PRESETS: raise SystemExit('unknown preset %r; have: %s' % (name, ', '.join(PRESETS)))
    if shape not in PROD: raise SystemExit('unknown product %r; have: %s' % (shape, ', '.join(PROD)))
    spec = PRESETS[name](shape, aspect)
    out = dict(name=name, product=shape, aspect=aspect, fps=fps, seconds=seconds)
    if palette: out['palette'] = palette
    out.update(spec)
    return out

if __name__ == '__main__':
    import argparse
    p = argparse.ArgumentParser()
    p.add_argument('name', nargs='?'); p.add_argument('--product', default='bottle'); p.add_argument('--palette'); p.add_argument('--aspect', default='9:16')
    p.add_argument('--seconds', type=float, default=4.0); p.add_argument('--fps', type=int, default=24); p.add_argument('--list', action='store_true')
    a = p.parse_args()
    if a.list or not a.name:
        print(json.dumps([dict(name=n, desc=f('bottle', '9:16')['desc'], frame0_product=f('bottle', '9:16').get('frame0_product', True)) for n, f in PRESETS.items()], indent=1))
        sys.exit(0)
    pal = None
    if a.palette:
        c = [x.strip() for x in a.palette.split(',')]
        pal = dict(bg=c[0])
        if len(c) > 1: pal['fg'] = c[1]
        if len(c) > 2: pal['accent'] = c[2]
        if len(c) == 2: pal = dict(bg=c[0], accent=c[1])
    print(json.dumps(make(a.name, a.product, pal, a.aspect, a.seconds, a.fps), indent=1))
