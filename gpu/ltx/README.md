# gpu/ltx: LTX shot service (lane ltx-serve)

One persistent process per GPU machine; the models stay loaded, so a 4 s 720p shot takes about 7 s.
Three modes: `control` (a Blender blockout + depth pass decides layout and camera), `i2v` (real photo is frame 0), `t2v`.
Client for every engine: `factory/shots.ts`.

Running now: **LTX-2.3 22B distilled 1.1** on arctic-ltx1 and arctic-ltx2 (B200 180 GB). LTX-2.5 was tested on arctic-ltx2 on
3 Dec (11:20 to 11:45 UTC) and not adopted: status/ltx-serve.md, section "LTX-2.5". It runs as its own engine name `ltx25`
(never as `ltx`), one model per machine (2.3 and 2.5 do not fit one B200 together); commands under "Run it".

## Use it

```
bun factory/shots.ts --health
# blockout -> real-looking shot (layout and camera from Blender)
bun factory/shots.ts --engine ltx --mode control --control X/blockout.mp4 --depth X/depth.mp4 --prompt "..." --out Y.mp4
# the same with the real product in it (packshot is cut out and placed in the blockout's product box, read from X/meta.json)
bun factory/shots.ts --control X/blockout.mp4 --depth X/depth.mp4 --image packshot.jpg --prompt "..." --out Y.mp4
# real photo as first frame / text only
bun factory/shots.ts --engine ltx --mode i2v --image photo.jpg --prompt "..." --out Y.mp4
bun factory/shots.ts --engine ltx --mode t2v --prompt "..." --out Y.mp4
# options: --seconds 3..5  --aspect 9:16|16:9|1:1  --seed N  --lora gl-ltx-v1[:0.8]  --upscale 1080p|4k  --params '{"fps":30}'  --slug S --shot ID
```

```ts
import { renderShot, renderShots } from '../factory/shots.ts';
const r = await renderShot({ engine: 'ltx', mode: 'control', control_video, depth_video, image, prompt, seconds: 4, aspect: '9:16', lora: 'gl-ltx-v1', seed: 1, upscale: '1080p', out });
// -> { file, seconds, gpu, endpoint, engine, id, usd, attempts, warnings? }
// CLI: the last stdout line is that object as JSON plus gpu_seconds, machine and wall_s; progress goes to stderr.
```
`renderShot` picks the least loaded endpoint from `RUNS/gpu/endpoints.d/*.json` (prefers machines that hold the asked LoRA),
retries on another machine (3 attempts), and appends `{at, slug, shot, engine, mode, gpu, gpu_seconds, usd}` to `RUNS/gpu/usage.jsonl`
(price from `RUNS/gpu/machines.json`). `renderShots([...])` spreads a batch over every GPU.

## HTTP (port 8000, `Authorization: Bearer $(cat RUNS/env/gpu_token)`)

| | |
|---|---|
| `POST /v1/shots` | multipart: `params` (JSON string), files `image`, `control_video`, `depth_video` -> `{id, queue}` |
| `GET /v1/shots/:id` | `{status: queued|running|done|failed, seconds, timings, frames, fps, gen_size, error, warnings, file}`; 404 = unknown id (server restarted) |
| `GET /v1/shots/:id.mp4` | the clip (h264, yuv420p, no audio) |
| `GET /v1/health` | no auth: `{ok, name, engine, model, gpu, modes, control_loras, loras, queue, busy, vram_used_gb, done, failed, gpu_seconds}` |

`params`:

| key | default | meaning |
|---|---|---|
| mode | control / i2v / t2v by inputs | `ingredients` (product reference sheet from `image`, no blockout): LTX-2.5, or 2.3 started with `GL_MODES=control,i2v,t2v,ingredients`. Measured worse than control + image |
| priority | normal | `high`: head of the queue, behind the running shot and earlier high ones (`--priority high`, live orders). /v1/health says `priority: true` on a server that has it |
| prompt | | one paragraph: camera move first, then subject, surface, light, background, style |
| seconds, fps | 4, 24 | frames snap to 8k+1 (97 at 4 s). `fps: 30` works (121 frames) |
| aspect, res | 9:16, 720p | 9:16, 16:9, 1:1; res 540p / 720p / 1080p |
| seed | 0 | same seed + same inputs = same clip |
| lora | none | file name in /workspace/loras without .safetensors, optional `:strength`. Looked up per request: drop a file in and use it, no restart |
| upscale, upscaler | none, ltx | `1080p`: native LTX two-stage 1080p (default) or a post upscaler: `realesr-fast`, `realesrgan`, `seedvr2` (ltx2 only), `lanczos`. `4k`: native LTX 1080p, then Real-ESRGAN x2 to 2160x3840 / 3840x2160 |
| control_source | depth if depth_video else blockout | `depth`, `blockout` (raw colour pass), `canny` (edges made from the blockout) |
| control_strength, control_attention, control_lora_strength | 1, 1, 1 | see Learnings: leave at 1 |
| image_mode | control: `product` if product_box given, else `first`; i2v: `first` | `product`: cut-out pasted into frame 0; `first`: photo is frame 0; `guide`: soft reference |
| product_box | from meta.json via shots.ts | `[x0,y0,x1,y1]`, 0..1, y from the top: where the product block is on frame 0 |
| product_scale, product_fit | cover, 0.96 | `contain` keeps the cut-out inside the box |
| image_fit, image_strength | cover, 1.0 | i2v: `cover` crops, `contain` pads with the photo's border colour |
| audio | false | LTX sound is off |

