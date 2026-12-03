"""Greenlight LTX shot service. One persistent process per GPU; models stay loaded.

POST /v1/shots       multipart: params (json string), image?, control_video?, depth_video?  -> {id}
GET  /v1/shots/{id}  -> {status, seconds, file, ...}
GET  /v1/shots/{id}.mp4
GET  /v1/health

Modes: control (blockout/depth video drives layout and camera through an IC-LoRA), i2v, t2v.
Code: github.com/Lightricks/LTX-2 (Apache-2.0). Weights: LTX-2.x community licences. See README.md.
"""
from __future__ import annotations

import itertools
import json
import logging
import os
import queue
import shutil
import subprocess
import threading
import time
import traceback
import uuid
from pathlib import Path

import torch
from fastapi import Depends, FastAPI, File, Form, Header, HTTPException, UploadFile
from fastapi.responses import FileResponse

from ltx_core.allocator_trim_strategy import AllocatorTrimStrategy
from ltx_core.loader import LTXV_LORA_COMFY_RENAMING_MAP, LoraPathStrengthAndSDOps
from ltx_core.loader.placement import Placement, RetentionPolicy
from ltx_core.loader.registry import ModelRegistry
from ltx_pipelines.distilled import DistilledPipeline
from ltx_pipelines.ic_lora import DEFAULT_IC_LORA_STAGES, ICLoraPipeline, ICLoraStageConfig
from ltx_pipelines.utils.constants import DISTILLED_SIGMA_VALUES
from ltx_pipelines.utils.media_io import encode_video
from ltx_pipelines.utils.model_paths import ModelPaths
from ltx_pipelines.utils.types import ImageConditioningInput
from dataclasses import replace as dc_replace

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s")
log = logging.getLogger("gl-ltx")

NAME = os.environ.get("GL_NAME", os.uname().nodename)
MODELS = Path(os.environ.get("GL_MODELS", "/workspace/models"))
VERSION = os.environ.get("LTX_VERSION", "2.3")
# a LoRA only loads on the model family it was trained on: 2.3 LoRAs in /workspace/loras, 2.5 LoRAs in /workspace/loras-2.5
LORAS = Path(os.environ.get("GL_LORAS", "/workspace/loras" if VERSION == "2.3" else f"/workspace/loras-{VERSION}"))
JOBS = Path(os.environ.get("GL_JOBS", "/workspace/jobs"))
TOKEN = Path(os.environ.get("GL_TOKEN_FILE", "/root/.gpu_token")).read_text().strip()
RETAIN = os.environ.get("LTX_RETAIN", "1") == "1"
JOBS.mkdir(parents=True, exist_ok=True)
LORAS.mkdir(parents=True, exist_ok=True)

if VERSION == "2.5":
    M = MODELS / "ltx-2.5"
    MODEL_PATHS = ModelPaths.from_split(
        transformer_path=str(M / "diffusion_models/ltx-2.5-22b-distilled-transformer-bf16.safetensors"),
        text_encoder_path=str(M / "text_encoders/gemma4-12b-with-proj-ltx-2.5-bf16.safetensors"),
        video_vae_path=str(M / os.environ.get("LTX_VAE", "vae/ltx-2.5-video-vae-bf16.safetensors")),
        audio_vae_path=str(M / "vae/ltx-2.5-audio-vae-bf16.safetensors"),
    )
    UPSAMPLER = str(M / "latent_upscale_models/ltx-2.5-latent-spatial-upscaler-x2-bf16-1.0.safetensors")
    CONTROL_LORAS = {
        "layout": str(MODELS / "ic-layout/ltx-2.5-22b-ic-lora-layout-to-render-1.0.safetensors"),
        "ingredients": str(MODELS / "ic-ingredients-2.5/ltx-2.5-22b-ic-lora-ingredients-0.9.safetensors"),
    }
    MODEL_ID = "Lightricks/LTX-2.5 (22B distilled)"
else:
    M = MODELS / "ltx-2.3"
    MODEL_PATHS = ModelPaths.from_monolith(str(M / "ltx-2.3-22b-distilled-1.1.safetensors"), str(MODELS / "gemma3"))
    UPSAMPLER = str(M / "ltx-2.3-spatial-upscaler-x2-1.1.safetensors")
    CONTROL_LORAS = {
        "union": str(MODELS / "ic-union/ltx-2.3-22b-ic-lora-union-control-ref0.5.safetensors"),
        # product reference sheet IC-LoRA (gated repo); also found when it was only copied into LORAS
        "ingredients": next((str(c) for c in (MODELS / "ic-ingredients-2.3/ltx-2.3-22b-ic-lora-ingredients-0.9.safetensors",
                                              LORAS / "ltx-2.3-22b-ic-lora-ingredients-0.9.safetensors") if c.is_file()), "missing"),
    }
    MODEL_ID = "Lightricks/LTX-2.3 (22B distilled 1.1)"
# a control LoRA that is not on disk (the 2.5 Layout-To-Render repo is gated separately) switches control mode off
CONTROL_LORAS = {k: v for k, v in CONTROL_LORAS.items() if Path(v).is_file()}
# 'ingredients' is its own mode (a reference sheet of the real product instead of a layout video), never the default control
MODES = (["control"] if any(k != "ingredients" for k in CONTROL_LORAS) else []) + ["i2v", "t2v"] + (["ingredients"] if "ingredients" in CONTROL_LORAS else [])
if os.environ.get("GL_MODES"):   # two services share one GPU: each takes only its modes, so only those weights are loaded
    MODES = [m for m in MODES if m in os.environ["GL_MODES"].split(",")]
elif VERSION != "2.5":   # on 2.3 the product-sheet mode is opt-in (GL_MODES=control,i2v,t2v,ingredients): measured worse than control + image
    MODES = [m for m in MODES if m != "ingredients"]
