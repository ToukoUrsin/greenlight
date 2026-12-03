# Cupola interior for the 'orbit' beat. Procedural model of the ISS Cupola seen from inside, looking down (nadir) through
# the 80 cm central window. Proportions from NASA public-domain Cupola photos and the ESA/NASA fact sheet: central window
# 79.8 cm diameter, six trapezoid side windows, dome about 2.95 m across. Renders RGBA layers with every window transparent.
# usage: blender -b -P orbit-cupola.py -- <outdir> <width> <height> <samples> [layers=far,near] [ring_px=775] [cam_h=0.10] [exposure=0] [sun=8] [earth=1] [cabin=1] [sun_elevation_deg=2.6] [fstop=6]
#   ring_px: radius of the nadir window's clear aperture in pixels of a 1920-wide frame (the page shows the frame at 104%,
#   so 775 px is 806 px on screen; the corner of the middle 70% of the screen is 771 px from the centre).
import bpy, bmesh, math, sys, random
from mathutils import Vector, Matrix
argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
OUT = argv[0] if len(argv) > 0 else '/tmp/cupola'
W = int(argv[1]) if len(argv) > 1 else 960
H = int(argv[2]) if len(argv) > 2 else 540
SPP = int(argv[3]) if len(argv) > 3 else 32
LAYERS = (argv[4] if len(argv) > 4 else 'far,near').split(',')
random.seed(7)

bpy.ops.wm.read_factory_settings(use_empty=True)
sc = bpy.context.scene

# ---------- materials ----------
def mat(name, color, metal=0.0, rough=0.5, bump=0.0, scale=60.0, aniso=0.0, emit=None, emit_s=0.0, spec=0.5):
    m = bpy.data.materials.new(name); m.use_nodes = True
    nt = m.node_tree; b = next(n for n in nt.nodes if n.type == 'BSDF_PRINCIPLED')
    b.inputs['Base Color'].default_value = (*color, 1)
    b.inputs['Metallic'].default_value = metal
    b.inputs['Roughness'].default_value = rough
    try: b.inputs['Anisotropic'].default_value = aniso
    except Exception: pass
    if emit:
        b.inputs['Emission Color'].default_value = (*emit, 1); b.inputs['Emission Strength'].default_value = emit_s
    if bump > 0:
        tex = nt.nodes.new('ShaderNodeTexNoise'); tex.inputs['Scale'].default_value = scale; tex.inputs['Detail'].default_value = 8
        bm = nt.nodes.new('ShaderNodeBump'); bm.inputs['Strength'].default_value = bump; bm.inputs['Distance'].default_value = 0.002
        nt.links.new(tex.outputs['Fac'], bm.inputs['Height']); nt.links.new(bm.outputs['Normal'], b.inputs['Normal'])
        # roughness variation (fingerprints, wear)
        tex2 = nt.nodes.new('ShaderNodeTexNoise'); tex2.inputs['Scale'].default_value = 7; tex2.inputs['Detail'].default_value = 4
        mr = nt.nodes.new('ShaderNodeMapRange'); mr.inputs['To Min'].default_value = rough * 0.75; mr.inputs['To Max'].default_value = min(1, rough * 1.35)
        nt.links.new(tex2.outputs['Fac'], mr.inputs['Value']); nt.links.new(mr.outputs['Result'], b.inputs['Roughness'])
    return m

