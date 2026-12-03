# gpu/wan: wan-serve (Wan 2.2 image-to-video as a persistent service)

> 12:14 UTC: defaults moved to the full Wan 2.2 base model (no distillation) by the wan-full agent ("no budget modes"); the 4-step lightx2v route below is now `params {"fast": true}`. Timings in this README are the 4-step route. server.py's own header and /v1/health ("full", "default_mode") are the source of truth for defaults.

Lane wan-serve. The second video engine next to LTX: Wan 2.2 I2V-A14B brings a real product photo to life for b-roll.
Status, numbers and prompt lessons: `status/wan-serve.md`. Review sheets: `RUNS/review/wan-serve/`.

## What runs where
- Machine `arctic-video` x.x.x.x (RTX PRO 6000 Blackwell 96 GB, Verda), registered in `RUNS/gpu/endpoints.d/arctic-video.json`.
- Engine: ComfyUI (pinned commit 9e7bef5) on 127.0.0.1:8188 with `--highvram`: both 14B DiTs (high-noise and low-noise, fp16), the UMT5-XXL text encoder and the Wan 2.1 VAE stay loaded between requests.
- Graph per shot, DEFAULT since 12:35 UTC (full base model, Wan-AI's own settings): photo -> WanImageToVideo -> high-noise DiT (steps 0-15 of 40, while sigma >= 0.9, Wan's i2v boundary) -> low-noise DiT (steps 15-40), uni_pc/simple, shift 5, cfg 3.5 with Wan's own negative prompt -> VAE decode -> RIFE 4.9 x2 -> H.264 yuv420p 30 fps (custom node `comfy_nodes/gl_nodes.py`, ffmpeg libx264 crf 16, faststart).
- Only with params `{"fast": true}`: the lightx2v 4-step LoRA graph (high 0-2, low 2-4, euler, cfg 1). Never in a final (Touko 14:08 EET: no budget modes). The old param `turbo` is ignored (reported in the job's `ignored`).
- Attention: SageAttention 2.2 (`--use-sage-attention`, from /workspace/serve/comfy_flags), built on the machine for sm_120 + torch cu130; wheel kept in RUNS/gpu/wheels/.
- `server.py`: FastAPI on :8000, the SPEC HTTP API, its own FIFO queue, photo preprocessing (crop or pad to the aspect), LoRA hot-swap by name, contact sheets.

## HTTP (bearer token = RUNS/env/gpu_token)
```
POST /v1/shots              multipart: image=@photo.jpg, params='{"prompt":"...","seconds":4,"aspect":"9:16"}'  -> {id, status, queue}
GET  /v1/shots/:id          -> {id, status: queued|running|done|failed, seconds (GPU wall s), duration_s, width, height, frames, file, error}
GET  /v1/shots/:id.mp4      -> the clip
GET  /v1/shots/:id/sheet.jpg  contact sheet: prepared input | first | middle | last frame
GET  /v1/shots/:id/input.jpg  the photo as it went into the model (after crop/pad)
GET  /v1/health             (no auth) gpu, queue, model, loras, median seconds per shot by quality
GET  /v1/loras
```
params (all optional except prompt):
| key | default | |
|---|---|---|
| prompt | required | describe what is in the photo + one small physical motion + one camera move; never ask for text |
| seconds | 4 | 1..5 (clamped: Wan 2.2 is trained on 81 frames = 5 s; at 8 s it invents hands and objects); frames = 4k+1 at 16 fps, RIFE x2, played at 30 fps (so 6% slower than real time) |
| aspect | 9:16 | 9:16, 16:9, 1:1, 4:5 |
| quality | 720p | 720p (720x1280 / 1280x720), 576p, 480p. Full model, 4 s clip: 678 s on the RTX PRO 6000 (arctic-video), ~16 min on the A100 (arctic-train). priority never lowers it |
| lora | none | "none" = base model only; "gl-wan-v1" or "gl-wan-v1:0.8" (failed the 720p gate, not for finals) |
| lora_strength | 1.0 | |
| seed | random | |
| negative | Wan's own negative prompt + warped label, morphing, hands/people appearing, exposure change (never "text": with cfg 3.5 it would wipe the real label) | |
| fit | auto | auto (plain backdrop -> trim, centre, fill with the backdrop colour through a feathered edge; else crop), cover, contain (blurred fill), pad, extend |
| scale | 0.72 | pad only: the trimmed product fills this fraction of the frame. A product that fills the frame (0.92) makes Wan truck sideways and reveal an invented second pack |
| fast | false | true = lightx2v 4-step distillation (old default, ~45 s at 720p; garbles small label text). Only when asked for by name |
| steps, cfg, shift, sampler | 40, 3.5, 5, uni_pc (fast: 4, 1, 5, euler) | env GL_FULL_STEPS / GL_FULL_CFG / GL_FULL_SHIFT / GL_FULL_SAMPLER on the machine change the default |
| split | from the boundary (15 of 40) | steps on the high-noise expert; fast: steps/2 |
| cfg_high | 1.0 | fast mode only |
| dtype | default (fp16) | fp8_e4m3fn_fast: ~10% faster, near-identical frames; switching dtypes reloads the DiTs, so keep one per machine |
| interpolate | true | false = 16 fps raw (booleans accept true/false or "true"/"false"/"0"/"1") |
| mode | i2v | only i2v |
| priority | normal | high (live orders: head of the queue), normal, low (review batches). factory/shots.ts sends high for `--priority high` |

Example from the box:
```
T=$(cat /bulk3/runs/arctichack/env/gpu_token)
curl -s -H "Authorization: Bearer $T" -F image=@photo.jpg --form-string 'params={"prompt":"A ceramic mug on a wooden table, steam rises gently, slow push in","seconds":4,"aspect":"9:16"}' http://x.x.x.x:8000/v1/shots
curl -s -H "Authorization: Bearer $T" http://x.x.x.x:8000/v1/shots/<id>
curl -s -H "Authorization: Bearer $T" -o shot.mp4 http://x.x.x.x:8000/v1/shots/<id>.mp4
```
The TypeScript client is `factory/shots.ts` (lane ltx-serve): `renderShot({engine:'wan', mode:'i2v', image, prompt, seconds, aspect, lora, seed})`.

## LoRAs (hot-swap, no restart)
Verified 11:33 UTC with the gl-wan-v1 step-50 checkpoint (musubi, 1200 lora_unet_* keys, one file for both DiTs): none -> test -> none -> test:0.6 at 480p ran 18.9 / 15.8 / 18.0 / 16.1 s, VRAM 87.5 GB of 96, no restart, no reload; the second "none" is frame-identical to the first, so un-patching is clean. Sheets: RUNS/review/wan-serve/lora_swap/.
Put files in `/workspace/loras/` on the machine: `<name>_high.safetensors` + `<name>_low.safetensors` (one per DiT; either may be missing),
or one `<name>.safetensors` applied to both DiTs. musubi-tuner output (lora_unet_* keys) and ComfyUI keys both load. Request with `lora: "<name>"`.

## New machine in under 10 minutes
```
bash gpu/wan/install.sh <ip> <name> --register     # from the box; writes RUNS/gpu/endpoints.d/<name>.json
```
`remote_setup.sh` (runs on the GPU): apt ffmpeg, uv, ComfyUI + torch cu130 (set TORCH_INDEX=cu128 for drivers < 580), RIFE, and the 71 GB of weights from Hugging Face in parallel. `start.sh` (re)starts both tmux sessions (`comfy`, `wan`).
Update code on a running machine: `scp gpu/wan/server.py root@IP:/workspace/serve/ && ssh root@IP bash /workspace/serve/start.sh`.

## Files
- `grid.sh` (runs on the GPU) v0/v1 side-by-side pairs + review sheet. `gate-set.json` the 10 real business photos with director-style prompts used for the LoRA gate.
- `server.py` HTTP API + priority queue + graph builder. Transparent PNGs are flattened onto white. `comfy_nodes/gl_nodes.py` GLSaveMP4 node. `contact.sh` contact sheets (runs on the GPU, never on the box).
- `install.sh`, `remote_setup.sh`, `start.sh`, `selftest.sh` provisioning: install.sh stops on any ERR (weights, missing files, torch cannot see the GPU), installs the SageAttention wheel only on compute capability 12.0, adds an @reboot cron for start.sh, waits for health ok and one real 480p test shot, and only then registers the endpoint.
- Robustness: a shot that runs past 600 s (GL_JOB_DEADLINE) interrupts ComfyUI and fails, so the queue moves on and /v1/health reports ok:false while one is stuck; malformed params JSON is a 400. `bench.ts` the review batch.

## Credits and licenses
- Wan 2.2 (Wan-AI / Alibaba), Apache 2.0: https://github.com/Wan-Video/Wan2.2 ; ComfyUI repackaged weights: Comfy-Org/Wan_2.2_ComfyUI_Repackaged, Comfy-Org/Wan_2.1_ComfyUI_repackaged.
- Wan2.2-Lightning 4-step distillation LoRAs (lightx2v / ModelTC), Apache 2.0 per their repo: https://huggingface.co/lightx2v/Wan2.2-Lightning
- SageAttention 2.2 (thu-ml, Apache 2.0): https://github.com/thu-ml/SageAttention
- ComfyUI (GPL-3.0): https://github.com/comfyanonymous/ComfyUI ; ComfyUI-Frame-Interpolation (MIT) with RIFE 4.9 (hzwer, MIT).
- musubi-tuner (kohya-ss, Apache 2.0) is used by the wan-train lane for gl-wan-v1.
- Test photos: Wikimedia Commons, sources in RUNS/review/wan-serve/inputs/SOURCES.txt.
