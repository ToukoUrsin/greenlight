"""Greenlight film kit for finished Blender shots (Cycles on the A100, or CPU). Import inside Blender:

    import sys; sys.path.insert(0, '/workspace/gl/kit'); import kit
    scene = kit.new_scene(1080, 1920, fps=30, frames=90)
    kit.sweep('#efe7da'); prod = kit.relief('cutout.png', 'depth.png', height=0.30)
    kit.rig(scene, [prod], rig='orbit', lens=70, frm=dict(az=-9, elev=6, fill=.5), to=dict(az=9, elev=6, fill=.5), fstop=2.8)
    kit.three_point(accent='#c4572f'); kit.render_setup(scene, samples=48); kit.render_frames(scene, 'frames/')

Metres, Z up, product at the origin facing -Y, camera azimuth 0 on the -Y side (same conventions as the blockout renderer, whose
primitives and camera rigs this kit reuses: kit.B is blender/blockout/blockout.py). See KIT.md.
"""
import bpy, math, os, sys
from mathutils import Vector
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'blockout'))
import blockout as B

def rgb(h):
    """'#rrggbb' -> linear (r, g, b, 1)"""
    return tuple(B._lin(c) for c in B._hex(h)) + (1.0,)

def shade(h, f):
    return '#%02x%02x%02x' % tuple(max(0, min(255, int(c * 255 * f))) for c in B._hex(h))

def new_scene(width=1080, height=1920, fps=30, frames=90):
    s = B.reset(fps)
    s.render.resolution_x, s.render.resolution_y, s.render.resolution_percentage = width, height, 100
    s.frame_start, s.frame_end = 1, frames
    s.world = bpy.data.worlds.new('world')
    return s

# ------------------------------------------------------------------ materials
def _principled(name):
    m = bpy.data.materials.new(name); m.use_nodes = True
    return m, next(n for n in m.node_tree.nodes if n.type == 'BSDF_PRINCIPLED')

def _set(bsdf, **kw):
    for k, v in kw.items():
        if k in bsdf.inputs: bsdf.inputs[k].default_value = v

def mat_plain(colour, roughness=0.5, name='plain', **kw):
    m, b = _principled(name); _set(b, **{'Base Color': rgb(colour), 'Roughness': roughness}); _set(b, **kw); return m
def mat_backdrop(colour, roughness=0.45):   return mat_plain(colour, roughness, 'backdrop')
def mat_ceramic(colour='#f2efe8'):          return mat_plain(colour, 0.18, 'ceramic', **{'Coat Weight': 0.6, 'Coat Roughness': 0.08})
def mat_kraft(colour='#b08d62'):            return mat_plain(colour, 0.85, 'kraft', **{'Sheen Weight': 0.3})
def mat_metal(colour='#c9c9c9', roughness=0.28, brushed=0.6):
    return mat_plain(colour, roughness, 'metal', **{'Metallic': 1.0, 'Anisotropic': brushed})
def mat_foil(colour='#d8c27a'):             return mat_plain(colour, 0.16, 'foil', **{'Metallic': 1.0})
def mat_glass(colour='#ffffff', roughness=0.02, ior=1.5):
    return mat_plain(colour, roughness, 'glass', **{'Transmission Weight': 1.0, 'IOR': ior})
def mat_liquid(colour='#5a2d0c', ior=1.34):
    return mat_plain(colour, 0.0, 'liquid', **{'Transmission Weight': 1.0, 'IOR': ior})
def mat_emission(colour, strength=1.0):
    m, b = _principled('glow'); _set(b, **{'Base Color': (0, 0, 0, 1), 'Emission Color': rgb(colour), 'Emission Strength': strength}); return m

