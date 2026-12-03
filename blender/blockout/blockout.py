"""Greenlight blockout: scene.json -> low-poly Blender scene -> beauty / edge-source / depth frame sequences.

Run through the CLI (bun blender/cli.ts blockout ...). Direct use:
    blender -b -P blender/blockout/blockout.py -- --scene scene.json --out DIR [--frames 1-97] [--passes beauty,edges,depth]
    blender -b -P blender/blockout/blockout.py -- --script custom.py --out DIR      (custom.py builds the scene with bpy; see README)

Conventions: metres, Z up, the product stands at the origin facing -Y. Camera azimuth 0 = camera on the -Y side looking +Y,
positive azimuth moves the camera to its own right (+X). Every primitive has its origin at the centre of its base.
Beauty is Workbench (flat colours, shadow, outline); depth is Cycles with an emission override (works on any CPU, no GL).
"""
import bpy, bmesh, json, math, os, sys, time
from mathutils import Vector, Matrix, Euler, Quaternion

# ---------------------------------------------------------------- colours
def _hex(h):
    h = h.strip().lstrip('#')
    if len(h) == 3:
        h = ''.join(c * 2 for c in h)
    return [int(h[i:i + 2], 16) / 255.0 for i in (0, 2, 4)]

def _lin(c):
    return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4

DEFAULT_PALETTE = {'bg': '#cfcfcf', 'fg': '#4a4a4a', 'accent': '#e0662f', 'grey': '#8c8c8c', 'white': '#f2f2f2', 'black': '#141414'}

def resolve_colour(spec, palette):
    """'#rrggbb' | '$bg' | '$accent*0.8' (multiply in sRGB) | '$bg>$fg@0.3' (mix) -> sRGB [r,g,b]"""
    if isinstance(spec, (list, tuple)):
        return list(spec[:3])
    spec = (spec or '$grey').strip()
    if '>' in spec and '@' in spec:
        a, rest = spec.split('>', 1)
        b, t = rest.split('@', 1)
        ca, cb, t = resolve_colour(a, palette), resolve_colour(b, palette), float(t)
        return [ca[i] * (1 - t) + cb[i] * t for i in range(3)]
    mul = 1.0
    if '*' in spec:
        spec, m = spec.split('*', 1)
        mul = float(m)
    if spec.startswith('$'):
        spec = palette.get(spec[1:], DEFAULT_PALETTE.get(spec[1:], '#8c8c8c'))
    return [max(0.0, min(1.0, c * mul)) for c in _hex(spec)]

_mats = {}
def material(rgb):
    key = tuple(round(c, 4) for c in rgb)
    if key in _mats:
        return _mats[key]
    m = bpy.data.materials.new('flat_%02x%02x%02x' % tuple(int(c * 255) for c in key))
    lin = [_lin(c) for c in key]
    m.diffuse_color = (*lin, 1.0)
    m.roughness = 0.9
    m.use_nodes = True
    for n in m.node_tree.nodes:
        if n.type == 'BSDF_PRINCIPLED':
            n.inputs['Base Color'].default_value = (*lin, 1.0)
            n.inputs['Roughness'].default_value = 0.8
    _mats[key] = m
    return m

# ---------------------------------------------------------------- meshes
def _mesh_obj(name, verts, faces, face_mats=None):
    me = bpy.data.meshes.new(name)
    me.from_pydata(verts, [], faces)
    if face_mats:
        me.polygons.foreach_set('material_index', face_mats)
    me.update()
    ob = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(ob)
    return ob

def loft(name, rings, seg=16, square=False):
    """rings: [(z, rx, ry, mat_index[, x_off, y_off])] bottom to top. Closed with caps. square=True: 4-sided rectangle rings."""
    verts, faces, fm = [], [], []
    n = 4 if square else seg
    for r in rings:
        z, rx, ry = r[0], r[1], r[2]
        xo = r[4] if len(r) > 4 else 0.0
        yo = r[5] if len(r) > 5 else 0.0
        for k in range(n):
            a = 2 * math.pi * k / n + (math.pi / 4 if square else 0.0)
            s = math.sqrt(2) if square else 1.0
            verts.append((xo + rx * s * math.cos(a), yo + ry * s * math.sin(a), z))
    for i in range(len(rings) - 1):
        for k in range(n):
            a, b = i * n + k, i * n + (k + 1) % n
            faces.append((a, b, b + n, a + n))
            fm.append(rings[i][3])
    faces.append(tuple(reversed(range(n))))
    fm.append(rings[0][3])
    top = (len(rings) - 1) * n
    faces.append(tuple(range(top, top + n)))
    fm.append(rings[-1][3] if len(rings[-1]) > 3 else 0)
    return _mesh_obj(name, verts, faces, fm)

def _profile(name, sx, sy, sz, prof, seg=16, square=False):
    """prof: [(z_frac, r_frac, mat)] -> loft scaled to the bounding size."""
    return loft(name, [(z * sz, r * sx / 2, r * sy / 2, m) for z, r, m in prof], seg, square)

def prim_box(name, s, o):      return loft(name, [(0, s[0] / 2, s[1] / 2, 0), (s[2], s[0] / 2, s[1] / 2, 0)], square=True)
def prim_cylinder(name, s, o): return loft(name, [(0, s[0] / 2, s[1] / 2, 0), (s[2], s[0] / 2, s[1] / 2, 0)], seg=int(o.get('seg', 16)))
def prim_cone(name, s, o):
    t = float(o.get('top', 0.02))
    return loft(name, [(0, s[0] / 2, s[1] / 2, 0), (s[2], s[0] / 2 * t, s[1] / 2 * t, 0)], seg=int(o.get('seg', 16)))
def prim_plane(name, s, o):
    x, y = s[0] / 2, s[1] / 2
    return _mesh_obj(name, [(-x, -y, 0), (x, -y, 0), (x, y, 0), (-x, y, 0)], [(0, 1, 2, 3)])