Control mode stretches the control video to a multiple of 128 px (1280x768 / 768x1280) and the result back to 1280x720 / 720x1280,
so the result stays pixel-aligned with the blockout.

## Inputs from the blender lane

`bun blender/cli.ts blockout --preset tabletop-push-in --product bag --out X --aspect 9:16` -> `X/blockout.mp4`, `X/depth.mp4`, `X/meta.json`.
Depth: 8-bit grey mp4, near = white, far and empty = black, one normalisation for the whole shot, 24 fps, 97 frames.

## Measured (B200, LTX-2.3 distilled, 4 s = 97 frames at 24 fps, models warm, 3 Dec 2026)

| what | seconds | 
|---|---|
| control 720p (depth) | 6.7 to 7.8 (generate 5.4 to 5.9, prep 0.8, encode 0.7) |
| control 720p, 3 s / 5 s / 4 s at 30 fps | 6.7 / 8.5 / 8.2 |
| control + real product (two passes) 720p | 12.3 to 15.3 |
| control + real product, native 1080p | 21.0 |
| control native 1080p | 14.8 to 16.9 |
| i2v native 1080p | 11.6 |
| control + real product, 4K (native 1080p + Real-ESRGAN x2) | 42.8 (upscale 22.3) |
| t2v 720p / i2v 720p | 6.0 to 6.8 |
| first shot after a restart | 8.5 (install.sh warms both pipelines; 17 to 18 without the warm-up) |
| LoRA swap (base -> LoRA -> base) | no measurable cost (6.2 / 6.0 / 6.2) |
| 8 control shots over both machines, `renderShots` | 32 wall (about 4 s a shot) |
| cost | about USD 0.02 a 720p shot at USD 10.19/h |

Upscaling a 97-frame 720x1280 clip to 1080x1920 (crops: `RUNS/review/ltx-serve/upscale/crops_bottle.png`, `crops_table.png`):

| upscaler | seconds | look |
|---|---|---|
| lanczos (ffmpeg) | 1.2 | soft |
| realesr-general-x4v3 (`realesr-fast`) | 3.7 | sharper edges, slightly plastic surfaces |
| RealESRGAN_x2plus (`realesrgan`) | 8.0 (4K: 14.1) | as above, a little cleaner |
| SeedVR2 3B fp16 (CLI, model loaded each run) | 50 | most real texture, far too slow as run here |
| LTX native 1080p (latent x2 + 3 refine steps) | +8 over 720p | cleanest, real detail; it is a new sample, not the 720p take enlarged |

Kept: `upscale: "1080p"` = native LTX 1080p. To keep an approved 720p take pixel for pixel, add `"upscaler": "realesr-fast"`.
FlashVSR was not measured.

## Learnings

- **Depth is the control to use.** Through the Union-Control IC-LoRA the depth pass holds every block and the whole camera move
  (push-in, orbit, turntable). Canny and the raw colour blockout also work; depth holds layout best.
- **Control strength: leave everything at 1.0.** At 1.0 the blocks are already gone (no flat-shaded look survives) and the geometry
  stays. `control_attention` 0.5 to 0.75 and `control_strength` 0.6 still hold layout, with small drift in set dressing;
  `control_lora_strength` 0.6 loses the product shape. Stage-2 IC gives no visible gain at 720p.
- **Without the product photo the label is invented** (gibberish lettering). With `--image` in control mode the real label holds
  through push-in and orbit, in day and night scenes. Big lettering stays exact; small print under about 12 px turns to
  plausible noise.
- **The real product holds only when the block has the product's silhouette.** Kaffa bag packshot on the `bag` block: held in
  8 of 8 runs (push-in, orbit, day, night, 720p, 1080p, 4K). A Keramiina urn on the cylinder `jar` block: held in 3 of 9; in the
  other 6 the model kept the block's shape and swapped in its own jar after frame 0
  (`RUNS/review/ltx-serve/product/jar169_urn_*.mp4`, `urn_*.mp4`). Weaker control (attention 0.35 to 0.6, strength 0.7, canny) did
  not fix it reliably, nor did prompt wording. When no block matches, use i2v on the packshot instead (it keeps even small print),
  and have a vision check look at the last frame. A photo with several objects or a flat graphic ends up as a collage or is dropped after frame 0
  (`RUNS/review/ltx-serve/product/fail_multi_object_photo.mp4`); the job then carries a `warnings` entry when the cut-out is
  much wider or narrower than the block.