def mat_photo(image_path, keep=0.92, roughness=0.5, coat=0.2, name='photo'):
    """The real photo as a surface: 'keep' of it is emitted (stays pixel-exact whatever the lights do), the rest is lit, with a clear coat that catches a light sweep. Alpha from the image."""
    m, b = _principled(name)
    nt = m.node_tree
    img = bpy.data.images.load(image_path)
    tex = nt.nodes.new('ShaderNodeTexImage'); tex.image = img; tex.extension = 'CLIP'
    mul = nt.nodes.new('ShaderNodeMix'); mul.data_type = 'RGBA'; mul.blend_type = 'MULTIPLY'; mul.inputs['Factor'].default_value = 1.0
    mul.inputs['B'].default_value = (max(0.0, 1 - keep),) * 3 + (1,)
    nt.links.new(tex.outputs['Color'], mul.inputs['A'])
    nt.links.new(mul.outputs['Result'], b.inputs['Base Color'])
    nt.links.new(tex.outputs['Color'], b.inputs['Emission Color'])
    nt.links.new(tex.outputs['Alpha'], b.inputs['Alpha'])
    _set(b, **{'Emission Strength': keep, 'Roughness': roughness, 'Coat Weight': coat, 'Coat Roughness': 0.16, 'Specular IOR Level': 0.15})
    return m

def assign(ob, mat):
    ob.data.materials.clear(); ob.data.materials.append(mat); return ob

def smooth(ob, angle=40):
    me = ob.data
    me.polygons.foreach_set('use_smooth', [True] * len(me.polygons))
    try: me.set_sharp_from_angle(angle=math.radians(angle))
    except Exception: pass
    me.update(); return ob

# ------------------------------------------------------------------ studio sets
def sweep(colour='#e9e4da', width=9, depth=7, height=4.5, y=0.6, roughness=0.42):
    """Seamless studio cove; the floor is at z = 0."""
    ob = B.prim_sweep('sweep', [width, depth, height], dict(radius=1.2)); ob.location = (0, y, 0)
    return assign(smooth(ob, 80), mat_backdrop(colour, roughness))

def pedestal(colour='#d9d2c5', radius=0.16, height=0.22, material=None):
    """Round plinth with its top at z = 0 (so the product still stands at the origin)."""
    ob = B.loft('pedestal', [(0, radius, radius, 0), (height - .006, radius, radius, 0), (height, radius - .006, radius - .006, 0)], seg=64); ob.location = (0, 0, -height)
    return assign(smooth(ob, 50), material or mat_ceramic(colour))

def tabletop(colour='#8a6a4a', width=1.8, depth=1.0, roughness=0.35):
    ob = B.prim_box('table', [width, depth, .05], {}); ob.location = (0, 0.1, -.05)
    return assign(ob, mat_plain(colour, roughness, 'table'))

def daylight_window(strength=600, x=-1.6, z=1.2, size=(1.2, 1.8), colour='#fff1dd'):
    """A large soft source to one side, like a window."""
    return area_light('window', (x, -0.3, z), (0, 0, 0.1), strength, size, colour)

# ------------------------------------------------------------------ lights
def area_light(name, pos, aim, watts, size=(1, 1), colour='#ffffff'):
    d = bpy.data.lights.new(name, 'AREA'); d.shape = 'RECTANGLE'; d.size, d.size_y = size; d.energy = watts; d.color = rgb(colour)[:3]
    ob = bpy.data.objects.new(name, d); bpy.context.scene.collection.objects.link(ob)
    ob.location = pos
    ob.rotation_euler = (Vector(aim) - Vector(pos)).to_track_quat('-Z', 'Y').to_euler()
    ob.visible_camera = False                       # the lamp itself never shows in frame
    return ob

def three_point(accent=None, key=9, fill=2, glow=14, world='#ffffff', world_strength=0.62):
    """Even ambient from the world (soft contact shadow), a soft key from front-left for a directional shadow, a low fill, and a glow on the
    backdrop behind the product (in the accent colour if given). Key and fill do not show in reflections, so only light_sweep() glints."""
    w = bpy.context.scene.world; w.use_nodes = True
    bg = next(n for n in w.node_tree.nodes if n.type == 'BACKGROUND')
    bg.inputs['Color'].default_value = rgb(world); bg.inputs['Strength'].default_value = world_strength
    L = dict(key=area_light('key', (-1.1, -1.5, 1.6), (0, 0, .12), key, (1.3, 1.3)),
             fill=area_light('fill', (1.4, -1.0, .5), (0, 0, .12), fill, (1.2, 1.2)),
             glow=area_light('glow', (0, 1.0, .45), (0, 4.0, 2.2), glow, (1.8, .9), accent or '#ffffff'))
    for k in ('key', 'fill', 'glow'):
        L[k].visible_glossy = False
    return L