def prim_sphere(name, s, o):
    n, rings = 12, []
    for i in range(1, 7):
        a = math.pi * i / 7
        rings.append((s[2] / 2 * (1 - math.cos(a)), s[0] / 2 * math.sin(a), s[1] / 2 * math.sin(a), 0))
    return loft(name, rings, seg=n)
def prim_wedge(name, s, o):
    """Triangular prism (awning, roof, ramp): full height at +Y back, sloping down to the -Y front."""
    x, y, z = s[0] / 2, s[1] / 2, s[2]
    v = [(-x, -y, 0), (x, -y, 0), (x, y, 0), (-x, y, 0), (x, y, z), (-x, y, z)]
    return _mesh_obj(name, v, [(0, 3, 2, 1), (0, 1, 4, 5), (2, 3, 5, 4), (1, 2, 4), (0, 5, 3)])
def prim_sweep(name, s, o):
    """Studio sweep (infinity cove): floor of depth s[1] running into a wall of height s[2] with a curved join. Width s[0]."""
    x, d, h = s[0] / 2, s[1], s[2]
    r = min(float(o.get('radius', 0.6)), d * 0.8, h * 0.8)
    pts = [(-d * 0.5, 0.0)]
    for i in range(9):
        a = -math.pi / 2 + (math.pi / 2) * i / 8
        pts.append((d * 0.5 - r + r * math.cos(a), r + r * math.sin(a)))
    pts.append((d * 0.5, h))
    verts, faces = [], []
    for (y, z) in pts:
        verts += [(-x, y, z), (x, y, z)]
    for i in range(len(pts) - 1):
        faces.append((2 * i, 2 * i + 1, 2 * i + 3, 2 * i + 2))
    return _mesh_obj(name, verts, faces)

# product proxies: mat 0 = colour (body), mat 1 = colour2 (cap, lid, liquid, seal), mat 2 = label / sleeve band.
# Slot 2 is the BODY colour unless the object says label_band: true (a white band invites the video model to paint fake text).
def prim_bottle(name, s, o):
    return _profile(name, *s, [(0, .90, 0), (.02, 1, 0), (.20, 1, 2), (.50, 1, 0), (.60, 1, 0), (.72, .80, 0), (.80, .40, 0), (.90, .36, 1), (.90, .44, 1), (1, .44, 1)], seg=int(o.get('seg', 16)))
def prim_can(name, s, o):
    return _profile(name, *s, [(0, .86, 0), (.04, 1, 0), (.25, 1, 2), (.70, 1, 0), (.93, 1, 0), (1, .84, 1), (.985, .76, 1)], seg=int(o.get('seg', 16)))
def prim_jar(name, s, o):
    return _profile(name, *s, [(0, .90, 0), (.04, 1, 0), (.22, 1, 2), (.58, 1, 0), (.74, 1, 0), (.80, .86, 1), (.80, .96, 1), (1, .96, 1)], seg=int(o.get('seg', 16)))
def prim_cup(name, s, o):
    return _profile(name, *s, [(0, .70, 0), (.30, .79, 2), (.68, .90, 0), (1, 1, 0), (1, .90, 1), (.93, .88, 1)], seg=int(o.get('seg', 16)))
def prim_plate(name, s, o):
    return _profile(name, *s, [(0, .55, 0), (.35, .62, 0), (1, 1, 0), (.9, .93, 1), (.45, .60, 1)], seg=int(o.get('seg', 20)))
def prim_tube(name, s, o):
    sx, sy, sz = s
    rings = [(0, sx * .30, sx * .30, 1), (sz * .12, sx * .30, sx * .30, 1), (sz * .12, sx * .42, sy * .5, 0), (sz * .20, sx * .46, sy * .5, 2), (sz * .62, sx * .48, sy * .36, 0), (sz * .93, sx * .5, sy * .06, 0), (sz, sx * .5, sy * .04, 0)]
    return loft(name, rings, seg=int(o.get('seg', 16)))
def prim_bag(name, s, o):
    sx, sy, sz = s
    rings = [(0, sx * .46, sy * .5, 0), (sz * .06, sx * .5, sy * .5, 0), (sz * .28, sx * .5, sy * .47, 2), (sz * .62, sx * .5, sy * .36, 0), (sz * .86, sx * .5, sy * .10, 0), (sz * .87, sx * .5, sy * .05, 2), (sz, sx * .5, sy * .04, 2)]
    return loft(name, rings, square=True)
def prim_pbox(name, s, o):
    """Product box: body with a label band and a lid line."""
    sx, sy, sz = s
    rings = [(0, sx / 2, sy / 2, 0), (sz * .22, sx / 2, sy / 2, 2), (sz * .60, sx / 2, sy / 2, 0), (sz * .86, sx / 2, sy / 2, 0), (sz * .86, sx * .515, sy * .515, 1), (sz, sx * .515, sy * .515, 1)]
    return loft(name, rings, square=True)

PRIMS = {'box': prim_box, 'cube': prim_box, 'cylinder': prim_cylinder, 'cone': prim_cone, 'plane': prim_plane, 'sphere': prim_sphere,
         'wedge': prim_wedge, 'sweep': prim_sweep, 'bottle': prim_bottle, 'can': prim_can, 'jar': prim_jar, 'cup': prim_cup,
         'plate': prim_plate, 'tube': prim_tube, 'bag': prim_bag, 'pbox': prim_pbox}

# ---------------------------------------------------------------- easing and animation
def ease(t, kind='linear'):
    t = max(0.0, min(1.0, t))
    if kind in ('linear', None):  return t
    if kind == 'ease-in-out':     return t * t * (3 - 2 * t)
    if kind == 'ease-out':        return 1 - (1 - t) ** 3
    if kind == 'ease-in':         return t ** 3
    if kind == 'ease-out-back':
        c1, c3 = 1.2, 2.2
        return 1 + c3 * (t - 1) ** 3 + c1 * (t - 1) ** 2
    return t

def _lerp(a, b, t):
    if isinstance(a, (list, tuple)):
        return [x + (y - x) * t for x, y in zip(a, b)]
    return a + (b - a) * t

