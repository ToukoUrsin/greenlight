"""Greenlight wan-serve: Wan 2.2 I2V-A14B behind the SPEC HTTP API.

Engine: ComfyUI on 127.0.0.1:8188 (models stay loaded, --highvram). This wrapper owns the job
queue, preprocesses the photo to the target aspect, builds the ComfyUI graph per request and
returns an H.264 yuv420p 30 fps mp4.

  POST /v1/shots            multipart: image=<file>, params=<json>   -> {id, status}
  GET  /v1/shots/{id}       -> {id, status, seconds, file, ...}
  GET  /v1/shots/{id}.mp4   -> video/mp4
  GET  /v1/health           -> gpu, queue, model, loras, seconds per shot
  GET  /v1/loras            -> available LoRA names
Bearer token: /workspace/serve/gpu_token
"""
import asyncio, json, os, random, shutil, subprocess, time, uuid, statistics
from pathlib import Path

import httpx
from fastapi import FastAPI, File, Form, HTTPException, Request, UploadFile
from fastapi.responses import FileResponse, JSONResponse
from PIL import Image, ImageChops, ImageFilter, ImageOps, ImageStat

COMFY = os.environ.get("COMFY_URL", "http://127.0.0.1:8188")
COMFY_DIR = Path(os.environ.get("COMFY_DIR", "/workspace/ComfyUI"))
OUT = Path(os.environ.get("GL_OUT", "/workspace/out"))
LORA_DIR = Path(os.environ.get("GL_LORAS", "/workspace/loras"))
TOKEN = Path(os.environ.get("GL_TOKEN_FILE", "/workspace/serve/gpu_token")).read_text().strip()
NAME = os.environ.get("GL_NAME", "arctic-video")
# relative seconds per shot against arctic-video (RTX PRO 6000 + sage = 1.0). A slower machine reports its queue in
# arctic-video shot equivalents (plus SPEED-1 when idle), so factory/shots.ts, which picks the smallest queue, sends a
# shot to it only when it really finishes sooner. File /workspace/serve/speed or env GL_SPEED; arctic-train (A100) = 2.3.
_sp = Path(os.environ.get("GL_SPEED_FILE", "/workspace/serve/speed"))
SPEED = float(os.environ.get("GL_SPEED") or (_sp.read_text().strip() if _sp.exists() else "1") or 1)
JOBS_DIR = OUT / "jobs"
JOBS_DIR.mkdir(parents=True, exist_ok=True)
(COMFY_DIR / "input" / "gl").mkdir(parents=True, exist_ok=True)

# Default = the full Wan 2.2 I2V-A14B base model as Wan-AI ships it (no distillation): 40 steps, cfg 3.5, flow shift 5,
# high-noise expert until sigma 0.9 (Wan's own boundary for i2v), UniPC. Touko 14:08 EET: no budget modes.
# The lightx2v 4-step distillation is only reachable with params {"fast": true}.
FULL_STEPS = int(os.environ.get("GL_FULL_STEPS", "40"))
FULL_CFG = float(os.environ.get("GL_FULL_CFG", "3.5"))
FULL_SHIFT = float(os.environ.get("GL_FULL_SHIFT", "5.0"))
FULL_SAMPLER = os.environ.get("GL_FULL_SAMPLER", "uni_pc")
BOUNDARY = float(os.environ.get("GL_BOUNDARY", "0.9"))   # Wan 2.2 i2v: high-noise expert while sigma >= 0.9
MODEL = (f"wan2.2-i2v-a14b fp16 (high+low) full base model, {FULL_STEPS} steps cfg {FULL_CFG} shift {FULL_SHIFT} {FULL_SAMPLER}"
         " (fast=true: lightx2v 4-step Seko-V1)")