def light_sweep(scene, watts=10, x0=-0.9, x1=0.9, y=-0.75, z=0.35, size=(0.08, 1.4), t0=0.15, t1=0.85):
    """A tall thin strip light that travels across in front of the product: its reflection runs over the clear coat and the floor."""
    ob = area_light('sweep_light', (x0, y, z), (x0 * .2, 0, .15), watts, size)
    n = scene.frame_end - scene.frame_start + 1
    for i in range(n):
        u = B.ease((i / max(1, n - 1) - t0) / max(1e-6, t1 - t0), 'ease-in-out')
        x = x0 + (x1 - x0) * u
        ob.location = (x, y, z)
        ob.rotation_euler = (Vector((x * .2, 0, .15)) - Vector((x, y, z))).to_track_quat('-Z', 'Y').to_euler()
        ob.keyframe_insert('location', frame=scene.frame_start + i); ob.keyframe_insert('rotation_euler', frame=scene.frame_start + i)
    return ob

def fade_light(scene, light, t0=0.0, t1=1.0, low=0.0):
    """Bring a light up from 'low' of its power between t0 and t1 seconds (reveal from darkness)."""
    full = light.data.energy
    for i in range(scene.frame_end - scene.frame_start + 1):
        t = i / scene.render.fps
        light.data.energy = full * (low + (1 - low) * B.ease((t - t0) / max(1e-6, t1 - t0), 'ease-in-out'))
        light.data.keyframe_insert('energy', frame=scene.frame_start + i)

# ------------------------------------------------------------------ the real product
def _pixels(path, non_color=True):
    import numpy as np
    img = bpy.data.images.load(path)
    if non_color: img.colorspace_settings.name = 'Non-Color'
    w, h = img.size
    a = np.empty(w * h * 4, np.float32); img.pixels.foreach_get(a)
    return a.reshape(h, w, 4), w, h

def relief(cutout_png, depth_png=None, height=0.30, max_width=0.36, depth_scale=0.22, grid=220, keep=0.9, name='product'):
    """The cutout photo as a depth-displaced relief standing at the origin, facing -Y. Mesh only where the matte is; exact edge from the image alpha.
    depth_scale: relief thickness as a fraction of the smaller side (0 = flat card). Small camera arcs only (about +-12 degrees)."""
    import numpy as np
    A, w, h = _pixels(cutout_png, non_color=False)
    alpha = A[..., 3]
    D = _pixels(depth_png)[0][..., 0] if depth_png and depth_scale > 0 else np.zeros((h, w), np.float32)
    H = height; W = H * w / h
    if W > max_width: W = max_width; H = W * h / w
    nx = max(8, int(grid * min(1.0, w / h))) if w < h else grid
    ny = max(8, int(round(nx * h / w)))
    xs = np.linspace(0, w - 1, nx + 1).astype(int); ys = np.linspace(0, h - 1, ny + 1).astype(int)
    d = D[np.ix_(ys, xs)]; al = alpha[np.ix_(ys, xs)]
    thick = depth_scale * min(W, H)
    verts, uvs, idx = [], [], {}
    faces = []
    def v(i, j):
        k = (i, j)
        if k not in idx:
            idx[k] = len(verts)
            verts.append((-W / 2 + W * i / nx, -thick * float(d[j, i]), H * j / ny))
            uvs.append((i / nx, j / ny))
        return idx[k]
    for j in range(ny):
        for i in range(nx):
            if max(al[j, i], al[j, i + 1], al[j + 1, i], al[j + 1, i + 1]) > 0.02:
                faces.append((v(i, j), v(i + 1, j), v(i + 1, j + 1), v(i, j + 1)))
    me = bpy.data.meshes.new(name); me.from_pydata(verts, [], faces); me.update()
    uv = me.uv_layers.new(name='uv')
    for poly in me.polygons:
        for li in poly.loop_indices:
            uv.data[li].uv = uvs[me.loops[li].vertex_index]
    ob = bpy.data.objects.new(name, me); bpy.context.scene.collection.objects.link(ob)
    me.polygons.foreach_set('use_smooth', [True] * len(me.polygons)); me.update()
    assign(ob, mat_photo(cutout_png, keep=keep))
    ob['role'] = 'product'
    return ob