def keyed(keys, t, field, default):
    """Value of field at time t (seconds) from keys [{t, field, ease}]; the ease of a key shapes the segment that ARRIVES at it."""
    ks = [k for k in keys if field in k]
    if not ks:
        return default
    if t <= ks[0]['t']:
        return ks[0][field]
    for a, b in zip(ks, ks[1:]):
        if t <= b['t']:
            u = (t - a['t']) / max(1e-6, b['t'] - a['t'])
            return _lerp(a[field], b[field], ease(u, b.get('ease', 'ease-in-out')))
    return ks[-1][field]

# ---------------------------------------------------------------- scene
def reset(scene_fps=24):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    _mats.clear()
    s = bpy.context.scene
    s.render.fps = scene_fps
    return s

def add_object(o, palette):
    name = o.get('name') or o['prim']
    prim = o['prim']
    if prim not in PRIMS:
        raise ValueError('unknown prim %r; have %s' % (prim, sorted(PRIMS)))
    size = o.get('size', [0.1, 0.1, 0.1])
    if isinstance(size, (int, float)):
        size = [size] * 3
    if not isinstance(size, (list, tuple)) or len(size) not in (2, 3) or not all(isinstance(x, (int, float)) for x in size):
        raise ValueError('object %r: size must be a number or [x, y, z] in metres, got %r' % (name, size))
    if len(size) == 2:
        size = [size[0], size[1], 0.0]
    ob = PRIMS[prim](name, size, o)
    c1 = resolve_colour(o.get('color', '$accent' if o.get('role') == 'product' else '$grey'), palette)
    c2 = resolve_colour(o['color2'], palette) if o.get('color2') else [min(1, c * 0.55 + 0.42) for c in c1]
    ob.data.materials.append(material(c1))
    ob.data.materials.append(material(c2))
    ob.data.materials.append(material(c2 if o.get('label_band') else c1))        # slot 2: the label band, plain by default
    ob.location = o.get('pos', [0, 0, 0])
    ob.rotation_euler = Euler([math.radians(a) for a in o.get('rot', [0, 0, 0])], 'XYZ')
    sc = o.get('scale', 1.0)
    ob.scale = [sc] * 3 if isinstance(sc, (int, float)) else sc
    ob['role'] = o.get('role', 'set')
    return ob

def animate_object(ob, o, n_frames, fps, first=1):
    keys = o.get('anim')
    if not keys:
        return
    base_pos, base_rot = o.get('pos', [0, 0, 0]), o.get('rot', [0, 0, 0])
    sc = o.get('scale', 1.0)
    base_sc = [sc] * 3 if isinstance(sc, (int, float)) else sc
    for k in keys:
        if 'scale' in k and isinstance(k['scale'], (int, float)):
            k['scale'] = [k['scale']] * 3
    for i in range(n_frames):
        t = i / fps
        ob.location = keyed(keys, t, 'pos', base_pos)
        ob.rotation_euler = Euler([math.radians(a) for a in keyed(keys, t, 'rot', base_rot)], 'XYZ')
        ob.scale = keyed(keys, t, 'scale', base_sc)
        for dp in ('location', 'rotation_euler', 'scale'):
            ob.keyframe_insert(dp, frame=first + i)

def world_bbox(objs):
    lo, hi = Vector((1e9,) * 3), Vector((-1e9,) * 3)
    for ob in objs:
        for c in ob.bound_box:
            w = ob.matrix_world @ Vector(c)
            lo = Vector(map(min, lo, w)); hi = Vector(map(max, hi, w))
    return lo, hi

# ---------------------------------------------------------------- camera rigs
RIG_DEFAULTS = {
    'push-in':     dict(lens=50, ease='ease-out', frm=dict(az=12, elev=13, fill=0.30), to=dict(az=7, elev=10, fill=0.52)),
    'orbit':       dict(lens=50, ease='linear', frm=dict(az=-32, elev=12, fill=0.42), to=dict(az=32, elev=12, fill=0.42)),
    'crane':       dict(lens=35, ease='ease-in-out', frm=dict(az=-12, elev=42, fill=0.18), to=dict(az=0, elev=8, fill=0.40)),
    'macro-sweep': dict(lens=85, ease='linear', frm=dict(az=-24, elev=5, fill=1.5, target_z=0.30), to=dict(az=18, elev=12, fill=1.5, target_z=0.68)),
    'top-down':    dict(lens=50, ease='linear', frm=dict(az=0, elev=90, fill=0.30, roll=0), to=dict(az=0, elev=90, fill=0.38, roll=14)),
    'static':      dict(lens=50, ease='linear', frm=dict(az=8, elev=10, fill=0.42), to=dict(az=8, elev=10, fill=0.42)),
    'dolly':       dict(lens=35, ease='linear'),
    'keys':        dict(lens=50, ease='ease-in-out'),
}

def _fovs(lens, sensor, aspect_wh):
    """(vertical, horizontal) field of view in radians with sensor_fit AUTO (the sensor width spans the longer side)."""
    long_fov = 2 * math.atan(sensor / 2 / lens)
    short_fov = 2 * math.atan(math.tan(long_fov / 2) * (min(aspect_wh, 1 / aspect_wh)))
    return (long_fov, short_fov) if aspect_wh < 1 else (short_fov, long_fov)

def _orient(az, elev, roll=0.0, tilt=0.0):
    q = Quaternion((0, 0, 1), math.radians(az)) @ Quaternion((1, 0, 0), math.radians(90 - elev) + tilt) @ Quaternion((0, 0, 1), math.radians(roll))
    return q

