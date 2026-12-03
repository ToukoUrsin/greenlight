#!/usr/bin/env python
"""Batch generation with the LTX DistilledPipeline (two-stage, 8+3 steps), model loaded once.

Runs on the fine-tune machines (arctic-ft1 / arctic-ft2) to make the candidate clips for a
learning round and the v0 / v1 evaluation clips (same jobs, same seeds, with and without --lora).

  cd /workspace/LTX-2 && uv run python /workspace/gl/gen_batch.py --jobs jobs.jsonl --out /workspace/out/cand \
      [--lora /workspace/loras/gl-ltx-v1.safetensors 1.0] [--shard 0/2]

jobs.jsonl: one JSON per line: {id, image?, prompt, seed, width?, height?, num_frames?, fps?}
Writes <out>/<id>.mp4, <out>/<id>.json (timings) and appends to <out>/done.jsonl. Existing outputs are skipped.
"""
import argparse, json, os, sys, time
from pathlib import Path

import torch
from PIL import Image, ImageOps

M = "/workspace/models"
DEF = dict(
    ckpt=f"{M}/ltx-2.3/ltx-2.3-22b-distilled-1.1.safetensors",
    gemma=f"{M}/gemma3",
    upsampler=f"{M}/ltx-2.3/ltx-2.3-spatial-upscaler-x2-1.1.safetensors",
)


def fit_image(src: str, dst: str, w: int, h: int) -> str:
    """Fit a product photo to the target frame. A plain studio background is extended with its own
    colour (the product is never cropped); anything else is centre cover-cropped."""
    im = ImageOps.exif_transpose(Image.open(src)).convert("RGB")
    iw, ih = im.size
    import numpy as np

    a = np.asarray(im).astype("float32")
    b = max(2, min(iw, ih) // 50)
    border = np.concatenate([a[:b].reshape(-1, 3), a[-b:].reshape(-1, 3), a[:, :b].reshape(-1, 3), a[:, -b:].reshape(-1, 3)])
    plain = float(border.std(axis=0).mean()) < 12.0
    if plain:
        colour = tuple(int(x) for x in np.median(border, axis=0))
        s = min(w * 0.92 / iw, h * 0.80 / ih)
        r = im.resize((max(1, round(iw * s)), max(1, round(ih * s))), Image.LANCZOS)
        canvas = Image.new("RGB", (w, h), colour)
        canvas.paste(r, ((w - r.width) // 2, (h - r.height) // 2))
        out = canvas
    else:
        out = ImageOps.fit(im, (w, h), Image.LANCZOS, centering=(0.5, 0.5))
    out.save(dst, quality=95)
    return dst


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--jobs", required=True)
    ap.add_argument("--out", required=True)
    ap.add_argument("--ckpt", default=DEF["ckpt"])
    ap.add_argument("--gemma", default=DEF["gemma"])
    ap.add_argument("--upsampler", default=DEF["upsampler"])
    ap.add_argument("--lora", nargs="+", action="append", default=[], metavar=("PATH", "STRENGTH"))
    ap.add_argument("--shard", default="0/1", help="i/n: take every n-th job starting at i")
    ap.add_argument("--width", type=int, default=704)
    ap.add_argument("--height", type=int, default=1280)
    ap.add_argument("--num-frames", type=int, default=73)
    ap.add_argument("--fps", type=float, default=24.0)
    ap.add_argument("--limit", type=int, default=0)
    args = ap.parse_args()

    from ltx_core.loader import LTXV_LORA_COMFY_RENAMING_MAP, LoraPathStrengthAndSDOps
    from ltx_core.model.video_vae import AUTO_TILING
    from ltx_pipelines.distilled import DistilledPipeline
    from ltx_pipelines.utils.media_io import encode_media_segments
    from ltx_pipelines.utils.model_paths import ModelPaths
    from ltx_pipelines.utils.types import ImageConditioningInput

    out = Path(args.out)
    (out / "_first").mkdir(parents=True, exist_ok=True)
    jobs = [json.loads(l) for l in open(args.jobs) if l.strip()]
    si, sn = (int(x) for x in args.shard.split("/"))
    jobs = [j for k, j in enumerate(jobs) if k % sn == si]
    if args.limit:
        jobs = jobs[: args.limit]
    todo = [j for j in jobs if not (out / f"{j['id']}.mp4").exists()]
    print(f"[gen] {len(jobs)} jobs in shard, {len(todo)} to do", flush=True)
    if not todo:
        return

    loras = tuple(
        LoraPathStrengthAndSDOps(l[0], float(l[1]) if len(l) > 1 else 1.0, LTXV_LORA_COMFY_RENAMING_MAP) for l in args.lora
    )
    t0 = time.time()
    pipe = DistilledPipeline(
        model_paths=ModelPaths.from_monolith(args.ckpt, args.gemma),
        spatial_upsampler_path=args.upsampler,
        loras=loras,
    )
    print(f"[gen] pipeline built in {time.time() - t0:.1f}s, loras={[l[0] for l in args.lora]}", flush=True)

    for n, j in enumerate(todo):
        w, h = int(j.get("width", args.width)), int(j.get("height", args.height))
        nf, fps = int(j.get("num_frames", args.num_frames)), float(j.get("fps", args.fps))
        images = []
        if j.get("image"):
            first = fit_image(j["image"], str(out / "_first" / f"{j['id']}.jpg"), w, h)
            images = [ImageConditioningInput.at(first, 0, 1.0)]
        t1 = time.time()
        tmp = out / f"{j['id']}.tmp.mp4"
        try:
            with torch.inference_mode():
                chunks, _, _ = pipe.stream_chunks(
                    prompt=j["prompt"], seed=int(j.get("seed", 42)), height=h, width=w, num_frames=nf,
                    frame_rate=fps, images=images, tiling_config=AUTO_TILING,
                )
                encode_media_segments(chunks, fps=fps, output_path=str(tmp), video_chunks_number=None)
            os.replace(tmp, out / f"{j['id']}.mp4")
        except Exception as e:  # keep the batch alive, record the failure
            print(f"[gen] FAIL {j['id']}: {type(e).__name__}: {e}", flush=True)
            if n == 0:
                raise
            continue
        dt = time.time() - t1
        rec = dict(id=j["id"], seconds=round(dt, 2), width=w, height=h, num_frames=nf, fps=fps, seed=int(j.get("seed", 42)),
                   loras=[l[0] for l in args.lora], host=os.uname().nodename, at=time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()))
        json.dump(rec, open(out / f"{j['id']}.json", "w"))
        with open(out / "done.jsonl", "a") as f:
            f.write(json.dumps(rec) + "\n")
        print(f"[gen] {n + 1}/{len(todo)} {j['id']} {dt:.1f}s", flush=True)
    print(f"[gen] done in {time.time() - t0:.1f}s", flush=True)


if __name__ == "__main__":
    main()