DEFAULT_CONTROL = os.environ.get("LTX_CONTROL_LORA", next((k for k in CONTROL_LORAS if k != "ingredients"), ""))
ENGINE = os.environ.get("GL_ENGINE", "ltx25" if VERSION == "2.5" else "ltx")   # the name factory/shots.ts routes by (--engine)
JOB_TTL_H = float(os.environ.get("GL_JOB_TTL_H", "6"))

# gen size (multiples of 64) -> delivery size
SIZES = {
    ("720p", "16:9"): ((1280, 704), (1280, 720)),
    ("720p", "9:16"): ((704, 1280), (720, 1280)),
    ("720p", "1:1"): ((960, 960), (960, 960)),
    ("540p", "16:9"): ((960, 512), (960, 540)),
    ("540p", "9:16"): ((512, 960), (540, 960)),
    ("1080p", "16:9"): ((1920, 1088), (1920, 1080)),
    ("1080p", "9:16"): ((1088, 1920), (1080, 1920)),
}

# control mode: the IC-LoRA reference runs at half of stage 1 (ref0.5), so the final size must be a multiple of 128.
# The control video is stretched to this size and the result stretched back, so pixels stay aligned with the blockout.
SIZES_IC = {
    ("720p", "16:9"): ((1280, 768), (1280, 720)),
    ("720p", "9:16"): ((768, 1280), (720, 1280)),
    ("720p", "1:1"): ((1024, 1024), (1024, 1024)),
    ("540p", "16:9"): ((1024, 512), (960, 540)),
    ("540p", "9:16"): ((512, 1024), (540, 960)),
    ("1080p", "16:9"): ((1920, 1152), (1920, 1080)),
    ("1080p", "9:16"): ((1152, 1920), (1080, 1920)),
}

device = torch.device("cuda")
if RETAIN:
    gpu = Placement(device)
    REGISTRY = ModelRegistry(placement_policy=RetentionPolicy(clean=gpu, lora=gpu))
    TRIM = AllocatorTrimStrategy.DEFER
else:
    REGISTRY = ModelRegistry()
    TRIM = AllocatorTrimStrategy.TRIM

_pipes: dict[tuple, object] = {}


def lora_spec(spec: str) -> LoraPathStrengthAndSDOps:
    """'name' or 'name:0.8' -> file in LORAS (hot: looked up at request time)."""
    name, _, s = spec.partition(":")
    strength = float(s) if s else 1.0
    for cand in (LORAS / f"{name}.safetensors", LORAS / name / f"{name}.safetensors", LORAS / name):
        if cand.is_file():
            return LoraPathStrengthAndSDOps(str(cand), strength, LTXV_LORA_COMFY_RENAMING_MAP)
    raise ValueError(f"lora '{name}' not found in {LORAS}")


def list_loras() -> list[str]:
    return sorted(p.stem for p in LORAS.rglob("*.safetensors"))


def get_pipe(kind: str, control: str | None, control_strength: float, user_lora: str | None, stage2_ic: bool, single: bool = False):
    key = (kind, control, round(control_strength, 3), user_lora, stage2_ic, single)
    if key in _pipes:
        return _pipes[key]
    loras = []
    if kind == "ic":
        loras.append(LoraPathStrengthAndSDOps(CONTROL_LORAS[control], control_strength, LTXV_LORA_COMFY_RENAMING_MAP))
    if user_lora and user_lora != "none":
        loras.append(lora_spec(user_lora))
    common = dict(
        model_paths=MODEL_PATHS, spatial_upsampler_path=UPSAMPLER, loras=tuple(loras), device=device,
        registry=REGISTRY, alloc_trim_strategy=TRIM,
    )
    if kind == "ic":
        stages = DEFAULT_IC_LORA_STAGES
        if single:   # one stage at the requested size (the Ingredients recipe: reference at the output resolution)
            stages = (ICLoraStageConfig(resolution_divisor=1, apply_ic_lora=True, sigmas=tuple(DISTILLED_SIGMA_VALUES)),)
        elif stage2_ic:
            stages = (DEFAULT_IC_LORA_STAGES[0], dc_replace(DEFAULT_IC_LORA_STAGES[1], apply_ic_lora=True))
        pipe = ICLoraPipeline(stages=stages, **common)
    else:
        pipe = DistilledPipeline(**common)
    if len(_pipes) > 24:
        _pipes.pop(next(iter(_pipes)))
    _pipes[key] = pipe
    return pipe


def sh(cmd: list[str]) -> None:
    r = subprocess.run(cmd, capture_output=True, text=True)
    if r.returncode != 0:
        raise RuntimeError(f"{cmd[0]} failed: {r.stderr[-800:]}")