def build_camera(cam_spec, scene, product_lo, product_hi, n_frames, fps, first=1):
    rig = cam_spec.get('rig', 'push-in')
    d = RIG_DEFAULTS.get(rig, RIG_DEFAULTS['push-in'])
    lens0 = cam_spec.get('lens', d.get('lens', 50))
    sensor = 36.0
    cd = bpy.data.cameras.new('cam')
    cam = bpy.data.objects.new('cam', cd)
    scene.collection.objects.link(cam)
    scene.camera = cam
    cd.sensor_width = sensor
    cd.sensor_fit = 'AUTO'
    cd.lens = lens0
    cd.clip_start, cd.clip_end = 0.02, 300.0
    cam.rotation_mode = 'QUATERNION'
    aspect = scene.render.resolution_x / scene.render.resolution_y
    P_lo, P_hi = product_lo, product_hi
    P_h = max(1e-3, P_hi.z - P_lo.z)
    P_w = max(1e-3, P_hi.x - P_lo.x, P_hi.y - P_lo.y)
    P_c = (P_lo + P_hi) / 2
    kind_ease = cam_spec.get('ease', d.get('ease', 'linear'))

    def target_of(p):
        if isinstance(p.get('target'), (list, tuple)):
            return Vector(p['target'])
        t = Vector((P_c.x, P_c.y, P_lo.z + P_h * p.get('target_z', 0.5)))
        return t + Vector(p.get('target_offset', [0, 0, 0]))

    def dist_of(p, lens, top_down=False):
        if 'dist' in p:
            return p['dist']
        fill = p.get('fill', 0.4)
        vf, hf = _fovs(lens, sensor, aspect)
        ext_v, ext_h = (P_w, P_w) if top_down else (P_h, P_w)
        return max(ext_v / fill / (2 * math.tan(vf / 2)), ext_h / min(0.8, fill * 1.7) / (2 * math.tan(hf / 2)))

    def look_quat(pos, look, roll=0.0):
        f = (Vector(look) - Vector(pos))
        if f.length < 1e-6:
            f = Vector((0, 1, 0))
        return f.normalized().to_track_quat('-Z', 'Y') @ Quaternion((0, 0, 1), math.radians(roll))

    frames = []
    for i in range(n_frames):
        u = i / max(1, n_frames - 1)
        t = i / fps
        if rig == 'keys':
            keys = cam_spec['keys']
            pos = keyed(keys, t, 'pos', [0, -1, 0.3]); look = keyed(keys, t, 'look_at', list(P_c))
            lens = keyed(keys, t, 'lens', lens0); roll = keyed(keys, t, 'roll', 0.0)
            frames.append((Vector(pos), look_quat(pos, look, roll), lens))
        elif rig == 'dolly':
            e = ease(u, kind_ease)
            a, b = cam_spec.get('from', {}), cam_spec.get('to', {})
            if 'pos' not in a:
                dd = dist_of(dict(fill=cam_spec.get('fill', 0.34)), lens0)
                span = cam_spec.get('span', dd * 0.5)
                a = dict(a, pos=[P_c.x - span / 2, P_c.y - dd, P_c.z + dd * 0.12]); b = dict(b, pos=[P_c.x + span / 2, P_c.y - dd, P_c.z + dd * 0.12])
            pos = Vector(_lerp(a['pos'], b['pos'], e))
            lens = _lerp(a.get('lens', lens0), b.get('lens', lens0), e)
            la = cam_spec.get('look_at')
            if la == 'product':
                look = target_of(cam_spec)
            elif isinstance(la, (list, tuple)):
                look = Vector(la)
            else:
                look = pos + Vector(cam_spec.get('dir', [0, 1, 0]))
            frames.append((pos, look_quat(pos, look, _lerp(a.get('roll', 0.0), b.get('roll', 0.0), e)), lens))
        else:
            e = ease(u, kind_ease)
            a = dict(d.get('frm', {})); a.update(cam_spec.get('from', {}))
            b = dict(d.get('to', {}));  b.update(cam_spec.get('to', {}))
            for k_ in ('target', 'target_z', 'target_offset'):
                if k_ in cam_spec:
                    a.setdefault(k_, cam_spec[k_]); b.setdefault(k_, cam_spec[k_])
            lens = _lerp(a.get('lens', lens0), b.get('lens', lens0), e)
            az = _lerp(a.get('az', 0.0), b.get('az', 0.0), e)
            el = _lerp(a.get('elev', 10.0), b.get('elev', 10.0), e)
            roll = _lerp(a.get('roll', 0.0), b.get('roll', 0.0), e)
            td = el > 75
            dist = _lerp(dist_of(a, a.get('lens', lens0), a.get('elev', 10) > 75), dist_of(b, b.get('lens', lens0), b.get('elev', 10) > 75), e)
            tgt = target_of(a).lerp(target_of(b), e)
            y_frac = _lerp(a.get('y_frac', cam_spec.get('y_frac', 0.5)), b.get('y_frac', cam_spec.get('y_frac', 0.5)), e)
            azr, elr = math.radians(az), math.radians(el)
            pos = tgt + dist * Vector((math.sin(azr) * math.cos(elr), -math.cos(azr) * math.cos(elr), math.sin(elr)))
            vf, _ = _fovs(lens, sensor, aspect)
            tilt = math.atan((y_frac - 0.5) * 2 * math.tan(vf / 2))      # y_frac 0.56 puts the target a little below centre
            frames.append((pos, _orient(az, el, roll, tilt), lens))
    prev = None
    for i, (pos, q, lens) in enumerate(frames):
        if prev is not None and prev.dot(q) < 0:
            q.negate()
        prev = q.copy()
        cam.location, cam.rotation_quaternion, cd.lens = pos, q, lens
        cam.keyframe_insert('location', frame=first + i)
        cam.keyframe_insert('rotation_quaternion', frame=first + i)
        cd.keyframe_insert('lens', frame=first + i)
    return cam

SIZES = {'9:16': (720, 1280), '16:9': (1280, 720), '1:1': (960, 960), '4:5': (768, 960)}