SIZES = {  # quality -> aspect -> (w, h)
    "480p": {"9:16": (480, 832), "16:9": (832, 480), "1:1": (640, 640), "4:5": (576, 720)},
    "576p": {"9:16": (576, 1024), "16:9": (1024, 576), "1:1": (768, 768), "4:5": (640, 800)},
    "720p": {"9:16": (720, 1280), "16:9": (1280, 720), "1:1": (960, 960), "4:5": (768, 960)},
}
DEFAULT_QUALITY = os.environ.get("GL_DEFAULT_QUALITY", "720p")
# Wan's own negative prompt (Wan2.2 shared_config) + ours. Never "text"/"letters": with real guidance (cfg 3.5) that would
# push the model to wipe the product's real label.
DEFAULT_NEG = ("色调艳丽，过曝，静态，细节模糊不清，字幕，风格，作品，画作，画面，静止，整体发灰，最差质量，低质量，JPEG压缩残留，丑陋的，残缺的，"
               "多余的手指，画得不好的手部，画得不好的脸部，畸形的，毁容的，形态畸形的肢体，手指融合，静止不动的画面，杂乱的背景，三条腿，背景人很多，倒着走, "
               "subtitles, watermark, warped label, changed label text, melting, morphing, extra objects, duplicate product, "
               "people appearing, hands appearing, flicker, exposure change, camera shake")

app = FastAPI(title="greenlight wan-serve")
jobs: dict = {}
queue: asyncio.PriorityQueue = asyncio.PriorityQueue()  # (priority 0 high | 1 normal | 2 low, seq, id)
PRIO = {"high": 0, "normal": 1, "low": 2}
_seq = iter(range(1, 10**9))


def enqueue(j):
    queue.put_nowait((PRIO.get(j["params"].get("priority", "normal"), 1), next(_seq), j["id"]))


def queued_ids():
    return [e[2] for e in sorted(queue._queue)]
history: list = []  # (quality, steps, gpu_seconds, frames)
state = {"current": None, "started": time.time(), "loaded": False}


MAX_SECONDS = 5.0
JOB_DEADLINE_S = float(os.environ.get("GL_JOB_DEADLINE", "2400"))   # full model at 720p is minutes, not seconds
DEFAULT_PAD_SCALE = float(os.environ.get("GL_PAD_SCALE", "0.72"))


def as_bool(v):
    if isinstance(v, str):
        return v.strip().lower() not in ("0", "false", "no", "off", "")
    return bool(v)


def auth(req: Request):
    h = req.headers.get("authorization", "")
    if h != f"Bearer {TOKEN}":
        raise HTTPException(401, "bad token")


def save_job(j):
    (JOBS_DIR / f"{j['id']}.json").write_text(json.dumps(j))


def lora_names():
    names = set()
    if LORA_DIR.exists():
        for f in LORA_DIR.glob("*.safetensors"):
            n = f.stem
            for suf in ("_high", "_low", "_high_noise", "_low_noise"):
                if n.endswith(suf):
                    n = n[: -len(suf)]
            names.add(n)
    return sorted(names)


def lora_files(name):
    """-> (high_file|None, low_file|None) as ComfyUI lora_name (relative to models/loras, via the gl symlink)."""
    def rel(p):
        return f"gl/{p.name}" if p and p.exists() else None
    for hs, ls in (("_high", "_low"), ("_high_noise", "_low_noise")):
        h, l = LORA_DIR / f"{name}{hs}.safetensors", LORA_DIR / f"{name}{ls}.safetensors"
        if h.exists() or l.exists():
            return rel(h), rel(l)
    one = LORA_DIR / f"{name}.safetensors"
    if one.exists():
        return rel(one), rel(one)
    raise HTTPException(400, f"unknown lora {name}; have {lora_names()}")


