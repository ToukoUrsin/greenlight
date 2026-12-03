"""Greenlight LTX-2.5 FULL shot service (engine ltx25). One persistent process per GPU.

The full (non-distilled) LTX-2.5 22B dev transformer through Lightricks' own guided two-stage recipe
(ltx_pipelines.ti2vid_two_stages.TI2VidTwoStagesPipeline): stage 1 at half size with the guidance and step count the
official code picks for this checkpoint (detect_params: 30 Euler steps, CFG 3.0, STG 1.0 on block 28, rescale 0.7,
modality 3.0, official negative prompt), latent x2 spatial upscaler, stage 2 refine at full size with the official
distilled LoRA (strength 1.0, the stage-2 sigmas the code ships). Native 1080p by default. No distilled-only or
few-step pipeline is reachable through this service.

Same HTTP API as server.py:  POST /v1/shots (multipart params JSON + image?)  GET /v1/shots/{id}  GET /v1/shots/{id}.mp4  GET /v1/health
params: mode i2v|t2v, prompt, seconds (1..10, default 4), aspect 9:16|16:9|1:1, res 1080p|720p (default 1080p), fps (default 24),
        seed, audio (bool, default false: the model's own sound muxed in), image_strength (1.0), fit cover|contain (cover),
        negative (override the official negative prompt), steps / cfg (override; default = official), priority high.
Code: github.com/Lightricks/LTX-2 (Apache-2.0). Weights: Lightricks/LTX-2.5, LTX-2.x Community License.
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
from dataclasses import replace as dc_replace
from pathlib import Path

import torch
from fastapi import Depends, FastAPI, File, Form, Header, HTTPException, UploadFile
from fastapi.responses import FileResponse

from ltx_core.allocator_trim_strategy import AllocatorTrimStrategy
from ltx_core.loader import LTXV_LORA_COMFY_RENAMING_MAP, LoraPathStrengthAndSDOps
from ltx_core.loader.placement import Placement, RetentionPolicy
from ltx_core.loader.registry import ModelRegistry
from ltx_pipelines.ti2vid_two_stages import TI2VidTwoStagesPipeline
from ltx_pipelines.utils.constants import DEFAULT_NEGATIVE_PROMPT, detect_params
from ltx_pipelines.utils.media_io import encode_video
from ltx_pipelines.utils.model_paths import ModelPaths
from ltx_pipelines.utils.types import ImageConditioningInput, OffloadMode

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s")
log = logging.getLogger("gl-ltx25")

NAME = os.environ.get("GL_NAME", os.uname().nodename)
MODELS = Path(os.environ.get("GL_MODELS", "/workspace/models"))
M = MODELS / "ltx-2.5"
LORAS = Path(os.environ.get("GL_LORAS", "/workspace/loras-2.5"))
PORT = os.environ.get("GL_PORT", "8000")
# one job folder per service: two services on one machine (2 GPUs, ports 8000 and 8001) must never share it (restore() would run the other's queue)
JOBS = Path(os.environ.get("GL_JOBS", "/workspace/jobs25" + ("" if PORT == "8000" else f"-{PORT}")))
TOKEN = Path(os.environ.get("GL_TOKEN_FILE", "/root/.gpu_token")).read_text().strip()
RETAIN = {"1": "gpu", "gpu": "gpu", "cpu": "cpu"}.get(os.environ.get("LTX_RETAIN", "1"), "")   # gpu: weights stay on the GPU (B200, 180 GB); cpu: pinned in host RAM; 0: load per stage (official default)
# measured 12:40 UTC: an H200 (141 GB) with every weight kept on the GPU fails the DiffVAE decode now and then ("Cannot fit a DiffVAE
# decode tile under the memory budget"); below 160 GB the weights load per stage instead (the official default), unless forced
if RETAIN == "gpu" and torch.cuda.get_device_properties(0).total_memory < 160e9 and os.environ.get("LTX_RETAIN_FORCE") != "1":
    RETAIN = ""
OFFLOAD = os.environ.get("LTX_OFFLOAD", "none")             # none|cpu|disk: the official memory option for smaller GPUs
JOBS.mkdir(parents=True, exist_ok=True)
LORAS.mkdir(parents=True, exist_ok=True)

TRANSFORMER = str(M / "diffusion_models/ltx-2.5-22b-dev-transformer-bf16.safetensors")
assert "distilled" not in TRANSFORMER
MODEL_PATHS = ModelPaths.from_split(
    transformer_path=TRANSFORMER,
    text_encoder_path=str(M / "text_encoders/gemma4-12b-with-proj-ltx-2.5-bf16.safetensors"),
    video_vae_path=str(M / "vae/ltx-2.5-video-vae-bf16.safetensors"),
    audio_vae_path=str(M / "vae/ltx-2.5-audio-vae-bf16.safetensors"),
)
UPSAMPLER = str(M / "latent_upscale_models/ltx-2.5-latent-spatial-upscaler-x2-bf16-1.0.safetensors")
DISTILLED_LORA = str(M / "loras/ltx-2.5-22b-distilled-lora-450-bf16.safetensors")
PARAMS = detect_params(TRANSFORMER)   # the official per-generation defaults for this checkpoint
MODEL_ID = f"Lightricks/LTX-2.5 22B dev (full), two-stage guided, {PARAMS.num_inference_steps} steps CFG {PARAMS.video_guider_params.cfg_scale}"
ENGINE = "ltx25"
MODES = ["i2v", "t2v"]
JOB_TTL_H = float(os.environ.get("GL_JOB_TTL_H", "6"))

# gen size (multiples of 64, two-stage) -> delivery size
SIZES = {
    ("1080p", "16:9"): ((1920, 1088), (1920, 1080)),
    ("1080p", "9:16"): ((1088, 1920), (1080, 1920)),
    ("1080p", "1:1"): ((1408, 1408), (1408, 1408)),
    ("720p", "16:9"): ((1280, 704), (1280, 720)),
    ("720p", "9:16"): ((704, 1280), (720, 1280)),
    ("720p", "1:1"): ((960, 960), (960, 960)),
}

device = torch.device("cuda")
if RETAIN:
    keep = Placement(device) if RETAIN == "gpu" else Placement(torch.device("cpu"), pin_memory=True)
    REGISTRY = ModelRegistry(placement_policy=RetentionPolicy(clean=keep, lora=keep))
    TRIM = AllocatorTrimStrategy.TRIM
else:
    REGISTRY = ModelRegistry()
    TRIM = AllocatorTrimStrategy.TRIM

_pipes: dict = {}


def lora_spec(spec: str) -> LoraPathStrengthAndSDOps:
    name, _, s = spec.partition(":")
    for cand in (LORAS / f"{name}.safetensors", LORAS / name):
        if cand.is_file():
            return LoraPathStrengthAndSDOps(str(cand), float(s) if s else 1.0, LTXV_LORA_COMFY_RENAMING_MAP)
    raise ValueError(f"lora '{name}' not found in {LORAS}")


def get_pipe(user_lora: str | None):
    key = user_lora or ""
    if key in _pipes:
        return _pipes[key]
    loras = (lora_spec(user_lora),) if user_lora and user_lora != "none" else ()
    pipe = TI2VidTwoStagesPipeline(
        model_paths=MODEL_PATHS,
        distilled_lora=[LoraPathStrengthAndSDOps(DISTILLED_LORA, 1.0, LTXV_LORA_COMFY_RENAMING_MAP)],
        spatial_upsampler_path=UPSAMPLER, loras=loras, device=device, registry=REGISTRY, alloc_trim_strategy=TRIM,
        offload_mode=OffloadMode[OFFLOAD.upper()],
    )
    if len(_pipes) > 3:
        _pipes.pop(next(iter(_pipes)))
    _pipes[key] = pipe
    return pipe


def sh(cmd: list[str]) -> None:
    r = subprocess.run(cmd, capture_output=True, text=True)
    if r.returncode != 0:
        raise RuntimeError(f"{cmd[0]} failed: {r.stderr[-800:]}")


def snap_frames(seconds: float, fps: float) -> int:
    want = max(9, round(seconds * fps))
    return (want - 1) // 8 * 8 + 1 + (8 if (want - 1) % 8 >= 4 else 0)


def prep_image(src: Path, dst: Path, w: int, h: int, fit: str, focus=None) -> None:
    from PIL import Image, ImageOps
    im = ImageOps.exif_transpose(Image.open(src)).convert("RGB")
    if fit == "contain":
        k = min(w / im.width, h / im.height)
        small = im.resize((max(2, round(im.width * k)), max(2, round(im.height * k))), Image.LANCZOS)
        edge = list(small.crop((0, 0, small.width, 4)).getdata()) + list(small.crop((0, small.height - 4, small.width, small.height)).getdata())
        edge.sort(key=sum)
        out = Image.new("RGB", (w, h), edge[len(edge) // 2])
        out.paste(small, ((w - small.width) // 2, (h - small.height) // 2))
    else:
        k = max(w / im.width, h / im.height)
        big = im.resize((max(w, round(im.width * k)), max(h, round(im.height * k))), Image.LANCZOS)
        fx, fy = (focus or (0.5, 0.5))
        x = min(max(0, round(fx * big.width - w / 2)), big.width - w)
        y = min(max(0, round(fy * big.height - h / 2)), big.height - h)
        out = big.crop((x, y, x + w, y + h))
    out.save(dst)


JOBQ: "queue.PriorityQueue[tuple[int, int, str]]" = queue.PriorityQueue()
_SEQ = itertools.count()
JOBSTATE: dict[str, dict] = {}
STATS = {"done": 0, "failed": 0, "gpu_seconds": 0.0, "started": time.time()}


@torch.inference_mode()
def run_job(jid: str) -> None:
    job = JOBSTATE[jid]
    p = job["params"]
    d = JOBS / jid
    t0 = time.time()
    mode = p.get("mode", "i2v")
    res = p.get("res") or "1080p"
    if res not in ("1080p", "720p"):
        res = "1080p"
    aspect = p.get("aspect", "9:16")
    (gw, gh), (dw, dh) = SIZES[(res, aspect)]
    fps = float(p.get("fps", 24))
    n = snap_frames(min(10.0, max(1.0, float(p.get("seconds", 4)))), fps)
    seed = int(p["seed"]) if p.get("seed") is not None else int.from_bytes(os.urandom(4), "big") % 2147483647
    images = []
    if mode == "i2v":
        img = d / "image_fit.png"
        prep_image(Path(job["image"]), img, gw, gh, str(p.get("fit", "cover")), p.get("focus"))
        images.append(ImageConditioningInput.replace(str(img), 0, float(p.get("image_strength", 1.0))))
    vg, ag = PARAMS.video_guider_params, PARAMS.audio_guider_params
    if p.get("cfg") is not None:
        vg = dc_replace(vg, cfg_scale=float(p["cfg"]))
    steps = int(p.get("steps") or PARAMS.num_inference_steps)
    if steps < PARAMS.num_inference_steps:
        raise ValueError(f"steps under the official {PARAMS.num_inference_steps} are not served here")
    pipe = get_pipe(p.get("lora") or None)
    timings = {"prep": round(time.time() - t0, 2)}
    out = pipe(prompt=p["prompt"], negative_prompt=p.get("negative") or DEFAULT_NEGATIVE_PROMPT, seed=seed, height=gh, width=gw,
               frame_rate=fps, num_inference_steps=steps, video_guider_params=vg, audio_guider_params=ag, images=images,
               num_frames=n)
    raw = d / "raw.mp4"
    encode_video(out.video, fps, out.audio, str(raw), video_chunks_number=None, crf=12)
    timings["generate"] = round(time.time() - t0 - timings["prep"], 2)
    t1 = time.time()
    final = d / "out.mp4"
    vf = f"crop={dw}:{dh}" if (dw, dh) != (gw, gh) else "null"
    sh(["ffmpeg", "-y", "-loglevel", "error", "-i", str(raw), "-vf", vf, "-c:v", "libx264", "-crf", "14", "-preset", "medium",
        "-pix_fmt", "yuv420p", "-movflags", "+faststart", *(["-c:a", "aac", "-b:a", "192k"] if p.get("audio") else ["-an"]), str(final)])
    timings["encode"] = round(time.time() - t1, 2)
    job.update(file=str(final), seconds=round(time.time() - t0, 2), timings=timings, frames=n, fps=fps, gen_size=[gw, gh],
               size=[dw, dh], seed=seed, steps=steps, cfg=vg.cfg_scale, upscaler="ltx-2.5 latent x2 (official two-stage)")


def save(job: dict) -> None:
    try:
        (JOBS / job["id"] / "job.json").write_text(json.dumps(job, default=str))
    except Exception as e:  # noqa: BLE001
        log.warning("save %s: %s", job.get("id"), e)


def worker() -> None:
    while True:
        jid = JOBQ.get()[2]
        job = JOBSTATE[jid]
        # a client that stopped polling (gave up, or resent the shot elsewhere) does not get GPU time
        if time.time() - float(job.get("last_poll") or job["created"]) > ABANDON_S:
            job["status"] = "failed"
            job["error"] = f"abandoned: no client poll for {ABANDON_S} s"
            STATS["abandoned"] = STATS.get("abandoned", 0) + 1
            log.info("job %s skipped: abandoned", jid)
            save(job)
            continue
        job["status"] = "running"
        save(job)
        job["started"] = time.time()
        try:
            try:
                run_job(jid)
            except Exception as e:  # noqa: BLE001
                # memory pressure (decode budget, CUDA OOM): free the allocator cache and run the shot once more here,
                # instead of failing it back to the client, which would queue it again somewhere else
                if not any(s in str(e) for s in ("Cannot fit a DiffVAE", "out of memory", "OutOfMemory")):
                    raise
                log.warning("job %s: %s; retrying once after empty_cache", jid, str(e)[:120])
                import gc
                gc.collect()
                torch.cuda.empty_cache()
                job["retried"] = str(e)[:200]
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
        save(job)


def janitor() -> None:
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


ABANDON_S = float(os.environ.get("GL_ABANDON_S", "180"))


RESTORE_UNTAGGED = os.environ.get("GL_RESTORE_UNTAGGED") == "1"


def restore() -> None:
    """Shots queued (or running) when the server stopped are queued again, so a restart loses nothing."""
    n = 0
    for f in sorted(JOBS.glob("*/job.json")):
        try:
            job = json.loads(f.read_text())
        except Exception:  # noqa: BLE001
            continue
        mine = job.get("server") == f"{NAME}:{PORT}" or (RESTORE_UNTAGGED and not job.get("server"))  # untagged: written by a server25 before 12:50
        if mine and job.get("status") in ("queued", "running") and time.time() - float(job.get("created", 0)) < 3600:
            job["status"] = "queued"
            job["last_poll"] = time.time()
            JOBSTATE[job["id"]] = job
            JOBQ.put((0 if job.get("priority") == "high" else 1, next(_SEQ), job["id"]))
            n += 1
    if n:
        log.info("restored %d queued shots", n)


restore()
threading.Thread(target=worker, daemon=True).start()
threading.Thread(target=janitor, daemon=True).start()
app = FastAPI(title="greenlight-ltx25-full")


def auth(authorization: str = Header(default="")) -> None:
    if authorization != f"Bearer {TOKEN}":
        raise HTTPException(401, "bad token")


@app.get("/v1/health")
def health():
    free, total = torch.cuda.mem_get_info()
    return {
        "ok": True, "name": NAME, "engine": ENGINE, "model": MODEL_ID, "gpu": torch.cuda.get_device_name(0), "version": "2.5",
        "full": True, "steps": PARAMS.num_inference_steps, "cfg": PARAMS.video_guider_params.cfg_scale,
        "modes": MODES, "control_loras": [], "loras": sorted(x.stem for x in LORAS.rglob("*.safetensors")),
        "queue": JOBQ.qsize(), "busy": any(j["status"] == "running" for j in list(JOBSTATE.values())),
        "priority": True, "queue_high": sum(1 for j in list(JOBSTATE.values()) if j["status"] == "queued" and j.get("priority") == "high"),
        "vram_used_gb": round((total - free) / 1e9, 1), "retain": RETAIN or False, "offload": OFFLOAD, **STATS,
    }


@app.post("/v1/shots", dependencies=[Depends(auth)])
async def create(params: str = Form(...), image: UploadFile | None = File(None),
                 control_video: UploadFile | None = File(None), depth_video: UploadFile | None = File(None)):
    p = json.loads(params)
    if not p.get("prompt"):
        raise HTTPException(400, "prompt required")
    mode = p.get("mode", "i2v")
    if mode not in MODES:
        raise HTTPException(400, f"mode must be one of {MODES} on {MODEL_ID}")
    if p.get("upscale") == "1080p" and not p.get("res"):
        p["res"] = "1080p"
    if (p.get("res") or "1080p", p.get("aspect", "9:16")) not in SIZES:
        raise HTTPException(400, f"res/aspect must be one of {sorted(SIZES)}")
    if mode == "i2v" and not image:
        raise HTTPException(400, "i2v needs image")
    jid = time.strftime("%H%M%S") + "-" + uuid.uuid4().hex[:8]
    d = JOBS / jid
    d.mkdir(parents=True)
    high = str(p.get("priority") or "").lower() == "high"
    job = {"id": jid, "status": "queued", "params": p, "created": time.time(), "priority": "high" if high else None, "server": f"{NAME}:{PORT}"}
    if image is not None:
        dst = d / f"image{Path(image.filename or 'x.png').suffix or '.png'}"
        with dst.open("wb") as f:
            shutil.copyfileobj(image.file, f)
        job["image"] = str(dst)
    JOBSTATE[jid] = job
    save(job)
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
    job["last_poll"] = time.time()
    out = {k: job.get(k) for k in ("id", "status", "seconds", "error", "timings", "frames", "fps", "gen_size", "size", "upscaler", "seed", "steps", "cfg")}
    out["model"] = MODEL_ID
    out["file"] = f"/v1/shots/{jid}.mp4" if job["status"] == "done" else None
    out["position"] = 0 if job["status"] != "queued" else JOBQ.qsize() if job.get("priority") != "high" else sum(
        1 for j in list(JOBSTATE.values()) if j["status"] == "queued" and j.get("priority") == "high")
    out["engine"] = ENGINE
    out["gpu"] = NAME
    return out