def build(spec, aspect=None, seconds=None, fps=None, size=None):
    """Build the whole scene from a scene.json dict. Returns (scene, info)."""
    fps = int(fps or spec.get('fps', 24))
    seconds = float(seconds or spec.get('seconds', 4))
    n_frames = int(spec.get('frames') or round(seconds * fps) + 1)        # 4 s at 24 fps = 97 frames (8n+1, what LTX wants)
    aspect = aspect or spec.get('aspect', '9:16')
    scene = reset(fps)
    w, h = size or spec.get('size') or SIZES.get(aspect, SIZES['9:16'])
    scene.render.resolution_x, scene.render.resolution_y, scene.render.resolution_percentage = int(w), int(h), 100
    scene.frame_start, scene.frame_end = 1, n_frames
    palette = dict(DEFAULT_PALETTE); palette.update(spec.get('palette', {}))
    world = bpy.data.worlds.new('world'); scene.world = world
    wc = resolve_colour(spec.get('world', {}).get('color', '$bg'), palette)
    world.color = [_lin(c) for c in wc]
    objs = {}
    for o in spec.get('objects', []):
        ob = add_object(o, palette)
        objs[ob.name] = (ob, o)
    for ob, o in objs.values():
        if o.get('parent') and o['parent'] in objs:
            ob.parent = objs[o['parent']][0]
        animate_object(ob, o, n_frames, fps)
    scene.frame_set(1)
    bpy.context.view_layer.update()
    products = [ob for ob, o in objs.values() if o.get('role') == 'product'] or [ob for ob, _ in objs.values()][:1]
    lo, hi = world_bbox(products) if products else (Vector((-.1, -.1, 0)), Vector((.1, .1, .2)))
    subj = spec.get('camera', {}).get('subject')             # [[x,y,z],[x,y,z]]: frame this box instead of the product's own bounds
    if subj:
        lo, hi = Vector(subj[0]), Vector(subj[1])
    cam_at = None if subj else spec.get('camera', {}).get('frame_at')
    _unused = spec.get('camera', {}).get('frame_at')          # seconds: frame the product where it is at this time (for products that move)
    if cam_at is not None and products:
        scene.frame_set(1 + int(round(cam_at * fps))); bpy.context.view_layer.update()
        lo, hi = world_bbox(products)
        scene.frame_set(1)
    cam = build_camera(spec.get('camera', {}), scene, lo, hi, n_frames, fps)
    L = spec.get('light', {})
    info = dict(name=spec.get('name', 'scene'), fps=fps, frames=n_frames, seconds=round((n_frames - 1) / fps, 4), width=int(w), height=int(h), aspect=aspect,
                light=L, world_colour=wc, prompt_hint=spec.get('prompt_hint'), products=[ob.name for ob in products])
    return scene, info

# ---------------------------------------------------------------- measuring
def depth_range(scene, step=6, grid=20):
    """Nearest and farthest visible view-depth over the shot (ray casts through the camera frustum), so depth is normalised once per shot."""
    cam = scene.camera
    zs = []
    fr0 = scene.frame_current
    for f in sorted(set(list(range(scene.frame_start, scene.frame_end + 1, step)) + [scene.frame_end])):
        scene.frame_set(f)
        dg = bpy.context.evaluated_depsgraph_get()
        mw = cam.matrix_world.copy()
        tr, br, bl, tl = [Vector(c) for c in cam.data.view_frame(scene=scene)]
        org = mw.translation
        fwd = (mw.to_3x3() @ Vector((0, 0, -1))).normalized()
        for iy in range(grid + 1):
            for ix in range(grid + 1):
                u, v = ix / grid, iy / grid
                p = bl.lerp(br, u).lerp(tl.lerp(tr, u), v)
                d = (mw.to_3x3() @ p).normalized()
                hit, loc, *_ = scene.ray_cast(dg, org, d)
                if hit:
                    z = (loc - org).dot(fwd)
                    if z > 0.01:
                        zs.append(z)
    scene.frame_set(fr0)
    if not zs:
        return 0.3, 10.0
    zs.sort()                                            # robust range: a sliver of floor right under the lens must not flatten everything else
    near, far = zs[int(0.02 * (len(zs) - 1))], zs[int(0.995 * (len(zs) - 1))]
    return near * 0.97, max(far * 1.02, near * 1.5)