- **i2v**: describe the photo as it is and add motion. A prompt that describes a different scene makes the model swap the
  product after the first frames.
- **Prompts that work**: one paragraph, present tense; camera move first ("The camera pushes in slowly toward ..."), then the
  product in plain words (colour, material, lettering colour), the surface, the light and its direction, the background, then
  "Photorealistic commercial product film, 50mm lens, shallow depth of field, natural colours." The blockout decides where
  things are; the prompt decides what they are made of and the light. Naming props that the blockout has (mug, small box) turns
  those blocks into those props.
- 24 fps is native. The editor works at 30 fps: either conform there or ask for `fps: 30` (then have Blender render 30 fps too,
  otherwise the control video is frame-doubled).

## Run it

```
gpu/ltx/install.sh arctic-ltx3 IP            # fresh machine -> serving and registered (apt, uv, LTX-2 code, weights, tmux, warm-up)
gpu/ltx/install.sh arctic-ltx1 IP start      # push code + restart only (33 s including the warm-up shots)
# LTX-2.5 as engine ltx25 (tested on arctic-ltx2; weights are on its disk). Take the machine out of the 2.3 pool first:
#   mv RUNS/gpu/endpoints.d/NAME.json RUNS/gpu/endpoints.off/ ; ssh root@IP 'tmux kill-session -t srv'   (when /v1/health shows queue 0)
LTX_VERSION=2.5 GL_PORT=8001 gpu/ltx/install.sh arctic-ltx2 IP start   # 30 s; registers endpoints.d/arctic-ltx2-25.json, engine ltx25
bun factory/shots.ts --engine ltx25 --mode control --control X/blockout.mp4 --image look.png|take.mp4 --prompt "..." --out Y.mp4
#   Layout-To-Render: the control video is the clay blockout itself (not depth) and --image is the finished look: a still, or a
#   take whose first and last frame are used (--params '{"look_last":false}' = first frame only). Without a look it returns clay.
bun factory/shots.ts --engine ltx25 --mode i2v|t2v|ingredients [--image photo.jpg] --prompt "..." --out Y.mp4
#   back to 2.3: rm RUNS/gpu/endpoints.d/arctic-ltx2-25.json ; ssh root@IP 'tmux kill-session -t srv8001' ; gpu/ltx/install.sh arctic-ltx2 IP start
ssh root@IP tail -f /workspace/logs/server.log   # tmux session: srv
```
Timed: the setup step into an empty directory with empty uv and Hugging Face caches (Python env + 68 GB of weights, in
parallel) took 164 s on arctic-ltx2; apt took about 40 s on the first machine; start with both warm-up shots takes 33 s.
That is about 4 minutes for a fresh machine. The one thing not yet done is a single install.sh run on a newly rented machine.
`start` waits until the queue is empty before it restarts (up to 3 min), so it does not cut a shot another lane is waiting for.
If a server does restart under a job, `factory/shots.ts` sees the 404 and sends the shot again to another machine (tested).

Files: `server.py` (service), `upscale.py` (post upscalers), `remote.sh` (runs on the machine), `install.sh` (runs on the box),
`blockout_test.py` (crude stand-in blockout used before the blender lane delivered).
On the machine: /workspace/{models,loras,jobs,logs,src/LTX-2,gl-ltx}. Tokens: /root/.hf_token, /root/.gpu_token (mode 600, sent over stdin).

## Credits and licences

| what | licence |
|---|---|
| LTX-2 code (github.com/Lightricks/LTX-2, commit c3a7efb: ltx-core, ltx-pipelines) | Apache-2.0 |
| LTX-2.3 22B distilled 1.1 weights, spatial upscaler x2, IC-LoRA Union-Control (Lightricks) | LTX-2 Community License Agreement (github.com/Lightricks/LTX-2/blob/main/LICENSE-2) |
| LTX-2.5 22B distilled, its VAEs and latent upscaler, IC-LoRA Layout-To-Render 1.0, IC-LoRA Ingredients 0.9 (Lightricks; tested 3 Dec, in no shipped film) | LTX-2.x Community License Agreement (LICENSE-2_x in the same repo) |
| LTX-2.3 IC-LoRA Ingredients 0.9 (Lightricks; tested 3 Dec, in no shipped film) | LTX-2 Community License Agreement (LICENSE-2) |
| Gemma 3 12B text encoder (google/gemma-3-12b-it-qat-q4_0-unquantized) | Gemma Terms of Use (Google) |
| Real-ESRGAN weights (xinntao/Real-ESRGAN) | BSD-3-Clause |
| spandrel (model loader) | MIT |
| SeedVR2 (ByteDance-Seed) through numz/ComfyUI-SeedVR2_VideoUpscaler | Apache-2.0 |
| rembg (MIT) with the IS-Net general-use model (DIS, Apache-2.0) | |
| FastAPI (MIT), uvicorn (BSD-3-Clause), FFmpeg (system package), PyTorch (BSD-3-Clause) | |

Before selling output commercially, read the LTX community licence terms (they set conditions by company revenue) and the Gemma terms.
