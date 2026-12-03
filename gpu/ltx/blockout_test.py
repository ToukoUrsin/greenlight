"""Crude stand-in blockout for proving LTX control mode (until the blender lane ships its renderer).
Run: ~/.local/bin/blender -b -P gpu/ltx/blockout_test.py -- OUT_DIR [16:9|9:16] [frames] [engine]
Writes OUT_DIR/blockout.mp4 (flat grey blocks) and OUT_DIR/depth.mp4 (inverse depth, near = white), 24 fps.
"""
import math
import os
import subprocess
import sys
from pathlib import Path

import bpy

argv = sys.argv[sys.argv.index("--") + 1:]
out = Path(argv[0]); out.mkdir(parents=True, exist_ok=True)
aspect = argv[1] if len(argv) > 1 else "9:16"
frames = int(argv[2]) if len(argv) > 2 else 97
engine = argv[3] if len(argv) > 3 else "BLENDER_EEVEE"
W, H = (1280, 720) if aspect == "16:9" else (720, 1280)

bpy.ops.wm.read_factory_settings(use_empty=True)
sc = bpy.context.scene
sc.render.resolution_x, sc.render.resolution_y, sc.render.resolution_percentage = W, H, 100
sc.render.fps = 24
sc.frame_start, sc.frame_end = 1, frames


def mat(name, rgb):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    b = next(n for n in m.node_tree.nodes if n.type == "BSDF_PRINCIPLED")
    b.inputs["Base Color"].default_value = (*rgb, 1)
    b.inputs["Roughness"].default_value = 0.8
    return m


grey, dark, light, accent = mat("grey", (0.45, 0.45, 0.45)), mat("dark", (0.2, 0.2, 0.2)), mat("light", (0.7, 0.7, 0.7)), mat("accent", (0.75, 0.45, 0.2))


def add(kind, loc, scale, m, **kw):
    getattr(bpy.ops.mesh, f"primitive_{kind}_add")(location=loc, **kw)
    o = bpy.context.object
    o.scale = scale
    o.data.materials.append(m)
    return o


add("cube", (0, 0, -0.05), (1.6, 0.9, 0.05), light)           # table top
add("cube", (0, 2.2, 1.0), (4, 0.05, 2.5), dark)              # back wall
add("cube", (0, 0, -1.2), (6, 6, 0.02), dark)                 # floor
add("cylinder", (0, 0, 0.22), (0.085, 0.085, 0.22), accent, vertices=24)   # product: bottle body
add("cylinder", (0, 0, 0.49), (0.035, 0.035, 0.05), grey, vertices=16)     # neck
add("cube", (-0.42, 0.18, 0.12), (0.14, 0.1, 0.12), grey)     # box left
add("cube", (0.4, 0.25, 0.07), (0.1, 0.1, 0.07), grey)        # small box right
add("uv_sphere", (0.28, -0.12, 0.06), (0.06, 0.06, 0.06), grey, segments=16, ring_count=8)
add("cylinder", (-0.2, -0.2, 0.01), (0.12, 0.12, 0.01), grey, vertices=24) # plate
add("cube", (1.1, 2.0, 0.9), (0.5, 0.05, 0.8), light)         # window block on the wall

bpy.ops.object.light_add(type="AREA", location=(1.5, -1.5, 2.5))
k = bpy.context.object; k.data.energy = 120; k.data.size = 2
k.rotation_euler = (math.radians(50), 0, math.radians(40))
w = bpy.data.worlds.new("w"); sc.world = w; w.use_nodes = True
w.node_tree.nodes["Background"].inputs[0].default_value = (0.25, 0.25, 0.25, 1)

bpy.ops.object.empty_add(location=(0, 0, 0.25)); target = bpy.context.object
bpy.ops.object.camera_add(); cam = bpy.context.object; sc.camera = cam
cam.data.lens = 35
c = cam.constraints.new("TRACK_TO"); c.target = target; c.track_axis = "TRACK_NEGATIVE_Z"; c.up_axis = "UP_Y"
# push-in with a small arc
cam.location = (0.9, -2.6, 0.9); cam.keyframe_insert("location", frame=1)
cam.location = (0.25, -1.25, 0.5); cam.keyframe_insert("location", frame=frames)

sc.render.engine = engine
if engine == "CYCLES":
    sc.cycles.samples = 8; sc.cycles.use_denoising = False
sc.view_settings.view_transform = "Standard"
sc.render.image_settings.file_format = "PNG"


def render(tag):
    d = out / f"_{tag}"; d.mkdir(exist_ok=True)
    sc.render.filepath = str(d / "f_")
    bpy.ops.render.render(animation=True)
    if os.environ.get("GL_NO_ENCODE"):
        return
    subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-framerate", "24", "-i", str(d / "f_%04d.png"),
                    "-c:v", "libx264", "-crf", "12", "-pix_fmt", "yuv420p", str(out / f"{tag}.mp4")], check=True)


render("blockout")

# depth pass: emission = normalised inverse depth, near = white
NEAR, FAR = 0.6, 8.0
dm = bpy.data.materials.new("depth"); dm.use_nodes = True
nt = dm.node_tree; nt.nodes.clear()
camd = nt.nodes.new("ShaderNodeCameraData")
inv = nt.nodes.new("ShaderNodeMath"); inv.operation = "DIVIDE"; inv.inputs[0].default_value = 1.0
mr = nt.nodes.new("ShaderNodeMapRange"); mr.inputs["From Min"].default_value = 1 / FAR; mr.inputs["From Max"].default_value = 1 / NEAR
em = nt.nodes.new("ShaderNodeEmission"); o = nt.nodes.new("ShaderNodeOutputMaterial")
nt.links.new(camd.outputs["View Z Depth"], inv.inputs[1]); nt.links.new(inv.outputs[0], mr.inputs["Value"])
nt.links.new(mr.outputs["Result"], em.inputs["Color"]); nt.links.new(em.outputs[0], o.inputs["Surface"])
bpy.context.view_layer.material_override = dm
w.node_tree.nodes["Background"].inputs[0].default_value = (0, 0, 0, 1)
for ob in list(bpy.data.objects):
    if ob.type == "LIGHT":
        bpy.data.objects.remove(ob)
sc.view_settings.view_transform = "Raw"
render("depth")
print("BLOCKOUT_DONE", out)