def shadow_body(prod, depth_frac=0.3, inset=0.06):
    """A relief is a thin sheet and casts almost no shadow. This puts an unseen block of the product's width behind it so the floor gets a real footprint shadow."""
    bpy.context.view_layer.update()
    lo, hi = B.world_bbox([prod])
    w, h = hi.x - lo.x, hi.z - lo.z
    d = max(0.02, depth_frac * min(w, h))
    ob = B.prim_box('shadow_body', [w * (1 - 2 * inset), d, h * (1 - inset)], {})
    ob.location = ((lo.x + hi.x) / 2, hi.y + d / 2 + 0.002, lo.z)
    ob.visible_camera = False; ob.visible_glossy = False
    return assign(ob, mat_plain('#808080', 0.9, 'shadow_body'))

def card(image_png, height=0.30, max_width=0.36, keep=0.9, name='product'):
    """The photo as a flat card standing at the origin (for photos with no clean subject)."""
    return relief(image_png, None, height, max_width, depth_scale=0, grid=8, keep=keep, name=name)

def label(ob, image_path, keep=0.3):
    """Project a photo or label onto a primitive from the front (-Y): UVs from the object's X/Z bounds."""
    me = ob.data
    xs = [v.co.x for v in me.vertices]; zs = [v.co.z for v in me.vertices]
    x0, x1, z0, z1 = min(xs), max(xs), min(zs), max(zs)
    uv = me.uv_layers.new(name='front') if not me.uv_layers else me.uv_layers[0]
    for poly in me.polygons:
        for li in poly.loop_indices:
            co = me.vertices[me.loops[li].vertex_index].co
            uv.data[li].uv = ((co.x - x0) / max(1e-6, x1 - x0), (co.z - z0) / max(1e-6, z1 - z0))
    return assign(ob, mat_photo(image_path, keep=keep, coat=0.2))

def text3d(text, size=0.12, depth=0.02, material=None, font=None, bevel=0.002, name='text'):
    """Extruded 3D type standing at the origin facing -Y, centred, baseline at z = 0."""
    cu = bpy.data.curves.new(name, 'FONT'); cu.body = text; cu.size = size; cu.extrude = depth / 2; cu.bevel_depth = bevel; cu.bevel_resolution = 3
    cu.align_x = 'CENTER'
    if font and os.path.exists(font): cu.font = bpy.data.fonts.load(font)
    ob = bpy.data.objects.new(name, cu); bpy.context.scene.collection.objects.link(ob)
    ob.rotation_euler = (math.radians(90), 0, 0)
    if material: ob.data.materials.append(material)
    bpy.context.view_layer.update()
    lo, hi = B.world_bbox([ob])
    ob.location.z -= lo.z                              # descenders stand on the floor instead of sinking into it
    ob.location.y -= (lo.y + hi.y) / 2
    return ob

