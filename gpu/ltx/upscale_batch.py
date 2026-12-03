"""Batch 4K upscale of finished ads ON a GPU machine. Loads the model once, does every file in a folder.

  /workspace/src/LTX-2/.venv/bin/python /workspace/gl-ltx/upscale_batch.py IN_DIR OUT_DIR [realesrgan|realesr-fast]

Each IN_DIR/<slug>.mp4 -> OUT_DIR/<slug>.mp4 with the short side at 2160 (1080x1920 -> 2160x3840, 1920x1080 -> 3840x2160).
Frames go through upscale.py (Real-ESRGAN on the GPU), encode is NVENC H.264 when ffmpeg has it (else libx264),
and the source audio is copied back in (upscale.py writes video only). Skips files whose output is newer than the input.
"""
from __future__ import annotations

import subprocess
import sys
import time
from pathlib import Path

import upscale

SHORT = 2160


class Fast:
    """Wraps a spandrel model: channels_last (0.30 -> 0.22 s a 1080x1920 frame on an RTX PRO 6000, same pixels) and, for the
    -ar upscalers, clamps the output to the local 3x3 range of the input (no overshoot, so no halos round type)."""

    def __init__(self, m, ar: bool):
        self.m, self.scale, self.ar = m, m.scale, ar
        m.model.to(memory_format=torch.channels_last)

    def __call__(self, x):
        import torch.nn.functional as F
        y = self.m(x.contiguous(memory_format=torch.channels_last))
        if not self.ar:
            return y
        hi = F.interpolate(F.max_pool2d(x, 3, 1, 1), size=y.shape[-2:], mode="nearest")
        lo = F.interpolate(-F.max_pool2d(-x, 3, 1, 1), size=y.shape[-2:], mode="nearest")
        return torch.minimum(torch.maximum(y, lo.to(y.dtype)), hi.to(y.dtype))


import torch  # noqa: E402  (upscale imports it already)


class Sharp:
    """No model: bicubic x2 plus an unsharp mask on the 4K frame (sigma 1.2 px, amount AMOUNT). Used as sharp-ar (with the clamp),
    for films whose small print Real-ESRGAN turns into made-up letters (can and pack labels a few pixels high in 1080p)."""

    scale = 2
    AMOUNT = 1.0

    def __init__(self):
        self.model = torch.nn.Identity()
        g = torch.exp(-torch.arange(-3, 4, dtype=torch.float32) ** 2 / (2 * 1.2 ** 2))
        self.k = (g / g.sum()).cuda()

    def __call__(self, x):
        import torch.nn.functional as F
        y = F.interpolate(x.float(), scale_factor=2, mode="bicubic", align_corners=False)
        c = y.shape[1]
        kh = self.k.view(1, 1, 1, 7).repeat(c, 1, 1, 1)
        kv = self.k.view(1, 1, 7, 1).repeat(c, 1, 1, 1)
        b = F.conv2d(F.conv2d(F.pad(y, (3, 3, 3, 3), mode="replicate"), kh, groups=c), kv, groups=c)
        return (y + self.AMOUNT * (y - b)).to(x.dtype)

for _k in list(upscale.FILES):
    upscale.FILES[_k + "-ar"] = upscale.FILES[_k]
upscale.FILES["sharp-ar"] = ("", "")  # no weights: Sharp above
_load0 = upscale.load
_load = lambda which: Sharp() if which.startswith("sharp") else _load0(which)
_wrapped: dict[str, Fast] = {}
upscale.load = lambda which: _wrapped.get(which) or _wrapped.setdefault(which, Fast(_load(which), which.endswith("-ar")))


def has_nvenc() -> bool:
    out = subprocess.run(["ffmpeg", "-hide_banner", "-encoders"], capture_output=True, text=True).stdout
    return "h264_nvenc" in out


if has_nvenc():
    def enc_args(dst: Path, tw: int, th: int, fps: float, in_w: int, in_h: int) -> list[str]:
        return ["ffmpeg", "-y", "-loglevel", "error", "-f", "rawvideo", "-pix_fmt", "rgb24", "-s", f"{in_w}x{in_h}", "-r", str(fps), "-i", "-",
                "-vf", f"scale={tw}:{th}:flags=lanczos", "-c:v", "h264_nvenc", "-preset", "p5", "-tune", "hq", "-rc", "vbr", "-cq", "18",
                "-b:v", "0", "-maxrate", "60M", "-bufsize", "120M", "-profile:v", "high", "-pix_fmt", "yuv420p", "-movflags", "+faststart", str(dst)]
    upscale.enc_args = enc_args  # spandrel_upscale looks it up at call time


def even(x: float) -> int:
    return int(round(x / 2)) * 2


def has_audio(src: Path) -> bool:
    out = subprocess.run(["ffprobe", "-v", "error", "-select_streams", "a", "-show_entries", "stream=index", "-of", "csv=p=0", str(src)],
                         capture_output=True, text=True).stdout
    return bool(out.strip())


def main() -> None:
    src_dir, out_dir = Path(sys.argv[1]), Path(sys.argv[2])
    which = sys.argv[3] if len(sys.argv) > 3 else "realesrgan"
    out_dir.mkdir(parents=True, exist_ok=True)
    files = sorted(src_dir.glob("*.mp4"))
    print(f"{len(files)} files, upscaler {which}, encoder {'h264_nvenc' if has_nvenc() else 'libx264'}", flush=True)
    for i, src in enumerate(files, 1):
        dst = out_dir / src.name
        if dst.exists() and dst.stat().st_mtime > src.stat().st_mtime:
            print(f"[{i}/{len(files)}] {src.stem}: up to date", flush=True)
            continue
        t = time.time()
        w, h, _, _ = upscale.probe(src)
        k = SHORT / min(w, h)
        tw, th = even(w * k), even(h * k)
        tmp = dst.with_suffix(".video.mp4")
        upscale.upscale_video(src, tmp, tw, th, which)
        if has_audio(src):
            subprocess.check_call(["ffmpeg", "-y", "-loglevel", "error", "-i", str(tmp), "-i", str(src), "-map", "0:v:0", "-map", "1:a:0",
                                   "-c", "copy", "-shortest", "-movflags", "+faststart", str(dst)])
            tmp.unlink()
        else:
            tmp.replace(dst)
        print(f"[{i}/{len(files)}] {src.stem}: {w}x{h} -> {tw}x{th} in {time.time() - t:.1f}s", flush=True)


if __name__ == "__main__":
    main()
