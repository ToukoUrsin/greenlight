"""Upscalers for the LTX shot service: 720p -> 1080p (or 4K).

upscale_video(src, dst, tw, th, which) -> name of the upscaler used.
  realesrgan  : Real-ESRGAN x2plus (RRDB, BSD-3) through spandrel, per frame on the GPU, then Lanczos to the exact size
  realesr-fast: realesr-general-x4v3 (SRVGG compact), the fastest
  seedvr2     : SeedVR2 3B one-step diffusion video upscaler (Apache-2.0), CLI in /workspace/src/seedvr2
  lanczos     : ffmpeg only (baseline)
CLI: python upscale.py in.mp4 out.mp4 1920 1080 realesrgan
"""
from __future__ import annotations

import os
import subprocess
import sys
import time
from pathlib import Path

import numpy as np
import torch

W = Path(os.environ.get("GL_MODELS", "/workspace/models")) / "upscale"
DEFAULT = os.environ.get("GL_UPSCALER", "realesrgan")
_models: dict[str, object] = {}
FILES = {
    "realesrgan": ("RealESRGAN_x2plus.pth", "https://github.com/xinntao/Real-ESRGAN/releases/download/v0.2.1/RealESRGAN_x2plus.pth"),
    "realesr-fast": ("realesr-general-x4v3.pth", "https://github.com/xinntao/Real-ESRGAN/releases/download/v0.2.5.0/realesr-general-x4v3.pth"),
}


def probe(src: Path) -> tuple[int, int, float, int]:
    out = subprocess.check_output(["ffprobe", "-v", "error", "-select_streams", "v:0", "-count_frames", "-show_entries",
                                   "stream=width,height,r_frame_rate,nb_read_frames", "-of", "csv=p=0", str(src)], text=True).strip().split(",")
    w, h = int(out[0]), int(out[1])
    a, b = out[2].split("/")
    return w, h, float(a) / float(b), int(out[3])


def enc_args(dst: Path, tw: int, th: int, fps: float, in_w: int, in_h: int) -> list[str]:
    return ["ffmpeg", "-y", "-loglevel", "error", "-f", "rawvideo", "-pix_fmt", "rgb24", "-s", f"{in_w}x{in_h}", "-r", str(fps), "-i", "-",
            "-vf", f"scale={tw}:{th}:flags=lanczos", "-c:v", "libx264", "-crf", "15", "-preset", "fast", "-pix_fmt", "yuv420p",
            "-movflags", "+faststart", str(dst)]


def load(which: str):
    if which not in _models:
        from spandrel import ModelLoader
        name, url = FILES[which]
        W.mkdir(parents=True, exist_ok=True)
        f = W / name
        if not f.exists():
            subprocess.check_call(["curl", "-sL", "-o", str(f), url])
        m = ModelLoader().load_from_file(str(f))
        m.cuda().eval().half()
        _models[which] = m
    return _models[which]


@torch.inference_mode()
def spandrel_upscale(src: Path, dst: Path, tw: int, th: int, which: str, batch: int = 8) -> None:
    m = load(which)
    w, h, fps, _ = probe(src)
    dec = subprocess.Popen(["ffmpeg", "-loglevel", "error", "-i", str(src), "-f", "rawvideo", "-pix_fmt", "rgb24", "-"], stdout=subprocess.PIPE)
    s = m.scale
    enc = subprocess.Popen(enc_args(dst, tw, th, fps, tw, th), stdin=subprocess.PIPE)
    size = w * h * 3
    while True:
        buf = dec.stdout.read(size * batch)
        if not buf:
            break
        n = len(buf) // size
        x = torch.frombuffer(bytearray(buf[: n * size]), dtype=torch.uint8).view(n, h, w, 3).cuda().permute(0, 3, 1, 2).half() / 255.0
        y = m(x).float()
        if y.shape[-2:] != (th, tw):  # resize to the exact delivery size on the GPU, so only target-size frames cross the pipe
            y = torch.nn.functional.interpolate(y, size=(th, tw), mode="bicubic", antialias=True)
        y = y.clamp_(0, 1)
        enc.stdin.write((y * 255.0).round().byte().permute(0, 2, 3, 1).contiguous().cpu().numpy().tobytes())
    enc.stdin.close()
    if enc.wait() != 0 or dec.wait() != 0:
        raise RuntimeError("upscale encode failed")


def seedvr2(src: Path, dst: Path, tw: int, th: int) -> None:
    root = Path("/workspace/src/seedvr2")
    tmp = dst.with_suffix(".seedvr2.mp4")
    subprocess.check_call([str(root / ".venv/bin/python"), str(root / "inference_cli.py"), str(src), "--resolution", str(min(tw, th)),
                           "--batch_size", os.environ.get("SEEDVR2_BATCH", "97"), "--output", str(tmp),
                           "--dit_model", os.environ.get("SEEDVR2_MODEL", "seedvr2_ema_3b_fp16.safetensors")], cwd=root)
    lanczos(tmp, dst, tw, th)
    tmp.unlink(missing_ok=True)


def lanczos(src: Path, dst: Path, tw: int, th: int) -> None:
    subprocess.check_call(["ffmpeg", "-y", "-loglevel", "error", "-i", str(src), "-vf", f"scale={tw}:{th}:flags=lanczos", "-c:v", "libx264",
                           "-crf", "15", "-preset", "fast", "-pix_fmt", "yuv420p", "-movflags", "+faststart", "-an", str(dst)])


def upscale_video(src: Path, dst: Path, tw: int, th: int, which: str | None = None) -> str:
    which = which or DEFAULT
    if which in FILES:
        spandrel_upscale(Path(src), Path(dst), tw, th, which)
    elif which == "seedvr2":
        seedvr2(Path(src), Path(dst), tw, th)
    else:
        which = "lanczos"
        lanczos(Path(src), Path(dst), tw, th)
    return which


if __name__ == "__main__":
    t = time.time()
    a = sys.argv
    used = upscale_video(Path(a[1]), Path(a[2]), int(a[3]), int(a[4]), a[5] if len(a) > 5 else None)
    print(used, "cold", round(time.time() - t, 2), "s")
    t = time.time()
    upscale_video(Path(a[1]), Path(a[2]), int(a[3]), int(a[4]), a[5] if len(a) > 5 else None)
    print(used, "warm", round(time.time() - t, 2), "s")