M = dict(
  alu = mat('alu', (0.50, 0.51, 0.53), metal=1, rough=0.42, bump=0.15, scale=300, aniso=0.3),
  alu_dark = mat('alu_dark', (0.22, 0.23, 0.25), metal=1, rough=0.5, bump=0.2, scale=200),
  paint = mat('paint', (0.62, 0.62, 0.60), rough=0.55, bump=0.08, scale=40),
  panel = mat('panel', (0.50, 0.50, 0.48), rough=0.7, bump=0.25, scale=90),
  steel = mat('steel', (0.55, 0.55, 0.57), metal=1, rough=0.25),
  black = mat('black', (0.025, 0.025, 0.027), rough=0.45, bump=0.1, scale=400),
  rubber = mat('rubber', (0.018, 0.018, 0.02), rough=0.8, bump=0.6, scale=500),
  velcro = mat('velcro', (0.06, 0.06, 0.065), rough=0.95, bump=1.0, scale=900),
  velcro_w = mat('velcro_w', (0.55, 0.55, 0.52), rough=0.95, bump=1.0, scale=900),
  cable = mat('cable', (0.04, 0.04, 0.045), rough=0.35),
  cable_g = mat('cable_g', (0.20, 0.21, 0.22), rough=0.4),
  rail = mat('rail', (0.36, 0.40, 0.46), rough=0.4, bump=0.05),
  glassl = mat('glassl', (0.02, 0.02, 0.02), rough=0.05),
  bore = mat('bore', (0.13, 0.135, 0.145), metal=1, rough=0.38, bump=0.1, scale=260),
  cream = mat('cream', (0.66, 0.63, 0.56), rough=0.38, bump=0.06, scale=50),
  rail_b = mat('rail_b', (0.06, 0.17, 0.52), metal=0.85, rough=0.32),
  label = mat('label', (0.75, 0.72, 0.55), rough=0.6),
  screen = mat('screen', (0.0, 0.0, 0.0), rough=0.2, emit=(0.55, 0.65, 0.8), emit_s=1.2),
)

def link(o, coll):
    coll.objects.link(o); return o

FAR = bpy.data.collections.new('far'); sc.collection.children.link(FAR)
NEAR = bpy.data.collections.new('near'); sc.collection.children.link(NEAR)
GLASS = bpy.data.collections.new('glass'); sc.collection.children.link(GLASS)
LIGHTS = bpy.data.collections.new('lights'); sc.collection.children.link(LIGHTS)

def mesh_obj(name, bm, material, coll=FAR, smooth=False):
    me = bpy.data.meshes.new(name); bm.to_mesh(me); bm.free()
    if smooth:
        for p in me.polygons: p.use_smooth = True
    o = bpy.data.objects.new(name, me); me.materials.append(material); link(o, coll); return o