def feather_paste(canvas: Image.Image, fg: Image.Image, xy, r: int = 40):
    """paste fg through a mask that ramps from 0 to 255 over r px at its edges: no visible card edge on near-white fills"""
    import numpy as np
    r = max(1, min(r, fg.width // 4, fg.height // 4))
    ramp = lambda n: np.clip(np.minimum(np.arange(n), np.arange(n)[::-1]) / r, 0, 1)
    m = np.outer(ramp(fg.height), ramp(fg.width))
    canvas.paste(fg, xy, Image.fromarray((m * 255).astype("uint8"), "L"))


def prep_image(src: Path, dst: Path, w: int, h: int, fit: str, pad_scale: float = 0.72):
    im = ImageOps.exif_transpose(Image.open(src))
    if im.mode in ("RGBA", "LA", "PA") or (im.mode == "P" and "transparency" in im.info):
        # transparent packshot (PNG cut-out): flatten on white, not on black (convert("RGB") would make the backdrop black)
        im = im.convert("RGBA")
        flat = Image.new("RGB", im.size, (255, 255, 255))
        flat.paste(im, mask=im.split()[3])
        im = flat
    im = im.convert("RGB")
    if fit == "auto":
        # plain studio background (uniform border) -> pad with that colour;
        # smooth backdrop and a crop that would lose > 35% of the photo -> extend the edges; else crop to fill
        bw = max(2, min(im.size) // 40)
        strips = {"top": im.crop((0, 0, im.width, bw)), "bottom": im.crop((0, im.height - bw, im.width, im.height)),
                  "left": im.crop((0, 0, bw, im.height)), "right": im.crop((im.width - bw, 0, im.width, im.height))}
        sd = {k: max(ImageStat.Stat(s).stddev) for k, s in strips.items()}
        loss = 1 - min(w / im.width, h / im.height) / max(w / im.width, h / im.height)
        pad_axis = ("top", "bottom") if (im.width / im.height) > (w / h) else ("left", "right")
        if all(v < 10 for v in sd.values()):
            fit = "pad"
        elif loss > 0.35 and all(sd[k] < 12 for k in pad_axis):  # near-plain backdrop only: textured edges show a seam
            fit = "extend"
        else:
            fit = "cover"
    if fit == "pad":
        # trim a plain backdrop to the product first, so a small product in a big white margin fills the frame
        bw = max(2, min(im.size) // 40)
        bg = tuple(int(c) for c in ImageStat.Stat(im.crop((0, 0, im.width, bw))).median)
        diff = ImageChops.difference(im, Image.new("RGB", im.size, bg)).convert("L").point(lambda v: 255 if v > 24 else 0)
        box = diff.getbbox()
        if box:
            mx, my = int((box[2] - box[0]) * 0.12) + 4, int((box[3] - box[1]) * 0.12) + 4
            box = (max(0, box[0] - mx), max(0, box[1] - my), min(im.width, box[2] + mx), min(im.height, box[3] + my))
            if (box[2] - box[0]) * (box[3] - box[1]) < 0.8 * im.width * im.height:
                im = im.crop(box)
    if fit == "cover":
        out = ImageOps.fit(im, (w, h), Image.LANCZOS, centering=(0.5, 0.5))
    elif fit in ("extend", "pad"):
        # fit inside, then fill the rest by repeating the photo's own edge pixels (blurred): no seam on gradients
        import numpy as np
        scale = min(w / im.width, h / im.height) * (pad_scale if fit == "pad" else 1.0)
        fg = im.resize((max(1, round(im.width * scale)), max(1, round(im.height * scale))), Image.LANCZOS)
        a = np.asarray(fg)
        py, px = h - a.shape[0], w - a.shape[1]
        a = np.pad(a, ((py // 2, py - py // 2), (px // 2, px - px // 2), (0, 0)), mode="edge")
        out = Image.fromarray(a).filter(ImageFilter.GaussianBlur(30))
        if fit == "pad":
            # plain backdrop: fill with the backdrop's own median colour, then blend the photo in through a feathered edge
            bw = max(2, min(fg.size) // 40)
            edge = np.concatenate([a[py // 2: py // 2 + bw, px // 2: px // 2 + fg.width].reshape(-1, 3),
                                   a[py // 2 + fg.height - bw: py // 2 + fg.height, px // 2: px // 2 + fg.width].reshape(-1, 3)])
            out = Image.new("RGB", (w, h), tuple(int(c) for c in np.median(edge, axis=0)))
            feather_paste(out, fg, (px // 2, py // 2), r=max(8, min(fg.size) // 12))
        else:
            feather_paste(out, fg, (px // 2, py // 2), r=24)
    else:  # contain: blurred cover behind
        scale = min(w / im.width, h / im.height)
        fg = im.resize((max(1, round(im.width * scale)), max(1, round(im.height * scale))), Image.LANCZOS)
        out = ImageOps.fit(im, (w, h), Image.LANCZOS).filter(ImageFilter.GaussianBlur(40))
        out.paste(fg, ((w - fg.width) // 2, (h - fg.height) // 2))
    out.save(dst, quality=95)
    return fit


def boundary_split(steps, shift, boundary=BOUNDARY):
    """number of steps on the high-noise expert: Wan switches experts when the shifted sigma drops under the boundary"""
    n = 0
    for i in range(steps):
        s = 1 - i / steps
        if shift * s / (1 + (shift - 1) * s) >= boundary:
            n += 1
    return max(1, min(steps - 1, n))


def build_graph(p, img_name, w, h, length, out_path):
    steps = p["steps"]
    turbo = p["fast"]
    g = {}
    n = iter(range(1, 1000))
    def add(cls, **inputs):
        k = str(next(n)); g[k] = {"class_type": cls, "inputs": inputs}; return k
    clip = add("CLIPLoader", clip_name="umt5_xxl_fp16.safetensors", type="wan")
    vae = add("VAELoader", vae_name="wan_2.1_vae.safetensors")
    pos = add("CLIPTextEncode", text=p["prompt"], clip=[clip, 0])
    neg = add("CLIPTextEncode", text=p["negative"], clip=[clip, 0])
    img = add("LoadImage", image=img_name)
    i2v = add("WanImageToVideo", positive=[pos, 0], negative=[neg, 0], vae=[vae, 0], width=w, height=h,
              length=length, batch_size=1, start_image=[img, 0])
    models = {}
    user = lora_files(p["lora"]) if p["lora"] not in ("none", "", None) else (None, None)
    for which, idx in (("high", 0), ("low", 1)):
        m = add("UNETLoader", unet_name=f"wan2.2_i2v_{which}_noise_14B_fp16.safetensors", weight_dtype=p["dtype"])
        if turbo:
            m = add("LoraLoaderModelOnly", model=[m, 0], lora_name=f"lightx2v_i2v_4step_{which}.safetensors", strength_model=1.0)
        if user[idx]:
            m = add("LoraLoaderModelOnly", model=[m, 0], lora_name=user[idx], strength_model=float(p["lora_strength"]))
        m = add("ModelSamplingSD3", model=[m, 0], shift=float(p["shift"]))
        models[which] = m
    split = int(p["split"])
    cfg = 1.0 if turbo else float(p["cfg"])
    cfg_high = float(p["cfg_high"]) if turbo else cfg
    s1 = add("KSamplerAdvanced", model=[models["high"], 0], add_noise="enable", noise_seed=p["seed"], steps=steps, cfg=cfg_high,
             sampler_name=p["sampler"], scheduler="simple", positive=[i2v, 0], negative=[i2v, 1], latent_image=[i2v, 2],
             start_at_step=0, end_at_step=split, return_with_leftover_noise="enable")
    s2 = add("KSamplerAdvanced", model=[models["low"], 0], add_noise="disable", noise_seed=p["seed"], steps=steps, cfg=cfg,
             sampler_name=p["sampler"], scheduler="simple", positive=[i2v, 0], negative=[i2v, 1], latent_image=[s1, 0],
             start_at_step=split, end_at_step=10000, return_with_leftover_noise="disable")
    dec = add("VAEDecode", samples=[s2, 0], vae=[vae, 0])
    frames = [dec, 0]
    fps = 16.0
    if p["interpolate"]:
        frames = [add("RIFE VFI", ckpt_name="rife49.pth", frames=frames, clear_cache_after_n_frames=50, multiplier=2,
                      fast_mode=True, ensemble=True, scale_factor=1.0, dtype="float16",
                      torch_compile=False, batch_size=4), 0]
        fps = 30.0
    add("GLSaveMP4", images=frames, path=str(out_path), fps=fps, crf=16)
    return g


def norm_params(raw: dict):
    p = dict(raw)
    p.setdefault("mode", "i2v")
    if p["mode"] != "i2v":
        raise HTTPException(400, "wan-serve supports mode i2v only")
    if not p.get("prompt"):
        raise HTTPException(400, "prompt required")
    # Wan 2.2 is trained on 81 frames at 16 fps (5 s); longer clips invent hands and new objects (review job 112655-b2a8fe)
    p["seconds"] = max(1.0, min(MAX_SECONDS, float(p.get("seconds") or 4)))
    p["aspect"] = p.get("aspect") or "9:16"
    # 720p for every shot (priority only orders the queue; it never lowers quality)
    p["quality"] = p.get("quality") or DEFAULT_QUALITY
    if p["quality"] not in SIZES or p["aspect"] not in SIZES[p["quality"]]:
        raise HTTPException(400, f"quality/aspect must be in {list(SIZES)} / {list(SIZES['480p'])}")
    lora = p.get("lora") or "none"
    if isinstance(lora, str) and ":" in lora:
        lora, st = lora.split(":", 1); p["lora_strength"] = float(st)
    p["lora"] = lora
    p["lora_strength"] = float(p.get("lora_strength", 1.0))
    if p["lora"] != "none":
        lora_files(p["lora"])  # validate now
    # the 4-step lightx2v distillation only when asked for by name; "turbo" is no longer read (it was the old default)
    if "turbo" in p:
        p["ignored"] = (p.get("ignored") or []) + [f"turbo={p.pop('turbo')} (use fast)"]
    p["fast"] = as_bool(p.get("fast", False))
    p["steps"] = int(p.get("steps") or (4 if p["fast"] else FULL_STEPS))
    p["cfg"] = float(p.get("cfg") or FULL_CFG)
    p["shift"] = float(p.get("shift") or (5.0 if p["fast"] else FULL_SHIFT))
    p["sampler"] = p.get("sampler") or ("euler" if p["fast"] else FULL_SAMPLER)
    if p["sampler"] not in ("euler", "uni_pc", "uni_pc_bh2", "dpmpp_2m", "res_multistep"):
        raise HTTPException(400, "sampler must be euler|uni_pc|uni_pc_bh2|dpmpp_2m|res_multistep")
    p["split"] = int(p.get("split") or (p["steps"] // 2 if p["fast"] else boundary_split(p["steps"], p["shift"])))
    # with the 4-step LoRA cfg is 1 and the negative prompt is ignored; cfg_high > 1 turns on real guidance for the
    # high-noise steps only (where layout and motion are decided), at about +40% time
    p["cfg_high"] = float(p.get("cfg_high") or 1.0)
    p["seed"] = int(p["seed"]) if p.get("seed") not in (None, "") else random.randint(0, 2**31 - 1)
    p["negative"] = p.get("negative") or DEFAULT_NEG
    p["interpolate"] = as_bool(p.get("interpolate", True))
    p["fit"] = p.get("fit") or "auto"
    if p["fit"] not in ("auto", "cover", "contain", "pad", "extend"):
        raise HTTPException(400, "fit must be auto|cover|contain|pad|extend")
    # product size on a plain backdrop (pad): fraction of the frame the trimmed product fills; a product that fills
    # the frame makes Wan truck or turn to "reveal" more of it (review job 112703-92fa12), so leave air around it
    p["scale"] = max(0.4, min(1.0, float(p.get("scale") or DEFAULT_PAD_SCALE)))
    p["dtype"] = p.get("dtype") or "default"
    # live (fast-mode) shots jump the queue; review and benchmark batches go last
    p["priority"] = str(p.get("priority") or "normal").lower()
    if p["priority"] not in PRIO:
        raise HTTPException(400, "priority must be high|normal|low")
    return p


@app.post("/v1/shots")
async def create_shot(request: Request, image: UploadFile = File(...), params: str = Form(None), json_: str = Form(None, alias="json")):
    auth(request)
    form = await request.form()
    raw = {}
    for blob in (params, json_):
        if blob:
            try:
                v = json.loads(blob)
            except ValueError as e:
                raise HTTPException(400, f"params is not valid JSON: {e}")
            if not isinstance(v, dict):
                raise HTTPException(400, "params must be a JSON object")
            raw.update(v)
    for k, v in form.items():
        if k not in ("image", "params", "json") and isinstance(v, str):
            raw.setdefault(k, v)
    p = norm_params(raw)
    jid = time.strftime("%H%M%S") + "-" + uuid.uuid4().hex[:6]
    d = OUT / jid
    d.mkdir(parents=True, exist_ok=True)
    src = d / ("src" + (Path(image.filename or "x.jpg").suffix or ".jpg"))
    with src.open("wb") as f:
        shutil.copyfileobj(image.file, f)
    j = {"id": jid, "status": "queued", "params": p, "created_at": time.time(), "name": NAME, "engine": "wan", "mode": "i2v"}
    jobs[jid] = j
    save_job(j)
    enqueue(j)
    return {"id": jid, "status": "queued", "queue": queue.qsize(), "priority": p["priority"]}


@app.get("/v1/shots/{jid}.mp4")
async def shot_mp4(jid: str, request: Request):
    auth(request)
    j = jobs.get(jid)
    if not j or j["status"] != "done":
        raise HTTPException(404, "not ready")
    return FileResponse(j["path"], media_type="video/mp4", filename=f"{jid}.mp4")


@app.get("/v1/shots/{jid}/input.jpg")
async def shot_jpg(jid: str, request: Request):
    auth(request)
    j = jobs.get(jid)
    if not j or not j.get("input_path"):
        raise HTTPException(404, "no input")
    return FileResponse(j["input_path"], media_type="image/jpeg")


@app.get("/v1/shots/{jid}/sheet.jpg")
async def shot_sheet(jid: str, request: Request):
    """contact sheet: prepared input | first | middle | last frame"""
    auth(request)
    f = OUT / jid / "sheet.jpg"
    if not f.exists():
        raise HTTPException(404, "no sheet")
    return FileResponse(f, media_type="image/jpeg")


@app.get("/v1/shots/{jid}")
async def shot(jid: str, request: Request):
    auth(request)
    j = jobs.get(jid)
    if not j:
        raise HTTPException(404, "no such shot")
    out = {k: v for k, v in j.items() if k not in ("path",)}
    if j["status"] == "queued":
        q = queued_ids()
        out["position"] = out["queue_position"] = q.index(jid) + 1 if jid in q else 0
    if j["status"] == "done":
        out["file"] = f"/v1/shots/{jid}.mp4"
    return out


def gpu_info():
    try:
        r = subprocess.run(["nvidia-smi", "--query-gpu=name,memory.used,memory.total,utilization.gpu", "--format=csv,noheader,nounits"],
                           capture_output=True, text=True, timeout=5).stdout.strip().split(", ")
        return {"name": r[0], "mem_used_mb": int(r[1]), "mem_total_mb": int(r[2]), "util": int(r[3])}
    except Exception as e:
        return {"error": str(e)}


@app.get("/v1/health")
async def health():
    per = {}
    for q, steps, s, fr in history[-50:]:
        per.setdefault(f"{q}/{steps}step", []).append(s)
    comfy_ok = False
    try:
        async with httpx.AsyncClient(timeout=3) as c:
            comfy_ok = (await c.get(f"{COMFY}/system_stats")).status_code == 200
    except Exception:
        pass
    cur = jobs.get(state["current"]) if state["current"] else None
    stuck = bool(cur and time.time() - cur.get("started_at", time.time()) > JOB_DEADLINE_S + 30)
    qn = queue.qsize() + (1 if state["current"] else 0)
    return {"ok": comfy_ok and not stuck, "name": NAME, "engine": "wan", "modes": ["i2v"], "model": MODEL, "gpu": gpu_info(),
            "queue": round(qn * SPEED + (SPEED - 1), 1) if SPEED != 1 else qn, "queue_raw": qn, "speed_factor": SPEED,
            "running": state["current"],
            "loras": ["none"] + lora_names(), "default_quality": DEFAULT_QUALITY, "default_mode": "full", "sizes": SIZES,
            "full": {"steps": FULL_STEPS, "cfg": FULL_CFG, "shift": FULL_SHIFT, "sampler": FULL_SAMPLER, "boundary": BOUNDARY},
            "seconds_per_shot": {k: round(statistics.median(v), 1) for k, v in per.items()},
            "shots_done": len(history), "warm": state["loaded"], "max_seconds": MAX_SECONDS,
            "timeouts": state.get("stuck", 0), "uptime_s": round(time.time() - state["started"])}


@app.get("/v1/loras")
async def loras(request: Request):
    auth(request)
    return {"loras": ["none"] + lora_names()}


async def run_job(jid):
    j = jobs[jid]
    p = j["params"]
    d = OUT / jid
    w, h = SIZES[p["quality"]][p["aspect"]]
    frames16 = 4 * round(p["seconds"] * 15 / 4) + 1
    src = next(d.glob("src*"))
    inp = d / "input.jpg"
    j["fit_used"] = prep_image(src, inp, w, h, p["fit"], p.get("scale", DEFAULT_PAD_SCALE))
    j["input_path"] = str(inp)
    name = f"gl/{jid}.jpg"
    shutil.copy(inp, COMFY_DIR / "input" / name)
    out_path = d / "shot.mp4"
    graph = build_graph(p, name, w, h, frames16, out_path)
    (d / "graph.json").write_text(json.dumps(graph))
    t0 = time.time()
    async with httpx.AsyncClient(timeout=30) as c:
        r = await c.post(f"{COMFY}/prompt", json={"prompt": graph, "client_id": "gl-wan"})
        if r.status_code != 200:
            raise RuntimeError(f"comfy rejected graph: {r.text[:800]}")
        pid = r.json()["prompt_id"]
        while True:
            await asyncio.sleep(0.5)
            if time.time() - t0 > JOB_DEADLINE_S:
                # a hung ComfyUI must not block the queue: interrupt, drop the prompt, fail the job
                try:
                    await c.post(f"{COMFY}/interrupt")
                    await c.post(f"{COMFY}/queue", json={"delete": [pid]})
                except Exception:
                    pass
                state["stuck"] = state.get("stuck", 0) + 1
                raise RuntimeError(f"timed out after {JOB_DEADLINE_S:.0f} s; ComfyUI interrupted")
            hr = (await c.get(f"{COMFY}/history/{pid}")).json()
            if pid in hr:
                st = hr[pid].get("status", {})
                if st.get("status_str") == "error" or not out_path.exists():
                    msgs = [m for m in st.get("messages", []) if m[0] == "execution_error"]
                    raise RuntimeError(json.dumps(msgs)[:1500] if msgs else "no output")
                break
    secs = time.time() - t0
    probe = subprocess.run(["ffprobe", "-v", "error", "-select_streams", "v:0", "-count_packets", "-show_entries",
                            "stream=width,height,nb_read_packets,r_frame_rate:format=duration", "-of", "json", str(out_path)],
                           capture_output=True, text=True).stdout
    pr = json.loads(probe or "{}")
    stream = (pr.get("streams") or [{}])[0]
    j.update(status="done", path=str(out_path), seconds=round(secs, 1), gpu_seconds=round(secs, 1), gpu=gpu_info().get("name"),
             duration_s=float(pr.get("format", {}).get("duration", 0)), width=stream.get("width"), height=stream.get("height"),
             frames=int(stream.get("nb_read_packets", 0)), finished_at=time.time())
    history.append((p["quality"] + ("/fast" if p["fast"] else "/full"), p["steps"], secs, frames16))
    subprocess.run(["bash", str(Path(__file__).parent / "contact.sh"), str(out_path), str(d / "sheet.jpg"), str(inp)], timeout=60)
    state["loaded"] = True


async def worker():
    while True:
        _, _, jid = await queue.get()
        j = jobs[jid]
        j["status"] = "running"; j["started_at"] = time.time(); state["current"] = jid
        save_job(j)
        try:
            try:
                await run_job(jid)
            except Exception as e:
                # switching between the full model and the fast (LoRA-patched) graph can OOM once on a 96 GB card;
                # ComfyUI unloads every model after an OOM, so the same graph runs on the second try (seen 13:17 UTC)
                if "out of memory" not in str(e).lower():
                    raise
                j["oom_retry"] = True
                await run_job(jid)
        except Exception as e:
            j["status"] = "failed"; j["error"] = str(e)[:2000]
        finally:
            state["current"] = None
            save_job(j)
            queue.task_done()


@app.on_event("startup")
async def startup():
    requeue = []
    for f in sorted(JOBS_DIR.glob("*.json")):
        try:
            j = json.loads(f.read_text())
        except Exception:
            continue
        jobs[j["id"]] = j
        if j.get("status") in ("queued", "running") and time.time() - j.get("created_at", 0) < 3600:
            j["status"] = "queued"; requeue.append(j)  # restart-safe: unfinished shots run again
        elif j.get("status") in ("queued", "running"):
            j["status"] = "failed"; j["error"] = "server restarted"
    for j in sorted(requeue, key=lambda j: j.get("created_at", 0)):
        enqueue(j)
    asyncio.create_task(worker())