def _sample_points(ob, n=72):
    vs = ob.data.vertices
    step = max(1, len(vs) // n)
    return [vs[i].co.copy() for i in range(0, len(vs), step)]

def camera_track(scene, products):
    """Per frame: camera matrix, lens, the product's screen box (x0,y0,x1,y1 in 0..1, y from the top) and product_visible:
    the share of sampled product points that are inside the frame and not hidden behind something (a solid shape seen from one side tops out near 0.5)."""
    from bpy_extras.object_utils import world_to_camera_view
    cam, out = scene.camera, []
    fr0 = scene.frame_current
    samples = [(ob, _sample_points(ob)) for ob in products if ob.type == 'MESH' and len(ob.data.vertices)]
    for f in range(scene.frame_start, scene.frame_end + 1):
        scene.frame_set(f)
        bpy.context.view_layer.update()
        dg = bpy.context.evaluated_depsgraph_get()
        org = cam.matrix_world.translation.copy()
        xs, ys = [], []
        for ob in products:
            for c in ob.bound_box:
                v = world_to_camera_view(scene, cam, ob.matrix_world @ Vector(c))
                if v.z > 0:
                    xs.append(v.x); ys.append(1 - v.y)
        box = [round(min(xs), 4), round(min(ys), 4), round(max(xs), 4), round(max(ys), 4)] if xs else None
        seen = total = 0
        for ob, pts in samples:
            for co in pts:
                p = ob.matrix_world @ co
                total += 1
                v = world_to_camera_view(scene, cam, p)
                if v.z <= 0 or not (0 <= v.x <= 1 and 0 <= v.y <= 1):
                    continue
                d = p - org; L = d.length
                hit, loc, *_ = scene.ray_cast(dg, org, d / L, distance=L + 1e-3)
                if (not hit) or (loc - org).length >= L - max(2e-3, 0.004 * L):
                    seen += 1
        out.append(dict(f=f, pos=[round(c, 4) for c in cam.matrix_world.translation], quat=[round(c, 5) for c in cam.matrix_world.to_quaternion()], lens=round(cam.data.lens, 2),
                        product_box=box, product_visible=round(seen / total, 3) if total else None))
    scene.frame_set(fr0)
    return out

VISIBLE_MIN = 0.15

def visibility_summary(track):
    """first_visible_f (1-based frame where the product is first really in view), product_box there (clipped to the frame), i2v_ok (frame 0 already shows the product)."""
    first = next((t for t in track if (t.get('product_visible') or 0) >= VISIBLE_MIN and t.get('product_box')), None)
    if not first:
        return dict(first_visible_f=None, product_box=None, i2v_ok=False)
    b = first['product_box']
    return dict(first_visible_f=first['f'], first_visible_s=None, product_box=[round(max(0.0, min(1.0, x)), 4) for x in b], i2v_ok=first['f'] == track[0]['f'])

# ---------------------------------------------------------------- the real product in the blockout camera (label-true pass)
def place_real_product(scene, products, prep_dir, lay='auto', clamp_deg=22.0, keep=1.0):
    """Swap the product proxy for the real photo: the BiRefNet cutout as a relief (kit.relief) standing where the proxy stood, following its animation.
    The relief turns with the camera so it is never seen more than clamp_deg off its front (a photo has no sides). Flat proxies (plate) get the photo laid on top.
    Returns (relief object, notes)."""
    sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'kit'))
    import kit
    prep = json.load(open(os.path.join(prep_dir, 'prep.json')))
    if prep.get('mode') != 'relief':
        raise ValueError('the photo has no clear single product (subject covers %.0f%% of it): give a packshot of one whole product on a plain background' % (100 * prep.get('mask_area', 0)))
    if not products:
        raise ValueError('the scene has no object with role "product" to put the real product on')
    prod = products[0]
    bb = [Vector(c) for c in prod.bound_box]
    sx, sy, sz = [max(c[i] for c in bb) - min(c[i] for c in bb) for i in range(3)]
    flat = lay == 'flat' or (lay == 'auto' and sz < 0.3 * min(sx, sy))
    cw, ch = prep['width'], prep['height']
    tw, th = (sx, sy) if flat else (max(sx, sy), sz)
    contain, cover = min(tw / cw, th / ch), max(tw / cw, th / ch)
    s = min(cover, contain * 1.45)                     # metres per pixel: cover the proxy (so a take's stand-in product is hidden), but never more than 45 % larger than fitting inside it
    H = ch * s
    rel = kit.relief(os.path.join(prep_dir, 'cutout.png'), os.path.join(prep_dir, 'depth.png'), height=H, max_width=1e9,
                     depth_scale=0.0 if flat else 0.2, grid=300, keep=keep, name='real_product')
    m = rel.data.materials[0]
    mean = prep.get('product_mean', '#808080')
    m.diffuse_color = (*[_lin(c) for c in _hex(mean)], 1.0)
    tex = next((n for n in m.node_tree.nodes if n.type == 'TEX_IMAGE'), None)
    if tex: m.node_tree.nodes.active = tex
    try: m.surface_render_method = 'DITHERED'
    except Exception: pass
    for p in products:                                 # the proxies stay as animated transforms without geometry
        p.data = bpy.data.meshes.new(p.name + '_gone')
    rel.parent = prod
    base_rot = (math.radians(-90), 0.0, 0.0) if flat else (0.0, 0.0, 0.0)
    rel.location = (0.0, -H / 2, sz + 0.002) if flat else (0.0, 0.0, 0.0)
    rel.rotation_euler = base_rot
    cam = scene.camera
    yaws, elevs = [], []
    fr0 = scene.frame_current
    for f in range(scene.frame_start, scene.frame_end + 1):
        scene.frame_set(f); bpy.context.view_layer.update()
        v = prod.matrix_world.inverted() @ cam.matrix_world.translation
        v.z -= (sz + 0.0) * 0.5
        yaw = math.degrees(math.atan2(v.x, -v.y)); elev = math.degrees(math.atan2(v.z, math.hypot(v.x, v.y)))
        yaws.append(yaw); elevs.append(elev)
        if not flat:
            c = yaw - max(-clamp_deg, min(clamp_deg, yaw))
            rel.rotation_euler = (0.0, 0.0, math.radians(c))
            rel.keyframe_insert('rotation_euler', frame=f)
    scene.frame_set(fr0); bpy.context.view_layer.update()
    notes = dict(lay='flat' if flat else 'stand', metres_per_px=round(s, 6), height_m=round(H, 4), width_m=round(cw * s, 4), proxy_size_m=[round(sx, 4), round(sy, 4), round(sz, 4)],
                 view_yaw_deg=[round(min(yaws), 1), round(max(yaws), 1)], view_elev_deg=[round(min(elevs), 1), round(max(elevs), 1)], yaw_clamp_deg=clamp_deg, warnings=[])
    if not flat and max(abs(y) for y in yaws) > clamp_deg + 1:
        notes['warnings'].append('the camera goes %.0f deg round the product: the photo turns with it past %.0f deg (a photo has no sides), so the label stays frontal' % (max(abs(y) for y in yaws), clamp_deg))
    if not flat and max(abs(e) for e in elevs) > 50:
        notes['warnings'].append('the camera looks at the product from %.0f deg above or below: a front photo will read as a flat card here' % max(abs(e) for e in elevs))
    if flat and min(elevs) < 35:
        notes['warnings'].append('the photo lies flat on the proxy and the camera is only %.0f deg above it: use a top-down or high-angle preset' % min(elevs))
    return rel, notes

