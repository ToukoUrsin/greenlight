# Greenlight farm: force Cycles onto the GPU (OptiX, else CUDA, else HIP/oneAPI/Metal, else CPU) without changing the scene script.
# Added by `bun factory/farm.ts blender --gpu` as the first -P. Persistent render handlers re-apply it after any .blend load or
# scene change the scene script makes, right before each render. EEVEE/Workbench scenes are left alone (they use the GPU context anyway).
import bpy, os, sys
from bpy.app.handlers import persistent

_state = {"type": None, "logged": False}

def _prefs():
    try:
        return bpy.context.preferences.addons["cycles"].preferences
    except Exception:
        try:
            import addon_utils; addon_utils.enable("cycles", default_set=True)
            return bpy.context.preferences.addons["cycles"].preferences
        except Exception:
            return None

def setup_devices():
    cp = _prefs()
    if cp is None:
        return None
    order = [os.environ.get("GL_CYCLES_DEVICE", "")] if os.environ.get("GL_CYCLES_DEVICE") else []
    order += ["OPTIX", "CUDA", "HIP", "ONEAPI", "METAL"]
    for t in order:
        try:
            cp.compute_device_type = t
        except Exception:
            continue
        try:
            cp.refresh_devices()
        except Exception:
            try: cp.get_devices()
            except Exception: pass
        devs = [d for d in cp.devices if d.type == t]
        if not devs:
            continue
        for d in cp.devices:
            d.use = (d.type == t)
        _state["type"] = t
        return t
    try: cp.compute_device_type = "NONE"
    except Exception: pass
    _state["type"] = None
    return None

def force(scene):
    if scene is None:
        return
    cp = _prefs()
    # a scene script may reset preferences (read_factory_settings): set the devices up again when they are gone
    if _state["type"] is None or cp is None or cp.compute_device_type != _state["type"] or not any(d.use for d in cp.devices if d.type == _state["type"]):
        setup_devices()
    if scene.render.engine == "CYCLES":
        if _state["type"]:
            scene.cycles.device = "GPU"
        if not _state["logged"]:
            _state["logged"] = True
            print("GL_GPU cycles device=%s scene=%s" % (_state["type"] or "CPU (no GPU found)", scene.name), file=sys.stderr, flush=True)

@persistent
def _on_render(scene, *args):
    try: force(scene)
    except Exception as e: print("GL_GPU warn: %s" % e, file=sys.stderr, flush=True)

@persistent
def _on_load(*args):
    for s in bpy.data.scenes:
        try: force(s)
        except Exception: pass

setup_devices()
for h, f in ((bpy.app.handlers.render_init, _on_render), (bpy.app.handlers.render_pre, _on_render), (bpy.app.handlers.load_post, _on_load)):
    if f not in h:
        h.append(f)
_on_load()