def snap_frames(seconds: float, fps: float) -> int:
    n = int(round(seconds * fps))
    return max(9, ((n - 1) // 8) * 8 + 1 + (8 if (n - 1) % 8 >= 4 else 0))


def prep_video(src: Path, dst: Path, w: int, h: int, fps: float, n: int, extra_vf: str = "") -> None:
    """Stretch to the generation size (the result is stretched back, so pixels stay aligned), fix fps and length."""
    vf = f"fps={fps},scale={w}:{h}:flags=lanczos,tpad=stop_mode=clone:stop_duration=3{extra_vf}"
    sh(["ffmpeg", "-y", "-loglevel", "error", "-i", str(src), "-vf", vf, "-frames:v", str(n), "-an",
        "-c:v", "libx264", "-crf", "12", "-pix_fmt", "yuv420p", str(dst)])


def prep_image(src: Path, dst: Path, w: int, h: int, fit: str) -> None:
    """cover: crop to fill. contain: whole photo, padded with its own border colour (packshots). stretch."""
    from PIL import Image
    im = Image.open(src).convert("RGB")
    if fit == "stretch":
        out = im.resize((w, h), Image.LANCZOS)
    elif fit == "contain":
        k = min(w / im.width, h / im.height)
        small = im.resize((max(2, round(im.width * k)), max(2, round(im.height * k))), Image.LANCZOS)
        edge = list(small.crop((0, 0, small.width, 4)).getdata()) + list(small.crop((0, small.height - 4, small.width, small.height)).getdata())
        edge.sort(key=sum)
        out = Image.new("RGB", (w, h), edge[len(edge) // 2])
        out.paste(small, ((w - small.width) // 2, (h - small.height) // 2))
    else:
        k = max(w / im.width, h / im.height)
        big = im.resize((max(w, round(im.width * k)), max(h, round(im.height * k))), Image.LANCZOS)
        x, y = (big.width - w) // 2, (big.height - h) // 2
        out = big.crop((x, y, x + w, y + h))
    out.save(dst)


_rembg = None
_cuts: dict[str, object] = {}
_cut_touch: dict[str, float] = {}


def cutout(path: Path):
    """Real product photo -> RGBA cut-out trimmed to the product (rembg, runs on CPU in about a second)."""
    global _rembg
    from PIL import Image
    from rembg import new_session, remove
    key = str(path)
    if key in _cuts:
        return _cuts[key].copy()
    if _rembg is None:
        _rembg = new_session(os.environ.get("GL_REMBG", "isnet-general-use"))
    im = Image.open(path).convert("RGB")
    im.thumbnail((1600, 1600))
    rgba = remove(im, session=_rembg)
    a8 = rgba.getchannel("A").point(lambda a: 255 if a > 128 else 0)
    border = list(a8.crop((0, 0, a8.width, 1)).getdata()) + list(a8.crop((0, a8.height - 1, a8.width, a8.height)).getdata()) \
        + list(a8.crop((0, 0, 1, a8.height)).getdata()) + list(a8.crop((a8.width - 1, 0, a8.width, a8.height)).getdata())
    _cut_touch[key] = sum(1 for v in border if v) / max(1, len(border))
    bbox = rgba.getchannel("A").point(lambda a: 255 if a > 24 else 0).getbbox()
    if len(_cuts) > 8:
        _cuts.pop(next(iter(_cuts)))
    _cuts[key] = rgba.crop(bbox) if bbox else rgba
    return _cuts[key].copy()


def cut_edge_touch(path: Path) -> float:
    """Share of the photo's border the cut-out touches. A clean packshot touches none of it; a hand holding the product,
    or a product cropped by the frame, runs off an edge."""
    return float(_cut_touch.get(str(path), 0.0)) if (cutout(path) is not None) else 0.0


def product_place(cut_w: int, cut_h: int, box, gw: int, gh: int, dw: int, dh: int, fit: float, scale: str):
    """Where the cut-out goes for a product box (x0,y0,x1,y1 in 0..1, y from the top): bottom-centred in the box,
    pre-stretched for the anamorphic generation size. -> (px, py, w, h, cut-out aspect / box aspect)."""
    x0, y0, x1, y1 = [float(v) for v in box]
    bx0, by0, bx1, by1 = x0 * gw, y0 * gh, x1 * gw, y1 * gh
    cw, ch = cut_w * gw / dw, cut_h * gh / dh
    kc = min((bx1 - bx0) / cw, (by1 - by0) / ch)
    # cover: the cut-out hides the generated stand-in even when its shape differs from the block (capped at +35 %)
    k = kc * fit if scale == "contain" else min(max((bx1 - bx0) / cw, (by1 - by0) / ch) * 1.02, kc * 1.35)
    w, h = max(2, round(cw * k)), max(2, round(ch * k))
    px = round((bx0 + bx1) / 2 - w / 2)
    py = round(by1 - h - ((by1 - by0) * (1 - fit) / 2 if scale == "contain" else -0.01 * (by1 - by0)))
    return px, py, w, h, round((cw / ch) / max(1e-6, (bx1 - bx0) / (by1 - by0)), 2)


def product_first_frame(base, image: Path, box, gw: int, gh: int, dw: int, dh: int, fit: float, dst: Path,
                        scale: str = "cover") -> float:
    """Paste the real product cut-out into a generated frame, inside the blockout's product box."""
    from PIL import Image
    cut = cutout(image)
    px, py, w, h, ar = product_place(cut.width, cut.height, box, gw, gh, dw, dh, fit, scale)
    cut = cut.resize((w, h), Image.LANCZOS)
    base = base.convert("RGB")
    base.paste(cut, (px, py), cut)
    base.save(dst)
    return ar


def product_shape_depth(src: Path, dst: Path, image: Path, boxes: list, gw: int, gh: int, dw: int, dh: int,
                        fps: float, fit: float, scale: str) -> None:
    """Give the depth pass the REAL product's outline. On every frame the blockout's product block (its screen box from
    the camera track) is filled with the depth of what is beside it, and the packshot's silhouette is drawn in its place
    at the block's own depth. Depth and photo then agree, so the model has no reason to draw its own product of the
    block's shape (the urn-on-a-cylinder failure), and no stand-in peeks out from behind the pasted product."""
    import numpy as np
    from PIL import Image
    alpha = cutout(image).getchannel("A")
    dec = subprocess.Popen(["ffmpeg", "-loglevel", "error", "-i", str(src), "-f", "rawvideo", "-pix_fmt", "gray", "-"], stdout=subprocess.PIPE)
    enc = subprocess.Popen(["ffmpeg", "-y", "-loglevel", "error", "-f", "rawvideo", "-pix_fmt", "gray", "-s", f"{gw}x{gh}", "-r", str(fps),
                            "-i", "-", "-an", "-c:v", "libx264", "-crf", "12", "-pix_fmt", "yuv420p", str(dst)], stdin=subprocess.PIPE)
    size, i, masks = gw * gh, 0, {}
    while True:
        buf = dec.stdout.read(size)
        if len(buf) < size:
            break
        f = np.frombuffer(buf, np.uint8).reshape(gh, gw).astype(np.float32)
        box = boxes[min(i, len(boxes) - 1)]
        x0, y0, x1, y1 = [float(v) for v in box]
        mx, my = 0.03 * (x1 - x0) + 3 / gw, 0.03 * (y1 - y0) + 3 / gh
        bx0, bx1 = max(0, int((x0 - mx) * gw)), min(gw, int((x1 + mx) * gw) + 1)
        by0, by1 = max(0, int((y0 - my) * gh)), min(gh, int((y1 + my) * gh) + 1)
        if bx1 - bx0 > 4 and by1 - by0 > 4:
            cx0, cx1 = int((x0 * 0.7 + x1 * 0.3) * gw), int((x0 * 0.3 + x1 * 0.7) * gw)
            cy0, cy1 = int((y0 * 0.7 + y1 * 0.3) * gh), int((y0 * 0.3 + y1 * 0.7) * gh)
            v = float(np.median(f[max(0, cy0):max(1, cy1), max(0, cx0):max(1, cx1)]))   # the block's own depth
            # fill the block with what is beside it: each row runs from the pixels left of the box to those right of it
            left = f[by0:by1, max(0, bx0 - 6):max(1, bx0 - 1)].mean(axis=1) if bx0 > 6 else None
            right = f[by0:by1, min(gw - 1, bx1 + 1):min(gw, bx1 + 6)].mean(axis=1) if bx1 < gw - 6 else None
            left = right if left is None else left
            right = left if right is None else right
            if left is not None:
                t = np.linspace(0, 1, bx1 - bx0, dtype=np.float32)[None, :]
                f[by0:by1, bx0:bx1] = left[:, None] * (1 - t) + right[:, None] * t
            px, py, w, h, _ = product_place(alpha.width, alpha.height, box, gw, gh, dw, dh, fit, scale)
            if (w, h) not in masks:
                if len(masks) > 64:
                    masks.clear()
                masks[(w, h)] = np.asarray(alpha.resize((w, h), Image.LANCZOS), np.float32) / 255.0
            m = masks[(w, h)]
            sx0, sy0, sx1, sy1 = max(0, px), max(0, py), min(gw, px + w), min(gh, py + h)
            if sx1 > sx0 and sy1 > sy0:
                mm = m[sy0 - py:sy1 - py, sx0 - px:sx1 - px]
                f[sy0:sy1, sx0:sx1] = f[sy0:sy1, sx0:sx1] * (1 - mm) + v * mm
        enc.stdin.write(np.clip(f, 0, 255).astype(np.uint8).tobytes())
        i += 1
    enc.stdin.close()
    if enc.wait() != 0 or dec.wait() != 0 or i == 0:
        raise RuntimeError("product_shape_depth failed")


def _to_pil(f):
    from PIL import Image
    if f.dtype != torch.uint8:
        f = (f.float().clamp(0, 1) * 255).round().to(torch.uint8)
    return Image.fromarray(f.cpu().numpy())


def first_frame_of(out):
    chunks = [c for c in out.video]
    return _to_pil(chunks[0][0])


def ends_of(out):
    """First and last frame of a generated clip (consumes the chunk iterator)."""
    chunks = [c for c in out.video]
    return _to_pil(chunks[0][0]), _to_pil(chunks[-1][-1])


def video_frame(path: Path, which: str):
    """One frame of an mp4 as PIL: 'first' or 'last'."""
    from PIL import Image
    tmp = path.with_suffix(f".{which}.png")
    if which == "last":   # -update 1 keeps overwriting the png, so the file ends up holding the last frame
        sh(["ffmpeg", "-y", "-loglevel", "error", "-sseof", "-0.3", "-i", str(path), "-update", "1", str(tmp)])
    else:
        sh(["ffmpeg", "-y", "-loglevel", "error", "-i", str(path), "-frames:v", "1", "-update", "1", str(tmp)])
    return Image.open(tmp).convert("RGB")


_dino = None


def _embed(im):
    """DINOv2-small CLS + mean patch embedding of a PIL crop (22M params, a few ms on the GPU)."""
    global _dino
    from transformers import AutoImageProcessor, AutoModel
    if _dino is None:
        name = os.environ.get("GL_CHECK_MODEL", "facebook/dinov2-small")
        _dino = (AutoImageProcessor.from_pretrained(name), AutoModel.from_pretrained(name).to(device).eval())
    proc, model = _dino
    x = proc(images=im.convert("RGB"), return_tensors="pt").to(device)
    with torch.no_grad():
        h = model(**x).last_hidden_state[0]
    v = torch.cat([h[0], h[1:].mean(0)]).float()
    return v / v.norm()


def product_held_score(frame, image: Path, box, gw: int, gh: int, dw: int, dh: int, fit: float, scale: str, d: Path) -> float:
    """Is the product on this frame still the real one? Paste the real cut-out where the blockout says the product is and
    compare that crop with the untouched crop (DINOv2 cosine). A held product barely changes under the paste (about 0.9);
    a product the model swapped for its own changes a lot. frame is at the generation size (gw x gh)."""
    x0, y0, x1, y1 = [float(v) for v in box]
    m = 0.06
    crop = (max(0, round((x0 - m) * gw)), max(0, round((y0 - m) * gh)), min(gw, round((x1 + m) * gw)), min(gh, round((y1 + m) * gh)))
    pasted = d / "check_pasted.png"
    product_first_frame(frame.copy(), image, box, gw, gh, dw, dh, fit, pasted, scale)
    from PIL import Image
    a, b = frame.convert("RGB").crop(crop), Image.open(pasted).convert("RGB").crop(crop)
    a.save(d / "check_take.png"); b.save(d / "check_real.png")
    return round(float((_embed(a) * _embed(b)).sum()), 3)


def reference_sheet(image: Path, dst: Path, w: int, h: int, layout: str = "product+label") -> list[tuple[str, str]]:
    """Ingredients reference sheet from one packshot: the cut-out product on black, as large as it goes, and (default) a
    second panel with a close-up of its label (bigger panels carry over better, says the model card). -> panel captions."""
    from PIL import Image
    cut = cutout(image)
    sheet = Image.new("RGB", (w, h), (0, 0, 0))

    def put(im, box):
        x0, y0, x1, y1 = box
        k = min((x1 - x0) / im.width, (y1 - y0) / im.height) * 0.94
        r = im.resize((max(2, round(im.width * k)), max(2, round(im.height * k))), Image.LANCZOS)
        sheet.paste(r, (round((x0 + x1) / 2 - r.width / 2), round((y0 + y1) / 2 - r.height / 2)), r if r.mode == "RGBA" else None)

    if layout == "product":
        put(cut, (0, 0, w, h))
        panels = [("Centre", " shown from the front")]
    else:
        tall = h >= w
        a, b = ((0, 0, w, round(h * 0.58)), (0, round(h * 0.58), w, h)) if tall else ((0, 0, round(w * 0.5), h), (round(w * 0.5), 0, w, h))
        put(cut, a)
        cw, ch = cut.size   # the label: the middle of the product, shown larger
        put(cut.crop((round(cw * 0.12), round(ch * 0.22), round(cw * 0.88), round(ch * 0.82))), b)
        panels = [("Top" if tall else "Left", " shown from the front"), ("Bottom" if tall else "Right", ", a close-up of its front label")]
    sheet.save(dst)
    return panels


HELD_MIN = float(os.environ.get("GL_HELD_MIN", "0.8"))
JOBQ: "queue.PriorityQueue[tuple[int, int, str]]" = queue.PriorityQueue()   # (0 = priority high, else 1; arrival order; job id)
_SEQ = itertools.count()
JOBSTATE: dict[str, dict] = {}
STATS = {"done": 0, "failed": 0, "gpu_seconds": 0.0, "started": time.time()}


def run_job(jid: str) -> None:
    job = JOBSTATE[jid]
    p = job["params"]
    d = JOBS / jid
    t0 = time.time()
    mode = p.get("mode", "i2v")
    res = p.get("res", "720p")
    aspect = p.get("aspect", "9:16")
    up = p.get("upscale") or "none"
    upscaler = p.get("upscaler") or "ltx"
    # Fastest clean 1080p measured on the B200: let LTX make it (stage 1 at half size, its latent x2 upscaler, 3 refine
    # steps at full size) instead of upscaling 720p pixels afterwards. A named post upscaler keeps the 720p content.
    if up in ("1080p", "4k") and upscaler == "ltx" and (res.replace("720p", "1080p"), aspect) in SIZES:
        res = "1080p"
    (gw, gh), (dw, dh) = (SIZES_IC if mode == "control" else SIZES)[(res, aspect)]
    fps = float(p.get("fps", 24))
    n = snap_frames(float(p.get("seconds", 4)), fps)
    seed = int(p["seed"]) if p.get("seed") is not None else int.from_bytes(os.urandom(4), "big") % 2147483647   # no seed = a new take
    prompt = p["prompt"]
    user_lora = p.get("lora") or None
    timings: dict[str, float] = {}

    images = []
    # LTX-2.5 Layout-To-Render takes a LOOK: a finished still of the shot's first frame, or a finished take of the same
    # blockout (mp4: its first and last frame become the keyframes). A packshot is not pasted on this route.
    is_layout = mode == "control" and p.get("control_lora", DEFAULT_CONTROL) == "layout"
    look_video = bool(job.get("image")) and Path(job["image"]).suffix.lower() in (".mp4", ".mov", ".webm", ".mkv")
    imode = p.get("image_mode") or ("first" if is_layout else "product" if mode == "control" and p.get("product_box") else "first")
    if look_video and not is_layout:
        raise ValueError("a video as --image is only read by LTX-2.5 layout control (the look take)")
    if job.get("image") and imode != "product" and mode != "ingredients" and not look_video:
        img = d / "image_fit.png"
        prep_image(Path(job["image"]), img, gw, gh, p.get("image_fit", "cover"))
        istr = float(p.get("image_strength", 1.0))
        if imode == "first":
            images.append(ImageConditioningInput.replace(str(img), 0, istr))
        else:  # 'guide': soft keyframe at image_frame (may be negative = before the clip, a reference)
            images.append(ImageConditioningInput.guide(str(img), int(p.get("image_frame", 0)), istr))

    raw = d / "raw.mp4"
    with torch.inference_mode():
        if mode == "control":
            clora = p.get("control_lora", DEFAULT_CONTROL)
            if clora not in CONTROL_LORAS or clora == "ingredients":
                raise ValueError(f"control_lora must be one of {[k for k in CONTROL_LORAS if k != 'ingredients']}")
            layout = clora == "layout"
            # LTX-2.5 Layout-To-Render reads the grey viewport render itself (the blockout), not a depth pass; its look
            # still goes in as a guide just before the clip (frame -1) and the LoRA stays on for stage 2 (model card).
            source = p.get("control_source") or (("blockout" if job.get("control_video") else "depth") if layout
                                                 else ("depth" if job.get("depth_video") else "blockout"))
            first_idx = int(p.get("image_frame", -1 if layout else 0))
            if layout and images and imode == "first":
                images = [ImageConditioningInput.guide(str(d / "image_fit.png"), first_idx, float(p.get("image_strength", 1.0)))]
            if layout and look_video:
                lf = d / "look_first.png"
                video_frame(Path(job["image"]), "first").save(d / "look_first_src.png")
                prep_image(d / "look_first_src.png", lf, gw, gh, "stretch")
                images = [ImageConditioningInput.guide(str(lf), first_idx, float(p.get("image_strength", 1.0)))]
                if p.get("look_last", True):
                    ll = d / "look_last.png"
                    video_frame(Path(job["image"]), "last").save(d / "look_last_src.png")
                    prep_image(d / "look_last_src.png", ll, gw, gh, "stretch")
                    images.append(ImageConditioningInput.guide(str(ll), n - 1, float(p.get("last_strength", 1.0))))
            if layout and not images:
                job.setdefault("warnings", []).append(
                    "layout control without a look: LTX-2.5 Layout-To-Render returns the grey blockout itself unless --image gives "
                    "a finished first frame (a still) or a finished take of this blockout (mp4, e.g. the --engine ltx take)")
            if source == "depth":
                src, vf = Path(job["depth_video"]), ""
            elif source == "canny":
                src, vf = Path(job["control_video"]), f",edgedetect=low={p.get('canny_low', 0.08)}:high={p.get('canny_high', 0.2)}"
            else:
                src, vf = Path(job["control_video"]), ""
            ctrl = d / "control_in.mp4"
            prep_video(src, ctrl, gw, gh, fps, n, vf)
            timings["prep"] = round(time.time() - t0, 2)
            pipe = get_pipe("ic", clora, float(p.get("control_lora_strength", 1.0)),
                            user_lora, bool(p.get("stage2_ic", layout)))
            kw = dict(prompt=prompt, height=gh, width=gw, frame_rate=fps,
                      conditioning_attention_strength=float(p.get("control_attention", 1.0)))
            cstr = float(p.get("control_strength", 1.0))
            product = None
            if job.get("image") and imode == "product":
                # Real product in a blocked shot, two passes: (1) 9 frames of the same shot give a real-looking first frame,
                # (2) the real product cut-out is pasted into the blockout's product box of that frame, and the full shot
                # starts from it, so the product is the real one and the camera and layout still follow the blockout.
                # When the camera stays on one side of the product (push-in, dolly, crane: swing under 12 degrees) the product
                # is pinned on the LAST frame too, in the box the blockout's camera track gives for that frame; pass 1 is then
                # the whole shot, so both ends come from one world. That holds the real product even on a block of another shape.
                tp = time.time()
                pimg = Path(job["image"])
                box0 = p.get("product_box") or [0.25, 0.25, 0.75, 0.75]
                box1 = p.get("product_box_last")
                swing = float(p.get("product_swing_deg") or 0)
                kf = p.get("product_keyframes") or ("first+last" if box1 and swing <= float(p.get("product_max_swing", 30)) else "first")
                pfit, pscale = float(p.get("product_fit", 0.96)), str(p.get("product_scale", "cover"))
                # depth pass redrawn with the packshot's outline (not on wide orbits: a flat outline cannot turn with the block)
                track = p.get("product_track")
                shape = p.get("product_shape") or ("photo" if source == "depth" and track and swing <= float(p.get("product_shape_max_swing", 60)) else "block")
                if shape == "photo" and track and source == "depth":
                    try:
                        ctrl2 = d / "control_product.mp4"
                        product_shape_depth(ctrl, ctrl2, pimg, track, gw, gh, dw, dh, fps, pfit, pscale)
                        ctrl = ctrl2
                    except Exception as e:  # noqa: BLE001
                        shape = "block"
                        log.warning("product_shape_depth: %s", e)
                else:
                    shape = "block"
                if kf == "first+last" and box1:
                    base, base_last = ends_of(pipe(num_frames=n, seed=seed, images=[], video_conditioning=[(str(ctrl), cstr)], **kw))
                else:
                    kf = "first"
                    ctrl9 = d / "control_9.mp4"
                    prep_video(ctrl if shape == "photo" else src, ctrl9, gw, gh, fps, 9, "" if shape == "photo" else vf)
                    base = first_frame_of(pipe(num_frames=9, seed=seed, images=[], video_conditioning=[(str(ctrl9), cstr)], **kw))
                base.save(d / "first_frame_base.png")
                ff = d / "first_frame.png"
                ar = product_first_frame(base, pimg, box0, gw, gh, dw, dh, pfit, ff, pscale)
                if shape == "block" and (ar < 0.7 or ar > 1.4):
                    job.setdefault("warnings", []).append(
                        f"product cut-out is {ar}x as wide as the blockout product box: use a clean packshot "
                        "and a blockout product of the same shape, or the real product may not hold")
                images = [ImageConditioningInput.replace(str(ff), 0, float(p.get("image_strength", 1.0))) if first_idx == 0
                          else ImageConditioningInput.guide(str(ff), first_idx, float(p.get("image_strength", 1.0)))]
                if kf == "first+last":
                    fl = d / "last_frame.png"
                    product_first_frame(base_last, pimg, box1, gw, gh, dw, dh, pfit, fl, pscale)
                    images.append(ImageConditioningInput.guide(str(fl), n - 1, float(p.get("last_strength", 1.0))))
                product = {"keyframes": kf, "shape": shape, "swing_deg": swing, "rolls": 0}
                touch = cut_edge_touch(pimg)
                if touch > 0.03:
                    product["clean_packshot"] = False
                    job.setdefault("warnings", []).append(
                        f"the product cut-out runs off the photo's edge ({round(touch * 100)} % of the border): a hand, an arm or a "
                        "cropped product came along. Use a packshot with the whole product in frame, or i2v on this photo.")
                timings["first_frame"] = round(time.time() - tp, 2)
            # Generate; with a real product, look at the last frame and re-roll (new seed, same pinned frames) when the
            # model swapped the product for its own. The best take is kept and its seed reported.
            rolls_max = int(p.get("product_rolls", 1)) if product and (p.get("product_box_last") or product["keyframes"] == "first+last") else 0
            held_min = float(p.get("product_held_min", HELD_MIN))
            best = None
            for roll in range(rolls_max + 1):
                s_roll = seed + roll * 7919
                take = d / (f"raw_roll{roll}.mp4" if roll else "raw.mp4")
                out = pipe(num_frames=n, seed=s_roll, images=images, video_conditioning=[(str(ctrl), cstr)],
                           skip_stage_2=bool(p.get("skip_stage_2", False)), **kw)
                encode_video(out.video, fps, out.audio if p.get("audio") else None, str(take), video_chunks_number=None, crf=14)
                score = None
                if product and p.get("product_box_last") and not p.get("skip_stage_2"):
                    try:
                        tc = time.time()
                        score = product_held_score(video_frame(take, "last"), pimg, p["product_box_last"], gw, gh, dw, dh, pfit, pscale, d)
                        timings["check"] = round(timings.get("check", 0) + time.time() - tc, 2)
                    except Exception as e:  # noqa: BLE001  the check must never cost a take
                        log.warning("product check failed: %s", e)
                if best is None or (score is not None and score > (best[0] if best[0] is not None else -1)):
                    best = (score, s_roll, take)
                if product:
                    product["rolls"] = roll
                    product.setdefault("scores", []).append(score)
                if score is None or score >= held_min:
                    break
            if product:
                product["score"] = best[0]
                product["held"] = None if best[0] is None else bool(best[0] >= held_min) and product.get("clean_packshot") is not False
                if product["held"] is False:
                    job.setdefault("warnings", []).append(
                        f"real product not held: last-frame score {best[0]} under {held_min} after {product['rolls'] + 1} takes. "
                        "Use i2v on the packshot for this shot, or a blockout product of the packshot's shape.")
                elif product["held"] is None:
                    product["note"] = "last frame not checked (no product box for the last frame)"
                job["product"] = product
            job["seed"] = best[1]
            if best[2] != raw:
                shutil.copyfile(best[2], raw)
        elif mode == "ingredients":
            # Product reference (Ingredients IC-LoRA): the real packshot goes in as a reference SHEET (clean panels on black,
            # no text), looped to a still video at the output size; the prompt says what is on the sheet, then the shot.
            sheet = d / "sheet.png"
            panels = reference_sheet(Path(job["image"]), sheet, gw, gh, str(p.get("sheet", "product+label")))
            ref = d / "sheet.mp4"
            nref = max(n, int(p.get("ref_frames", 121)))
            sh(["ffmpeg", "-y", "-loglevel", "error", "-loop", "1", "-framerate", str(fps), "-i", str(sheet), "-frames:v", str(nref),
                "-c:v", "libx264", "-crf", "10", "-pix_fmt", "yuv420p", str(ref)])
            timings["prep"] = round(time.time() - t0, 2)
            what = str(p.get("product") or "the product")
            sheet_text = p.get("sheet_prompt") or " ".join(
                [f"{where} (Prop): {what}{how}, on a black background." for where, how in panels])
            full = prompt if prompt.lstrip().lower().startswith("reference sheet:") else f"Reference sheet: {sheet_text}\n\nGenerated video: {prompt}"
            two = bool(p.get("two_stage", False))
            pipe = get_pipe("ic", "ingredients", float(p.get("control_lora_strength", 1.4 if VERSION == "2.3" else 1.0)),
                            user_lora, True, single=not two)
            out = pipe(prompt=full, seed=seed, height=gh, width=gw, frame_rate=fps, num_frames=n, images=[],
                       video_conditioning=[(str(ref), float(p.get("control_strength", 1.0)))],
                       conditioning_attention_strength=float(p.get("control_attention", 1.0)))
            encode_video(out.video, fps, out.audio if p.get("audio") else None, str(raw), video_chunks_number=None, crf=14)
            job["seed"] = seed
            job["prompt_used"] = full
        else:
            if mode == "i2v" and not images:
                raise ValueError("i2v needs an image")
            pipe = get_pipe("dist", None, 0.0, user_lora, False)
            out = pipe(prompt=prompt, seed=seed, height=gh, width=gw, frame_rate=fps, images=images, num_frames=n)
            encode_video(out.video, fps, out.audio if p.get("audio") else None, str(raw), video_chunks_number=None, crf=14)
            job["seed"] = seed
    timings["generate"] = round(time.time() - t0 - timings.get("prep", 0), 2)

    t1 = time.time()
    final = d / "out.mp4"
    if p.get("skip_stage_2"):
        dw, dh = dw // 2, dh // 2
    if up == "4k" or (up == "1080p" and res != "1080p"):
        from upscale import upscale_video  # local module, loaded lazily; its models stay on the GPU
        tw, th = {"1080p": (1920, 1080), "4k": (3840, 2160)}[up]
        if dh > dw:
            tw, th = th, tw
        job["upscaler"] = upscale_video(raw, final, tw, th, None if upscaler == "ltx" else upscaler)
        if res == "1080p":
            job["upscaler"] = "ltx-latent-x2 + " + job["upscaler"]
        timings["upscale"] = round(time.time() - t1, 2)
    else:
        sh(["ffmpeg", "-y", "-loglevel", "error", "-i", str(raw), "-vf", f"scale={dw}:{dh}:flags=lanczos",
            "-c:v", "libx264", "-crf", "15", "-preset", "fast", "-pix_fmt", "yuv420p", "-movflags", "+faststart",
            *( ["-c:a", "aac", "-b:a", "192k"] if p.get("audio") else ["-an"]), str(final)])
        timings["encode"] = round(time.time() - t1, 2)
    job.update(file=str(final), seconds=round(time.time() - t0, 2), timings=timings, frames=n, fps=fps,
               gen_size=[gw, gh], size=[dw, dh] if up == "none" or res == "1080p" and up != "4k" else None)
    if up == "1080p" and res == "1080p":
        job["upscaler"] = "ltx-latent-x2 (native two-stage)"


def worker() -> None:
    while True:
        jid = JOBQ.get()[2]
        job = JOBSTATE[jid]
        job["status"] = "running"
        job["started"] = time.time()
        try:
            run_job(jid)
            job["status"] = "done"
            STATS["done"] += 1
            STATS["gpu_seconds"] += job["seconds"]
            log.info("job %s done in %.1fs %s", jid, job["seconds"], job.get("timings"))
        except Exception as e:  # noqa: BLE001
            job["status"] = "failed"
            job["error"] = f"{type(e).__name__}: {e}"[:2000]
            STATS["failed"] += 1
            log.error("job %s failed: %s", jid, traceback.format_exc())
            torch.cuda.empty_cache()
        (JOBS / jid / "job.json").write_text(json.dumps({k: v for k, v in job.items()}, default=str))


def janitor() -> None:
    """Job folders older than GL_JOB_TTL_H hours go (inputs, takes, frames): a day of 4K takes would fill the disk."""
    while True:
        try:
            cut = time.time() - JOB_TTL_H * 3600
            for jd in JOBS.iterdir():
                if jd.is_dir() and jd.stat().st_mtime < cut and JOBSTATE.get(jd.name, {}).get("status") not in ("queued", "running"):
                    shutil.rmtree(jd, ignore_errors=True)
                    JOBSTATE.pop(jd.name, None)
        except Exception as e:  # noqa: BLE001
            log.warning("janitor: %s", e)
        time.sleep(600)


threading.Thread(target=worker, daemon=True).start()
threading.Thread(target=janitor, daemon=True).start()
app = FastAPI(title="greenlight-ltx")


def auth(authorization: str = Header(default="")) -> None:
    if authorization != f"Bearer {TOKEN}":
        raise HTTPException(401, "bad token")


@app.get("/v1/health")
def health():
    free, total = torch.cuda.mem_get_info()
    return {
        "ok": True, "name": NAME, "engine": ENGINE, "model": MODEL_ID, "gpu": torch.cuda.get_device_name(0),
        "version": VERSION, "modes": MODES, "control_loras": list(CONTROL_LORAS), "loras": list_loras(),
        "queue": JOBQ.qsize(), "busy": any(j["status"] == "running" for j in list(JOBSTATE.values())),
        # priority lane: params.priority "high" goes to the head of the queue (behind the running shot and earlier high ones)
        "priority": True, "queue_high": sum(1 for j in list(JOBSTATE.values()) if j["status"] == "queued" and j.get("priority") == "high"),
        "vram_used_gb": round((total - free) / 1e9, 1), "retain": RETAIN, **STATS,
    }


@app.post("/v1/shots", dependencies=[Depends(auth)])
async def create(params: str = Form(...), image: UploadFile | None = File(None),
                 control_video: UploadFile | None = File(None), depth_video: UploadFile | None = File(None)):
    p = json.loads(params)
    if not p.get("prompt"):
        raise HTTPException(400, "prompt required")
    mode = p.get("mode", "i2v")
    if mode not in MODES:
        raise HTTPException(400, f"mode must be one of {MODES} on this machine ({MODEL_ID})")
    if (p.get("res", "720p"), p.get("aspect", "9:16")) not in SIZES:
        raise HTTPException(400, f"res/aspect must be one of {sorted(SIZES)}")
    if mode == "control" and not (control_video or depth_video):
        raise HTTPException(400, "control mode needs control_video and/or depth_video")
    if mode in ("i2v", "ingredients") and not image:
        raise HTTPException(400, f"{mode} needs image")
    jid = time.strftime("%H%M%S") + "-" + uuid.uuid4().hex[:8]
    d = JOBS / jid
    d.mkdir(parents=True)
    high = str(p.get("priority") or "").lower() == "high"
    job = {"id": jid, "status": "queued", "params": p, "created": time.time(), "priority": "high" if high else None}
    for key, up in (("image", image), ("control_video", control_video), ("depth_video", depth_video)):
        if up is not None:
            ext = Path(up.filename or "x").suffix or (".png" if key == "image" else ".mp4")
            dst = d / f"{key}{ext}"
            with dst.open("wb") as f:
                shutil.copyfileobj(up.file, f)
            job[key] = str(dst)
    JOBSTATE[jid] = job
    JOBQ.put((0 if high else 1, next(_SEQ), jid))
    return {"id": jid, "queue": JOBQ.qsize()}


def _job(jid: str) -> dict:
    job = JOBSTATE.get(jid)
    if job is None:
        f = JOBS / jid / "job.json"
        if not f.exists():
            raise HTTPException(404, "no such shot")
        job = json.loads(f.read_text())
    return job


@app.get("/v1/shots/{jid}.mp4", dependencies=[Depends(auth)])
def get_file(jid: str):
    job = _job(jid)
    if job["status"] != "done":
        raise HTTPException(409, f"status {job['status']}")
    return FileResponse(job["file"], media_type="video/mp4")


@app.get("/v1/shots/{jid}", dependencies=[Depends(auth)])
def get_job(jid: str):
    job = _job(jid)
    out = {k: job.get(k) for k in ("id", "status", "seconds", "error", "timings", "frames", "fps", "gen_size", "upscaler", "warnings", "seed", "product")}
    out["model"] = MODEL_ID
    out["file"] = f"/v1/shots/{jid}.mp4" if job["status"] == "done" else None
    out["position"] = 0 if job["status"] != "queued" else JOBQ.qsize() if job.get("priority") != "high" else sum(
        1 for j in list(JOBSTATE.values()) if j["status"] == "queued" and j.get("priority") == "high")
    out["engine"] = ENGINE
    out["gpu"] = NAME
    return out