def pass_product(scene, outdir, rel, samples=16):
    """The real product alone, RGBA, in the shot's camera: everything else is a holdout (so a prop in front of the product cuts it out of the matte)."""
    hold = bpy.data.materials.new('holdout'); hold.use_nodes = True
    nt = hold.node_tree; nt.nodes.clear()
    h = nt.nodes.new('ShaderNodeHoldout'); o = nt.nodes.new('ShaderNodeOutputMaterial'); nt.links.new(h.outputs[0], o.inputs['Surface'])
    for ob in scene.objects:
        if ob.type == 'MESH' and ob is not rel:
            if not ob.material_slots: ob.data.materials.append(hold)
            for sl in ob.material_slots: sl.material = hold
    if has_real_gpu():
        scene.render.engine = 'BLENDER_EEVEE'
        try: scene.eevee.taa_render_samples = samples; scene.eevee.use_shadows = False
        except Exception as ex: print('eevee settings:', ex)
        print('PRODUCT_ENGINE eevee')
    else:
        scene.render.engine = 'CYCLES'; scene.cycles.device = 'CPU'; scene.cycles.samples = 8; scene.cycles.use_denoising = False; scene.cycles.max_bounces = 0
        scene.cycles.transparent_max_bounces = 4
        print('PRODUCT_ENGINE cycles')
    scene.view_settings.view_transform = 'Standard'; scene.view_settings.exposure = 0.0
    try: scene.view_settings.look = 'None'
    except Exception: pass
    scene.world.use_nodes = False; scene.world.color = (0, 0, 0)
    _common_output(scene, os.path.join(outdir, 'product', ''))
    scene.render.film_transparent = True
    scene.render.image_settings.color_mode = 'RGBA'
    bpy.ops.render.render(animation=True)
    scene.render.film_transparent = False
    scene.render.image_settings.color_mode = 'RGB'

# ---------------------------------------------------------------- passes
def _common_output(scene, path):
    scene.render.filepath = path
    try:
        scene.render.image_settings.file_format = 'PNG'
        scene.render.image_settings.color_mode = 'RGB'
        scene.render.image_settings.compression = 10
    except Exception as e:
        print('image settings:', e)
    scene.render.use_file_extension = True
    scene.render.film_transparent = False

def pass_workbench(scene, outdir, light=None, edges_source=False):
    light = light or {}
    scene.render.engine = 'BLENDER_WORKBENCH'
    scene.view_settings.view_transform = 'Standard'
    try: scene.view_settings.look = 'None'
    except Exception: pass
    scene.view_settings.exposure = float(light.get('exposure', 0.6))      # Workbench studio light is dim: lift it so palette colours read true
    sh = scene.display.shading
    sh.light = 'STUDIO'
    try:
        sh.studio_light = light.get('studio', 'paint.sl')
        sh.use_world_space_lighting = True                                  # light stays with the set, not the camera
    except Exception as ex:
        print('studio light:', ex)
    sh.color_type = 'TEXTURE' if (bpy.data.objects.get('real_product') and not edges_source) else 'MATERIAL'      # the real photo shows on its relief; flat colours elsewhere
    sh.show_shadows = bool(light.get('shadow', True)) and not edges_source
    sh.shadow_intensity = float(light.get('shadow_intensity', 0.5))
    sh.show_cavity = not edges_source
    try:
        sh.cavity_type = 'BOTH'; sh.cavity_ridge_factor = 0.6; sh.cavity_valley_factor = 0.6
    except Exception: pass
    sh.show_object_outline = not edges_source
    sh.object_outline_color = (0.05, 0.05, 0.05)
    sh.show_specular_highlight = False
    az, el = light.get('dir', [-40, 50])                 # azimuth (same convention as the camera) and elevation of the key light
    a, e = math.radians(az), math.radians(el)
    try:
        L = Vector((math.sin(a) * math.cos(e), -math.cos(a) * math.cos(e), math.sin(e))).normalized()      # where the light comes from, world
        scene.display.light_direction = Vector((-L.x, L.y, L.z))
        scene.display.shadow_focus = 0.6
    except Exception as ex:
        print('light direction:', ex)
    scene.display.render_aa = '8'
    if edges_source:                                     # smooth round things so Canny draws silhouettes and real creases, not every facet
        for me in bpy.data.meshes:
            me.polygons.foreach_set('use_smooth', [True] * len(me.polygons))
            try: me.set_sharp_from_angle(angle=math.radians(38))
            except Exception: pass
            me.update()
    _common_output(scene, os.path.join(outdir, 'edgesrc' if edges_source else 'beauty', ''))
    bpy.ops.render.render(animation=True)
    if edges_source:
        for me in bpy.data.meshes:
            me.polygons.foreach_set('use_smooth', [False] * len(me.polygons)); me.update()

def has_real_gpu():
    try:
        import gpu
        try: gpu.init()
        except Exception: pass
        r = (gpu.platform.renderer_get() or '').lower()
        return bool(r) and not any(s in r for s in ('llvmpipe', 'softpipe', 'swrast', 'software'))
    except Exception:
        return False

def pass_depth(scene, outdir, near, far, mode='disparity', threads=4, engine='auto'):
    """Depth as 8-bit grey, near = white. mode disparity: (1/z - 1/far)/(1/near - 1/far) (what monocular depth models output). mode linear: 1 - (z-near)/(far-near).
    engine: eevee where there is a real GPU (0.1 s a frame), cycles on CPU-only machines (no GL needed), auto picks."""
    if engine == 'auto':
        engine = 'eevee' if has_real_gpu() else 'cycles'
    if engine == 'eevee':
        scene.render.engine = 'BLENDER_EEVEE'
        try:
            scene.eevee.taa_render_samples = 8
            scene.eevee.use_shadows = False
        except Exception as ex:
            print('eevee settings:', ex)
    else:
        scene.render.engine = 'CYCLES'
        scene.cycles.device = 'CPU'
        scene.cycles.samples = 2
        scene.cycles.use_denoising = False
        scene.cycles.use_adaptive_sampling = False
        scene.cycles.max_bounces = 0
        scene.render.threads_mode = 'FIXED'; scene.render.threads = threads
        scene.render.use_persistent_data = True
    print('DEPTH_ENGINE', engine)
    scene.view_settings.view_transform = 'Raw'
    scene.view_settings.exposure = 0.0
    m = bpy.data.materials.new('depth_override'); m.use_nodes = True
    nt = m.node_tree; nt.nodes.clear()
    camd = nt.nodes.new('ShaderNodeCameraData')
    if mode == 'linear':
        a = nt.nodes.new('ShaderNodeMath'); a.operation = 'SUBTRACT'; a.inputs[1].default_value = near
        b = nt.nodes.new('ShaderNodeMath'); b.operation = 'DIVIDE'; b.inputs[1].default_value = far - near
        c = nt.nodes.new('ShaderNodeMath'); c.operation = 'SUBTRACT'; c.inputs[0].default_value = 1.0; c.use_clamp = True
        nt.links.new(camd.outputs['View Z Depth'], a.inputs[0]); nt.links.new(a.outputs[0], b.inputs[0]); nt.links.new(b.outputs[0], c.inputs[1])
        last = c
    else:
        a = nt.nodes.new('ShaderNodeMath'); a.operation = 'DIVIDE'; a.inputs[0].default_value = 1.0
        b = nt.nodes.new('ShaderNodeMath'); b.operation = 'SUBTRACT'; b.inputs[1].default_value = 1.0 / far
        c = nt.nodes.new('ShaderNodeMath'); c.operation = 'DIVIDE'; c.inputs[1].default_value = (1.0 / near - 1.0 / far); c.use_clamp = True
        nt.links.new(camd.outputs['View Z Depth'], a.inputs[1]); nt.links.new(a.outputs[0], b.inputs[0]); nt.links.new(b.outputs[0], c.inputs[0])
        last = c
    em = nt.nodes.new('ShaderNodeEmission'); out = nt.nodes.new('ShaderNodeOutputMaterial')
    nt.links.new(last.outputs[0], em.inputs['Color']); nt.links.new(em.outputs[0], out.inputs['Surface'])
    bpy.context.view_layer.material_override = m
    old = tuple(scene.world.color)
    scene.world.use_nodes = False
    scene.world.color = (0, 0, 0)
    _common_output(scene, os.path.join(outdir, 'depth', ''))
    bpy.ops.render.render(animation=True)
    bpy.context.view_layer.material_override = None
    scene.world.color = old

