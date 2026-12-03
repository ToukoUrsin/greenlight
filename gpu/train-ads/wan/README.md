# gpu/train-ads/wan: Wan 2.2 I2V-A14B LoRAs on real video ads (second model family of the ads fine-tune)

Same data as the LTX-2.3 runs of the ads fine-tune: single-shot clips cut from real Meta ads, split by how long the
advertiser kept the ad running in Meta's Ad Library ("performer" = ran 30+ days, "non_performer" = stopped within
7 days). **The signal is ad run time, not sales**: an advertiser keeping an ad on is a proxy for "it worked for them".

Runs on arctic-ads4 (RTX PRO 6000 Blackwell 96 GB), **GPU 3 only** (`CUDA_VISIBLE_DEVICES=3` is set inside every
script), everything under `/workspace/wan`. Results: `/bulk3/runs/arctichack/learn/ads-round1/wan/` (README there).

## Scripts (copied to /workspace/wan/gl/ on the machine)
| file | what it does |
|---|---|
| `setup.sh`, `download.sh` | musubi-tuner (`uv sync --extra cu128`: torch 2.11+cu128 runs on sm_120), Wan 2.2 I2V-A14B fp16 high+low, Wan 2.1 T5 + VAE, lightx2v Wan2.2-Lightning I2V 4-step Seko LoRAs (then `convert_lora.py --target default` into models/light_musubi/). HF token read from /root/.hf_token. Never `uv run` in that venv; call `.venv/bin/python`. |
| `make_ds.py` | parent's `dataset_{p,n}.json` ([{caption, video}]) -> musubi video_jsonl; `--smoke N` makes a placeholder-caption set for dry runs |
| `precache.sh` | VAE latents of performer clips in random order before captions exist (latents do not depend on captions); `train.sh` hard-links them in |
| `train.sh NAME DS.jsonl STEPS [RANK] [LR] [SAVE_EVERY] [W] [H] [MAXF]` | the wan-train lane's recipe: one LoRA across both experts (`--dit low --dit_high_noise high --timestep_boundary 900`), fp8-scaled base, adamw8bit, rank 32 / alpha 16, lr 1e-4, shift 5. Ad clips are 24 fps: `source_fps = 24.0` resamples to Wan's 16 fps, `frame_extraction = "full"` up to 33 frames (2 s), 9:16 bucket at the 368x640 area. Loss per step in tensorboard (`logs/`). |
| `gen.sh PROMPTS OUT [LORA] [MULT]` | batch I2V with lightx2v 4-step, CFG off, 480x832x49 @16 fps (the wan-train lane's eval settings). `FP8=1` for fp8-scaled weights (fp16 OOMs next to a training run). |
| `chain.sh`, `finish.sh`, `post.sh` | today's unattended order on GPU 3: stop the performer run at step 300, start the non-performer run, evaluate the performer LoRA, build the difference LoRA and evaluate it |
| `compare.py` | side-by-side: base left, LoRA right, labelled, same prompt and seed; `compare.mp4` + one `pair_<photo>_<seed>.mp4` per prompt |
| `motion.py` | motion energy per clip (mean abs difference of consecutive frames, and first vs last frame), base vs LoRA |
| `diff_lora.py A B K OUT` | exact difference LoRA `A - K x B` by concatenating ranks (scales folded into lora_up, alpha = new rank); checks one module against the dense product |
| `loss.py` | loss curve PNG + JSON from tensorboard |
| `prompts_eval.txt` | the wan-train lane's 21 held-out prompts (7 photos x push-in / arc / light sweep, seeds 5001-5012, 6001-6009), paths pointed at /workspace/wan/eval/photos480 |

## Measured on this card (GPU 3, shared box)
- Training 368x640 bucket, 33 frames: **5.6 s/step alone**, 10 to 13 s/step while a generation job shares the GPU. 480x832x45 was 15 s/step (smoke test), too slow for today's window.
- Generation 480x832x49, 4 steps, fp8-scaled: about 10 s per sampling step when sharing the GPU with training, 21 clips in about 17 min.
- VAE latent caching: about 2 s per clip.

## Loading the LoRA in the wan-serve lane (not done by this lane; serving is wan-serve's call)
The files are musubi-tuner output (`lora_unet_*` keys, 400 modules each across both experts), one file for both DiTs:
```
scp /bulk3/runs/arctichack/learn/ads-round1/wan/lora/gl-wan-ads-v1.safetensors root@<arctic-video>:/workspace/loras/gl-wan-ads-v1.safetensors
# request: params {"lora": "gl-wan-ads-v1"} or "gl-wan-ads-v1:0.8"; no restart (status/wan-serve.md, "LoRA format")
```
Same for `gl-wan-ads-diff.safetensors` (performers minus 0.5 x non-performers) if it is wanted.