def lathe(name, prof, segs, material, coll=FAR, smooth=True):
    """prof: list of (r, z) points; revolve around Z."""
    bm = bmesh.new(); rings = []
    for i in range(segs):
        a = 2 * math.pi * i / segs
        rings.append([bm.verts.new((r * math.cos(a), r * math.sin(a), z)) for r, z in prof])
    for i in range(segs):
        A, B = rings[i], rings[(i + 1) % segs]
        for j in range(len(prof) - 1):
            bm.faces.new((A[j], A[j + 1], B[j + 1], B[j]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    o = mesh_obj(name, bm, material, coll, smooth)
    o.data.shade_smooth() if hasattr(o.data, 'shade_smooth') else None
    return o

def add_bevel(o, w=0.002, segs=2):
    m = o.modifiers.new('bev', 'BEVEL'); m.width = w; m.segments = segs; m.limit_method = 'ANGLE'
    return o

def cyl(name, r, depth, loc, rot=(0, 0, 0), material=None, verts=24, coll=FAR, bevel=0.0):
    bm = bmesh.new(); bmesh.ops.create_cone(bm, cap_ends=True, segments=verts, radius1=r, radius2=r, depth=depth)
    o = mesh_obj(name, bm, material, coll, smooth=verts > 8)
    o.location = loc; o.rotation_euler = rot
    if bevel: add_bevel(o, bevel)
    return o

def box(name, size, loc, rot=(0, 0, 0), material=None, coll=FAR, bevel=0.0):
    bm = bmesh.new(); bmesh.ops.create_cube(bm, size=1)
    for v in bm.verts: v.co = Vector((v.co.x * size[0], v.co.y * size[1], v.co.z * size[2]))
    o = mesh_obj(name, bm, material, coll)
    o.location = loc; o.rotation_euler = rot
    if bevel: add_bevel(o, bevel, 3)
    return o

def tube(name, pts, radius, material, coll=FAR, res=12):
    cu = bpy.data.curves.new(name, 'CURVE'); cu.dimensions = '3D'; cu.bevel_depth = radius; cu.bevel_resolution = 4
    cu.use_fill_caps = True; cu.resolution_u = res
    sp = cu.splines.new('BEZIER'); sp.bezier_points.add(len(pts) - 1)
    for p, c in zip(sp.bezier_points, pts):
        p.co = c; p.handle_left_type = p.handle_right_type = 'AUTO'
    o = bpy.data.objects.new(name, cu); cu.materials.append(material); link(o, coll); return o

# one bolt (hex head + washer), instanced
def bolt_mesh(size=0.009):
    bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=True, segments=6, radius1=size, radius2=size, depth=size * 0.8,
                          matrix=Matrix.Translation((0, 0, size * 0.4 + size * 0.15)))
    bmesh.ops.create_cone(bm, cap_ends=True, segments=20, radius1=size * 1.35, radius2=size * 1.35, depth=size * 0.3,
                          matrix=Matrix.Translation((0, 0, size * 0.15)))
    me = bpy.data.meshes.new('bolt'); bm.to_mesh(me); bm.free(); me.materials.append(M['steel']); return me
BOLT = bolt_mesh(); BOLT_S = bolt_mesh(0.006)

def place_bolt(loc, normal, me=BOLT, coll=FAR, spin=None):
    o = bpy.data.objects.new('bolt', me); link(o, coll)
    o.location = loc
    q = Vector((0, 0, 1)).rotation_difference(Vector(normal).normalized())
    o.rotation_mode = 'QUATERNION'; o.rotation_quaternion = q @ Matrix.Rotation(spin if spin is not None else random.random() * math.pi, 4, 'Z').to_quaternion()
    return o

# ---------- the central (nadir) window assembly ----------
RA = 0.40  # clear aperture radius (79.8 cm window)
# bore of the window housing, then the scratch-pane retaining ring, then the forged ring
lathe('bore', [(RA, -0.035), (RA, -0.006), (RA + 0.004, 0.0), (RA + 0.012, 0.010)], 160, M['bore'])
lathe('scratch_ring', [(RA + 0.012, 0.010), (RA + 0.014, 0.020), (RA + 0.020, 0.024), (RA + 0.052, 0.024), (RA + 0.058, 0.018), (RA + 0.060, 0.006)], 160, M['alu'])
lathe('forged_ring', [(RA + 0.060, 0.006), (RA + 0.066, 0.006), (RA + 0.068, 0.040), (RA + 0.074, 0.046), (RA + 0.120, 0.046), (RA + 0.126, 0.040), (RA + 0.128, 0.020), (RA + 0.150, 0.020), (RA + 0.154, 0.016)], 180, M['cream'])
for i in range(36):
    a = 2 * math.pi * (i + 0.5) / 36; r = RA + 0.036
    place_bolt((r * math.cos(a), r * math.sin(a), 0.024), (0, 0, 1), BOLT_S)
for i in range(48):
    a = 2 * math.pi * i / 48; r = RA + 0.097
    place_bolt((r * math.cos(a), r * math.sin(a), 0.046), (0, 0, 1))
# velcro squares and blank placards on the forged ring (the crew stick everything down), seeded so renders repeat
for i, adeg in enumerate([-38, -29, -11, 9, 21, 33, 44, 139, 152, 163, 171, 190, 201, 214, 221]):
    a = math.radians(adeg + 30); r = RA + 0.097 + (0.0 if i % 3 else 0.004)
    w = random.uniform(0.022, 0.034); l = random.uniform(0.03, 0.055)
    m = [M['velcro'], M['velcro_w'], M['label'], M['velcro']][i % 4]
    o = box('ring_patch%d' % i, (w, l, 0.003), (r * math.cos(a + 0.065), r * math.sin(a + 0.065), 0.048), (0, 0, a + random.uniform(-0.05, 0.05)), m, bevel=0.0008)
# shutter knobs at the foot of the two level ribs (the window shutters are cranked by hand from inside)
R0, Z0 = RA + 0.154, 0.016   # inner hexagon (circumradius) where the facets start
for adeg in (30, 210):
    a = math.radians(adeg); c = Vector(((R0 + 0.035) * math.cos(a), (R0 + 0.035) * math.sin(a), Z0 + 0.075))
    n = (Vector((-math.cos(a), -math.sin(a), 0)) * 0.5 + Vector((0, 0, 1))).normalized()
    q = Vector((0, 0, 1)).rotation_difference(n)
    for nm, r, d, off, m in (('knob_base', 0.030, 0.008, 0.0, 'alu_dark'), ('knob', 0.022, 0.022, 0.014, 'black'), ('knob_cap', 0.010, 0.004, 0.027, 'label')):
        o = cyl(nm, r, d, c + n * off, material=M[m], verts=36, bevel=0.002); o.rotation_mode = 'QUATERNION'; o.rotation_quaternion = q
# glass pane (for the reflection layer only)
bm = bmesh.new(); bmesh.ops.create_circle(bm, cap_ends=True, segments=128, radius=RA + 0.01)
gl = mesh_obj('glass_pane', bm, M['glassl'], GLASS); gl.location = (0, 0, -0.03)
gl.visible_shadow = False

# ---------- the dome: six trapezoid facets with side windows ----------
R0, Z0 = RA + 0.154, 0.016   # inner hexagon (circumradius) where facets start
R1, Z1 = 1.48, 0.98          # outer hexagon at the base of the Cupola
def facet(k):
    a0 = math.radians(60 * k - 30); a1 = math.radians(60 * k + 30)
    P = [Vector((R0 * math.cos(a0), R0 * math.sin(a0), Z0)), Vector((R0 * math.cos(a1), R0 * math.sin(a1), Z0)),
         Vector((R1 * math.cos(a1), R1 * math.sin(a1), Z1)), Vector((R1 * math.cos(a0), R1 * math.sin(a0), Z1))]
    # window inset (trapezoid): u along the facet width, v from top (inner) to bottom (outer)
    def at(u, v):
        top = P[0].lerp(P[1], u); bot = P[3].lerp(P[2], u); return top.lerp(bot, v)
    ins = [(0.22, 0.075), (0.78, 0.075), (0.84, 0.78), (0.16, 0.78)]   # narrow enough that the frame shows in the corners of the picture
    # widen at the bottom like the real trapezoids: interpolate the u-inset with v
    Wn = [at(u, v) for u, v in ins]
    nrm = (P[1] - P[0]).cross(P[3] - P[0]).normalized()
    if nrm.dot(-(P[0] + P[2]) / 2) < 0: nrm = -nrm  # inward (toward axis)
    bm = bmesh.new(); vo = [bm.verts.new(p) for p in P]; vi = [bm.verts.new(p) for p in Wn]
    for i in range(4):
        j = (i + 1) % 4; bm.faces.new((vo[i], vo[j], vi[j], vi[i]))
    o = mesh_obj('facet%d' % k, bm, M['paint'])
    s = o.modifiers.new('sol', 'SOLIDIFY'); s.thickness = 0.05; s.offset = 1
    add_bevel(o, 0.004, 2)
    # raised window frame (picture frame) around the side window
    bm = bmesh.new(); fo = []; fi = []
    for i, (u, v) in enumerate(ins):
        du = -0.035 if u < 0.5 else 0.035
        dv = -0.05 if v < 0.5 else 0.05
        fo.append(bm.verts.new(at(u + du, v + dv) + nrm * 0.03)); fi.append(bm.verts.new(Wn[i] + nrm * 0.03))
    vb = [bm.verts.new(p) for p in Wn]
    for i in range(4):
        j = (i + 1) % 4
        bm.faces.new((fo[i], fo[j], fi[j], fi[i])); bm.faces.new((fi[i], fi[j], vb[j], vb[i]))
    fr = mesh_obj('wframe%d' % k, bm, M['alu'])
    s = fr.modifiers.new('sol', 'SOLIDIFY'); s.thickness = 0.012; add_bevel(fr, 0.003, 2)
    # bolts round the side window
    for i in range(4):
        j = (i + 1) % 4; n = 9 if i % 2 == 0 else 7
        for t in range(n):
            f = (t + 0.5) / n
            u = ins[i][0] + (ins[j][0] - ins[i][0]) * f; v = ins[i][1] + (ins[j][1] - ins[i][1]) * f
            du = -0.018 if u < 0.5 else 0.018; dv = -0.025 if v < 0.5 else 0.025
            if i % 2 == 0: du = 0
            else: dv = 0
            place_bolt(at(u + du, v + dv) + nrm * 0.042, nrm, BOLT_S)
    # shutter crank on the frame below the window (the shutters are opened by hand from inside)
    c = at(0.5, 0.88) + nrm * 0.03
    hub = cyl('crank_hub%d' % k, 0.028, 0.03, c + nrm * 0.015, material=M['alu_dark'], verts=32, bevel=0.003)
    hub.rotation_euler = Vector((0, 0, 1)).rotation_difference(nrm).to_euler()
    tangent = (P[1] - P[0]).normalized()
    arm_end = c + nrm * 0.04 + tangent * 0.07
    tube('crank_arm%d' % k, [c + nrm * 0.034, c + nrm * 0.04 + tangent * 0.035, arm_end], 0.007, M['alu'])
    knob = cyl('crank_knob%d' % k, 0.011, 0.045, arm_end + nrm * 0.022, material=M['black'], verts=20, bevel=0.003)
    knob.rotation_euler = Vector((0, 0, 1)).rotation_difference(nrm).to_euler()
    # placards and velcro on the facet, below the window
    for t in range(random.randint(1, 3)):
        u = random.uniform(0.15, 0.85); v = random.uniform(0.84, 0.95)
        p = at(u, v) + nrm * 0.032
        pl = box('velcro%d_%d' % (k, t), (random.uniform(0.04, 0.09), random.uniform(0.02, 0.04), 0.003), p,
                 material=random.choice([M['velcro'], M['velcro_w']]))
        pl.rotation_mode = 'QUATERNION'; pl.rotation_quaternion = Vector((0, 0, 1)).rotation_difference(nrm) @ Matrix.Rotation(math.atan2(tangent.y, tangent.x), 4, 'Z').to_quaternion()
    return P, nrm, at

FAC = [facet(k) for k in range(6)]

# ribs between the facets (the forged dome's structural members), with a rail on each
for k in range(6):
    a = math.radians(60 * k - 30)
    p0 = Vector((R0 * math.cos(a), R0 * math.sin(a), Z0)); p1 = Vector((R1 * math.cos(a), R1 * math.sin(a), Z1))
    d = (p1 - p0); L = d.length
    o = box('rib%d' % k, (0.075, 0.06, L), (p0 + p1) / 2 + Vector((0, 0, 0.015)), material=M['alu'], bevel=0.006)
    o.rotation_mode = 'QUATERNION'
    o.rotation_quaternion = Vector((0, 0, 1)).rotation_difference(d.normalized()) @ Matrix.Rotation(a + math.pi / 2, 4, 'Z').to_quaternion()
    inward = Vector((-math.cos(a), -math.sin(a), 0.0))
    # bolts along the rib
    for t in range(10):
        f = 0.06 + t * 0.1
        place_bolt(p0.lerp(p1, f) + inward * 0.03 + Vector((0, 0, 0.05)), Vector((0, 0, 0.25)) + inward, BOLT_S)

# handrails: three on the ribs (blue-grey anodised, stand-off feet), as in the Cupola photos
def handrail(a_deg, f0, f1, lift=0.075):
    a = math.radians(a_deg)
    p0 = Vector((R0 * math.cos(a), R0 * math.sin(a), Z0)); p1 = Vector((R1 * math.cos(a), R1 * math.sin(a), Z1))
    inward = Vector((-math.cos(a), -math.sin(a), 0.0)); up = Vector((0, 0, 1))
    off = inward * 0.02 + up * 0.03
    A = p0.lerp(p1, f0) + off; B = p0.lerp(p1, f1) + off
    n = (inward * 0.6 + up).normalized()
    pts = [A, A + n * lift * 0.7, A.lerp(B, 0.12) + n * lift, A.lerp(B, 0.88) + n * lift, B + n * lift * 0.7, B]
    tube('handrail', pts, 0.0125, M['rail'])
    for P in (A, B):
        foot = cyl('rail_foot', 0.022, 0.012, P, material=M['alu_dark'], verts=24, bevel=0.002)
        foot.rotation_euler = up.rotation_difference(n).to_euler()
handrail(-30, 0.08, 0.42); handrail(150, 0.08, 0.40); handrail(90, 0.10, 0.45)

# outer ceiling of the cupola (the hatch ring behind the camera) so reflections have something
lathe('base_ring', [(R1 - 0.05, Z1 + 0.02), (R1 + 0.05, Z1 + 0.02), (R1 + 0.05, Z1 + 0.2), (0.9, 1.3), (0.0, 1.35)], 64, M['panel'])

# ---------- the lens: an equisolid fisheye, eye close to the nadir window ----------
# r = 2 f sin(theta / 2): the periphery is compressed, so the ribs and the trapezoid side windows around the round
# window still fit in the corners of a 16:9 frame whose middle is all window.
RING_PX = float(argv[5]) if len(argv) > 5 else 775.0
CAMH = float(argv[6]) if len(argv) > 6 else 0.10
ROT = math.radians(30)   # turn the eye so two ribs lie level (left and right) and four side windows fill the corners
THB = math.atan2(RA, CAMH + 0.035)             # the deep edge of the bore is what limits the clear aperture
F_PX = RING_PX / (2 * math.sin(THB / 2))       # focal length in pixels of the 1920-wide frame
def at_screen(px, py, D):
    """world point D metres from the eye along the ray through pixel (px, py) of the 1920x1080 frame"""
    dx, dy = px - 960, 540 - py; rr = math.hypot(dx, dy); th = 2 * math.asin(min(0.999, rr / (2 * F_PX))); ph = math.atan2(dy, dx) + ROT
    return Vector((D * math.sin(th) * math.cos(ph), D * math.sin(th) * math.sin(ph), CAMH - D * math.cos(th)))
def proj(p):
    d = Vector(p) - Vector((0, 0, CAMH)); th = math.acos(max(-1, min(1, -d.z / d.length))); ph = math.atan2(d.y, d.x) - ROT
    rr = 2 * F_PX * math.sin(th / 2)
    return round(960 + rr * math.cos(ph)), round(540 - rr * math.sin(ph))

def seg(name, a, b, r, material, coll=NEAR, verts=40, bevel=0.002):
    """a cylinder from a to b"""
    a = Vector(a); b = Vector(b); d = b - a
    o = cyl(name, r, d.length, (a + b) / 2, material=material, coll=coll, verts=verts, bevel=bevel)
    o.rotation_mode = 'QUATERNION'; o.rotation_quaternion = Vector((0, 0, 1)).rotation_difference(d.normalized()); return o

M['lens_w'] = mat('lens_w', (0.72, 0.71, 0.68), rough=0.42, bump=0.05, scale=300)
M['cable_w'] = mat('cable_w', (0.66, 0.66, 0.63), rough=0.45)
M['cable_o'] = mat('cable_o', (0.60, 0.13, 0.01), rough=0.5)
M['lamp'] = mat('lamp', (0.0, 0.0, 0.0), rough=0.3, emit=(1.0, 0.62, 0.30), emit_s=14.0)
M['kapton'] = mat('kapton', (0.72, 0.48, 0.10), metal=0.6, rough=0.3)

# a DSLR with a white telephoto on a bracket, top right, left pointing down at the Earth (we see the barrel from behind)
def camera_rig():
    tail = at_screen(1915, -30, 0.36); tip = at_screen(1690, 122, 0.30)
    d = (tip - tail).normalized(); q = Vector((0, 0, 1)).rotation_difference(d)
    def along(t): return tail + d * t
    L = (tip - tail).length
    # barrel: white body, black focus and zoom rings, hood
    stack = [(0.00, 0.30, 0.034, M['lens_w']), (0.30, 0.10, 0.036, M['rubber']), (0.40, 0.22, 0.035, M['lens_w']),
             (0.62, 0.07, 0.037, M['rubber']), (0.69, 0.09, 0.036, M['lens_w']), (0.78, 0.22, 0.042, M['black'])]
    for t, w, r, m in stack:
        seg('lens', along(t * L), along((t + w) * L), r, m, verts=56, bevel=0.003)
    seg('lens_ring', along(0.385 * L), along(0.40 * L), 0.0362, M['kapton'], verts=56, bevel=0.0)
    # body behind the lens (mostly out of frame), strap floating off it
    body = box('cam_body', (0.12, 0.09, 0.07), tail - d * 0.04, material=M['black'], coll=NEAR, bevel=0.012)
    body.rotation_mode = 'QUATERNION'; body.rotation_quaternion = q
    # tripod collar and the bracket arm to the rib
    seg('collar', along(0.45 * L), along(0.52 * L), 0.040, M['alu_dark'], verts=48)
    side = d.cross(Vector((0, 0, 1))).normalized()
    foot = along(0.485 * L) + side * 0.055
    seg('collar_foot', along(0.485 * L) + side * 0.035, foot, 0.012, M['alu_dark'], verts=20)
    tube('cam_arm', [foot, foot + side * 0.08 + Vector((0, 0, 0.05)), foot + side * 0.20 + Vector((0, 0, 0.16))], 0.011, M['alu'], NEAR)
camera_rig()

# a blue anodised handrail close to the eye, lower left (the crew hold on to these at the window)
def near_rail():
    pts = [at_screen(x, y, D) for x, y, D in [(-90, 770, 0.30), (20, 868, 0.25), (150, 968, 0.235), (262, 1085, 0.25), (330, 1180, 0.30)]]
    tube('near_rail', pts, 0.0125, M['rail_b'], NEAR)
    seg('rail_foot', at_screen(40, 1010, 0.26), at_screen(-60, 1120, 0.33), 0.016, M['alu_dark'])
near_rail()

# cables in micro-gravity loops (near layer): a white data cable upper left, an orange-sleeved one lower right
def cables():
    def path(pts): return [at_screen(x, y, D) for x, y, D in pts]
    tube('cable_a', path([(-40, 300, 0.40), (70, 205, 0.36), (150, 95, 0.34), (265, 62, 0.36), (330, -40, 0.42)]), 0.0065, M['cable_w'], NEAR)
    tube('cable_b', path([(-30, 120, 0.44), (60, 80, 0.40), (120, -30, 0.42)]), 0.005, M['cable'], NEAR)
    tube('cable_c', path([(1960, 880, 0.42), (1840, 915, 0.37), (1745, 985, 0.35), (1700, 1045, 0.36), (1730, 1120, 0.42)]), 0.0065, M['cable_o'], NEAR)
    tube('cable_d', path([(1975, 1000, 0.40), (1880, 1010, 0.37), (1820, 1100, 0.40)]), 0.005, M['cable'], NEAR)
cables()

# ---------- lights: cold Earth light through the windows, warm cabin light from behind the eye, one shaft of sun ----------
def area(name, loc, rot, size, energy, color, shape='DISK', cam=False):
    ld = bpy.data.lights.new(name, 'AREA'); ld.shape = shape; ld.size = size; ld.energy = energy; ld.color = color
    o = bpy.data.objects.new(name, ld); link(o, LIGHTS); o.location = loc; o.rotation_euler = rot
    o.visible_glossy = False; o.visible_camera = False; return o
EARTH = float(argv[9]) if len(argv) > 9 else 1.0
CABIN = float(argv[10]) if len(argv) > 10 else 1.0
area('earth', (0, 0, -1.0), (math.pi, 0, 0), 3.2, 260 * EARTH, (0.52, 0.72, 1.0))
for k in range(6):   # Earth-shine through each side window
    a = math.radians(60 * k)
    o = area('earth_side%d' % k, (2.3 * math.cos(a), 2.3 * math.sin(a), 0.1), (0, 0, 0), 1.6, 60 * EARTH, (0.55, 0.74, 1.0))
    o.rotation_euler = Vector((math.cos(a), math.sin(a), -0.25)).to_track_quat('Z', 'Y').to_euler()
# the sun, low, through the side windows on the left of the frame: one hard shaft raking across the right-hand facets
sun = bpy.data.lights.new('sun', 'SUN'); sun.energy = float(argv[8]) if len(argv) > 8 else 8.0; sun.angle = math.radians(0.6); sun.color = (1.0, 0.96, 0.90)
so = bpy.data.objects.new('sun', sun); link(so, LIGHTS)
SUN_EL = float(argv[11]) if len(argv) > 11 else 2.6   # degrees above the window plane: grazing, so it lights the far wall of the bore and the ring's inner steps
so.rotation_euler = Vector((0.96, 0.26, math.tan(math.radians(SUN_EL)))).to_track_quat('-Z', 'Y').to_euler()
# cabin light: warm, soft, from the hatch behind us
area('cabin', (0.55, -0.35, 1.0), (math.radians(14), math.radians(22), 0), 0.9, 44 * CABIN, (1.0, 0.70, 0.42))
area('cabin2', (-0.6, 0.5, 0.95), (math.radians(20), math.radians(-25), 0), 0.6, 5 * CABIN, (1.0, 0.80, 0.60))

wd = bpy.data.worlds.new('w'); sc.world = wd; wd.use_nodes = True
bg = next(n for n in wd.node_tree.nodes if n.type == 'BACKGROUND'); bg.inputs[0].default_value = (0.004, 0.005, 0.007, 1); bg.inputs[1].default_value = 1

# ---------- camera ----------
camd = bpy.data.cameras.new('cam'); camd.type = 'PANO'
def cset(k, v):
    try: setattr(camd, k, v)
    except Exception: setattr(camd.cycles, k, v)
cset('panorama_type', 'FISHEYE_EQUISOLID')
camd.sensor_fit = 'HORIZONTAL'; camd.sensor_width = 36; camd.sensor_height = 36
cam = bpy.data.objects.new('cam', camd); link(cam, sc.collection)
cam.location = (0.0, 0.0, CAMH); cam.rotation_euler = (0, 0, ROT)
FSTOP = float(argv[12]) if len(argv) > 12 else 6.0   # 0 = no depth of field
if FSTOP > 0:
    camd.dof.use_dof = True; camd.dof.focus_distance = 0.62; camd.dof.aperture_fstop = FSTOP; camd.lens = 50
sc.camera = cam

# ---------- render ----------
sc.render.engine = 'CYCLES'
try: sc.cycles.device = 'CPU'
except Exception: pass
sc.cycles.samples = SPP; sc.cycles.use_denoising = True
try: sc.cycles.denoiser = 'OPENIMAGEDENOISE'
except Exception: pass
sc.cycles.max_bounces = 6; sc.cycles.glossy_bounces = 4; sc.cycles.transparent_max_bounces = 4
sc.render.film_transparent = True
# Cycles maps the sensor onto the frame, so render a square whose side is the 16:9 frame's diagonal and crop the 16:9 band:
# the fisheye then reaches the frame's corners
S = int(math.ceil(math.hypot(W, H) / 2) * 2)
cset('fisheye_lens', F_PX * (W / 1920.0) * 36.0 / S)   # mm on a 36 mm sensor that is S pixels wide
cset('fisheye_fov', math.radians(340))
sc.render.resolution_x = S; sc.render.resolution_y = S; sc.render.resolution_percentage = 100
sc.render.use_border = True; sc.render.use_crop_to_border = True
sc.render.border_min_x = 0.5 - W / S / 2; sc.render.border_max_x = 0.5 + W / S / 2
sc.render.border_min_y = 0.5 - H / S / 2; sc.render.border_max_y = 0.5 + H / S / 2
sc.render.image_settings.file_format = 'PNG'; sc.render.image_settings.color_mode = 'RGBA'; sc.render.image_settings.color_depth = '8'
try: sc.view_settings.view_transform = 'AgX'; sc.view_settings.look = 'AgX - Medium High Contrast'
except Exception: pass
sc.view_settings.exposure = float(argv[7]) if len(argv) > 7 else 0.0

vl0 = sc.view_layers[0]; vl0.name = 'far'
def setup(vl, mode):
    lc = {c.name: c for c in vl.layer_collection.children}
    lc['glass'].exclude = True
    if mode == 'far': lc['near'].indirect_only = True
    elif mode == 'near': lc['far'].indirect_only = True
setup(vl0, 'far')
vl = sc.view_layers.new('near'); setup(vl, 'near')
sc.render.use_single_layer = True
import os; os.makedirs(OUT, exist_ok=True)
print('PROJ f_px', round(F_PX, 1), 'bore deep edge', proj((RA * math.cos(ROT), RA * math.sin(ROT), -0.035)), 'ring out', proj((R0 * math.cos(ROT), R0 * math.sin(ROT), Z0)),
      'corner theta deg', round(math.degrees(2 * math.asin(min(0.999, 1101 / (2 * F_PX)))), 1))
for name in LAYERS:
    for v in sc.view_layers: v.use = (v.name == name)
    sc.render.filepath = os.path.join(OUT, 'cupola-%s.png' % name)
    bpy.ops.render.render(write_still=True, layer=name)
    print('WROTE', sc.render.filepath)