# ---------------------------------------------------------------- main
def _args():
    import argparse
    p = argparse.ArgumentParser()
    p.add_argument('--scene'); p.add_argument('--script'); p.add_argument('--out', required=True)
    p.add_argument('--frames'); p.add_argument('--aspect'); p.add_argument('--seconds', type=float); p.add_argument('--fps', type=int)
    p.add_argument('--size'); p.add_argument('--passes', default='beauty,edges,depth'); p.add_argument('--depth', default='disparity')
    p.add_argument('--threads', type=int, default=4); p.add_argument('--depth-engine', default='auto'); p.add_argument('--save-blend', action='store_true'); p.add_argument('--meta-only', action='store_true')
    p.add_argument('--real'); p.add_argument('--lay', default='auto'); p.add_argument('--yaw-clamp', type=float, default=22.0); p.add_argument('--keep', type=float, default=1.0)
    return p.parse_args(sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else [])

def main():
    try:
        _main()
    except SystemExit:
        raise
    except Exception as e:                               # one clear line for the caller, then a non-zero exit (Blender itself would exit 0)
        import traceback; traceback.print_exc()
        print('BLOCKOUT_ERROR: %s' % (str(e) or type(e).__name__).replace('\n', ' ')[:400])
        sys.stdout.flush()
        sys.exit(1)

def _main():
    a = _args()
    t0 = time.time()
    size = [int(x) for x in a.size.lower().split('x')] if a.size else None
    if a.script:
        scene = reset(a.fps or 24)
        w, h = size or SIZES.get(a.aspect or '9:16')
        scene.render.resolution_x, scene.render.resolution_y, scene.render.resolution_percentage = w, h, 100
        g = {'__file__': a.script, '__name__': 'blockout_script', 'B': sys.modules[__name__], 'bpy': bpy, 'ARGS': a}
        exec(compile(open(a.script).read(), a.script, 'exec'), g)
        scene = bpy.context.scene
        n = scene.frame_end - scene.frame_start + 1
        prods = [o for o in scene.objects if o.get('role') == 'product']
        info = dict(name=os.path.basename(a.script), fps=scene.render.fps, frames=n, seconds=round((n - 1) / scene.render.fps, 4), width=scene.render.resolution_x,
                    height=scene.render.resolution_y, aspect=a.aspect or '9:16', light=g.get('LIGHT', {}), prompt_hint=g.get('PROMPT_HINT'), products=[o.name for o in prods])
    else:
        spec = json.load(open(a.scene))
        scene, info = build(spec, a.aspect, a.seconds, a.fps, size)
    os.makedirs(a.out, exist_ok=True)
    products = [bpy.data.objects[n] for n in info['products'] if n in bpy.data.objects]
    rel = None
    if a.real:                                           # --real PREPDIR: the real photo stands in for the proxy (label-true pass)
        rel, notes = place_real_product(scene, products, a.real, a.lay, a.yaw_clamp, a.keep)
        info['real_product'] = notes
        products = [rel]
    near, far = depth_range(scene)
    info.update(depth=dict(mode=a.depth, near_m=round(near, 4), far_m=round(far, 4), white='near', note='8-bit grey, near = white, far and empty background = black, normalised once for the whole shot'))
    info['track'] = camera_track(scene, products)
    vis = visibility_summary(info['track'])
    if vis.get('first_visible_f'): vis['first_visible_s'] = round((vis['first_visible_f'] - 1) / info['fps'], 3)
    info.update(vis)
    if a.save_blend:
        bpy.ops.wm.save_as_mainfile(filepath=os.path.join(a.out, 'scene.blend'))
    if a.frames:
        f0, f1 = [int(x) for x in a.frames.split('-')]
        scene.frame_start, scene.frame_end = f0, f1
    full = not a.frames or a.frames.split('-')[0] == '1'
    if full or a.meta_only:
        json.dump(info, open(os.path.join(a.out, 'meta_blender.json'), 'w'))
    if a.meta_only:
        return
    passes = a.passes.split(',')
    if 'beauty' in passes: pass_workbench(scene, a.out, info.get('light'))
    if 'edges' in passes:  pass_workbench(scene, a.out, info.get('light'), edges_source=True)
    if 'depth' in passes:  pass_depth(scene, a.out, near, far, a.depth, a.threads, a.depth_engine)
    if 'product' in passes and rel is not None: pass_product(scene, a.out, rel)
    print('BLOCKOUT_DONE frames %s in %.1f s' % (a.frames or 'all', time.time() - t0))

if __name__ == '__main__':
    main()