def logo_extrude(svg_path, width=0.3, depth=0.02, material=None, bevel=0.0015, name='logo'):
    """An SVG logo as one extruded object standing at the origin facing -Y, base at z = 0."""
    before = set(bpy.data.objects)
    bpy.ops.import_curve.svg(filepath=svg_path)
    obs = [o for o in bpy.data.objects if o not in before and o.type == 'CURVE']
    if not obs: raise RuntimeError('no curves in ' + svg_path)
    for o in obs:
        o.data.dimensions = '2D'; o.data.fill_mode = 'BOTH'; o.data.extrude = 0.5; o.data.bevel_depth = 0
    with bpy.context.temp_override(active_object=obs[0], selected_editable_objects=obs, selected_objects=obs, object=obs[0]):
        bpy.ops.object.convert(target='MESH')
        if len(obs) > 1: bpy.ops.object.join()
    ob = obs[0]; ob.name = name
    bpy.context.view_layer.update()
    lo, hi = B.world_bbox([ob])
    s = width / max(1e-9, hi.x - lo.x)
    for v_ in ob.data.vertices:
        v_.co = Vector(((v_.co.x - (lo.x + hi.x) / 2) * s, (v_.co.y - lo.y) * s, v_.co.z * depth))
    ob.matrix_world.identity(); ob.rotation_euler = (math.radians(90), 0, 0)
    ob.data.materials.clear()
    if material: ob.data.materials.append(material)
    return ob

# ------------------------------------------------------------------ camera
def rig(scene, products, rig='orbit', lens=70, frm=None, to=None, fstop=2.8, ease=None, **kw):
    """A locked camera rig (push-in, orbit, crane, macro-sweep, top-down, static, dolly, keys: same spec as scene.json 'camera'), keyed on every frame, with depth of field on the product."""
    bpy.context.view_layer.update()
    lo, hi = B.world_bbox(products)
    spec = dict(rig=rig, lens=lens, **kw)
    if frm: spec['from'] = frm
    if to: spec['to'] = to
    if ease: spec['ease'] = ease
    n = scene.frame_end - scene.frame_start + 1
    cam = B.build_camera(spec, scene, lo, hi, n, scene.render.fps, first=scene.frame_start)
    if fstop:
        focus = bpy.data.objects.new('focus', None); scene.collection.objects.link(focus)
        focus.location = ((lo.x + hi.x) / 2, lo.y, (lo.z + hi.z) / 2)
        cam.data.dof.use_dof = True; cam.data.dof.focus_object = focus; cam.data.dof.aperture_fstop = fstop
    return cam

# ------------------------------------------------------------------ render
def render_setup(scene, samples=48, gpu=True, denoise=True, view='Standard', exposure=0.0, look=None):
    scene.render.engine = 'CYCLES'
    c = scene.cycles
    device = 'CPU'
    if gpu:
        try:
            prefs = bpy.context.preferences.addons['cycles'].preferences
            for t in ('OPTIX', 'CUDA'):
                try:
                    prefs.compute_device_type = t; prefs.get_devices()
                    devs = [d for d in prefs.devices if d.type == t]
                    if devs:
                        for d in prefs.devices: d.use = d.type == t
                        device = 'GPU'; break
                except Exception:
                    continue
        except Exception as e:
            print('gpu setup:', e)
    c.device = device
    c.samples = samples; c.use_adaptive_sampling = True; c.adaptive_threshold = 0.04
    c.use_denoising = denoise
    try: c.denoiser = 'OPTIX' if device == 'GPU' else 'OPENIMAGEDENOISE'
    except Exception: pass
    c.max_bounces = 6; c.transparent_max_bounces = 8; c.caustics_reflective = False; c.caustics_refractive = False
    scene.render.use_persistent_data = True
    scene.view_settings.view_transform = view; scene.view_settings.exposure = exposure
    if look:
        try: scene.view_settings.look = look
        except Exception: pass
    scene.render.image_settings.file_format = 'PNG'; scene.render.image_settings.color_mode = 'RGB'; scene.render.image_settings.compression = 20   # 10 was written as stored bytes (6.2 MB a frame at 1080x1920): level 1-2 halves the transfer for a little CPU
    print('KIT_RENDER_DEVICE', device)
    return device

def render_frames(scene, outdir, f0=None, f1=None):
    os.makedirs(outdir, exist_ok=True)
    if f0: scene.frame_start = f0
    if f1: scene.frame_end = f1
    scene.render.filepath = os.path.join(outdir, '')
    bpy.ops.render.render(animation=True)

def render_still(scene, path, frame=None):
    if frame: scene.frame_set(frame)
    scene.render.filepath = path
    bpy.ops.render.render(write_still=True)
