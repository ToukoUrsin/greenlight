# gpu/train-wan: the Wan 2.2 fine-tune loop (lane wan-train)

Fine-tunes Wan 2.2 I2V-A14B with a LoRA (`gl-wan-v1`) on the clips that score best, and ships it to the Wan serving
machine (arctic-video). Round 1 today is a **real fine-tune on a stand-in score**: a Claude vision judge, not sales.
The judge code and rubric are the ltx-train lane's `learn/judge.ts` (same model, same prompt), so the LTX and Wan
fine-tunes are scored the same way.

## The loop
1. **Candidates** (machine B, arctic-train A100 80 GB): product photos framed to 480x832 (remote/prep_photos.sh crop,
   remote/prep_biz.py fit + edge-colour pad for packshots), each animated by base Wan 2.2 I2V-A14B + lightx2v 4-step
   LoRAs (musubi-tuner, fp8-scaled, 4 steps, CFG off, shift 5, 49 frames at 16 fps = 3 s) with three motion prompts
   (push-in, orbit, light sweep). Round 1: 72 clips from 12 Wikimedia photos (2 seeds) + 36 from 12 real business photos.
2. **Judge**: 6 evenly spaced frames + the source photo -> claude-opus-5-5 scores fidelity (exact shape and label),
   motion (purposeful and physically plausible) and ad (would this hold in a paid ad), 0 to 10 each with a reason.
   Frames are cut on B; the box only calls the judge. Scores: `RUNS/learn/wan-round1/scores.jsonl`.
3. **Select**: by default the shared rule in `learn/select.ts` (floors fidelity >= 6, motion >= 5, ad >= 4, total >= 6;
   top 45 %, <= 28, <= 3 per photo). Round 1 ran `select --rule own --floor 5 --fidelity-floor 5 --per-photo 3` because
   the strict floor passed only 6 of 108 base clips; the summary marks this `selection_rule: 'relaxed'`.
   **Real events** (one flag, a new round): `GL_WAN_ROUND=wan-round2 GL_WAN_LORA=gl-wan-v2 bun gpu/train-wan/wan.ts select --score events`
   reads GLEvents (GET <web_url>/api/events or `--events FILE`, test events ignored unless `--include-test`), takes every
   Wan-made shot of an ad that was watched through (1x) or paid for (3x), copies the clips to B and resamples them to 16 fps.
   Everything after select is the same. Today: 73 events, all test, and no Wan shot in a watched ad yet.
4. **Train**: musubi-tuner `wan_train_network.py --task i2v-A14B --dit low --dit_high_noise high --timestep_boundary 900`
   (one LoRA across both experts), rank 32, alpha 16, lr 1e-4, adamw8bit, fp8-scaled base, 368x640x49 frames, captions =
   the prompts that made the clips. Checkpoint every 50 steps, tensorboard loss.
5. **Evaluate**: 7 held-out photos never used in training (4 Wikimedia, Kaffa, Kakkugalleria, MuroLe) x 3 prompts, fixed
   seeds, base vs base + LoRA, same judge, blind. Paired difference per clip with a standard error ("not distinguishable"
   when |delta| < 2 SE), better/worse/same counts, pixel metrics (motion amount, exposure swing) with ffmpeg, an optional
   second judge pass of v0 for judge noise. One split per checkpoint (`eval --split eval_v1_s100 --ckpt ...`); rows carry
   the checkpoint, so nothing stale is judged.
6. **Publish**: `arctic-video:/workspace/loras/gl-wan-v1_{high,low}.safetensors` (the format status/wan-serve.md asks for).
   **Gate:** not a serving default; wan-serve's 720p grid on director-style prompts decides whether ads may use it.

## Commands (from the repo root, on the box)
```
bun gpu/train-wan/wan.ts status
hsec exec --only CLAUDE_GATEWAY_KEY -- claude-gateway bun gpu/train-wan/wan.ts judge --split cand
bun gpu/train-wan/wan.ts select                      # judge stand-in; --score events for real events (new round)
bun gpu/train-wan/wan.ts train --steps 200 --rank 32 # tmux "train" on B, log /workspace/logs/train_gl-wan-v1.log
bun gpu/train-wan/wan.ts eval [--split eval_v1_s100 --ckpt F]   # tmux "eval" on B
hsec exec --only CLAUDE_GATEWAY_KEY -- claude-gateway bun gpu/train-wan/wan.ts judge --split eval_v0   # and eval_v1
hsec exec --only CLAUDE_GATEWAY_KEY -- claude-gateway bun gpu/train-wan/wan.ts judge --split eval_v0 --out eval_scores_repeat.jsonl   # judge noise
bun gpu/train-wan/wan.ts grid                        # hero_v0_v1.mp4, compare_v0_v1.mp4 (1920x1080), pair_*.mp4, loss.png/json, metrics.json
bun gpu/train-wan/wan.ts publish                     # LoRA -> arctic-video (gate in published.json)
bun gpu/train-wan/wan.ts summary                     # summary.json in the ltx lane's shape (learn/report.ts merges it)
bun gpu/train-wan/wan.ts readme                      # RUNS/learn/wan-round1/README.md from the numbers
```
Machine B scripts live in `gpu/train-wan/remote/` and are copied to `/workspace/gl/`: `gen.sh` (batch I2V),
`round1_gen.sh`, `frames.py`, `train.sh`, `after_train.sh` (eval chain; stops if training crashes), `eval_gen.sh`, `loss.py`,
`grid.py`, `metrics.py`, `prep_photos.sh`, `prep_biz.py`.

## Gotchas found on machine B
- Never run plain `uv run` in musubi-tuner after `uv sync --extra cu128`: it re-syncs to the default torch and breaks
  torchvision/CUDA libs. Call `.venv/bin/python` / `.venv/bin/accelerate`. Fix if broken: `uv sync --extra cu128
  --reinstall-package torch --reinstall-package torchvision --reinstall-package nvidia-cudnn-cu12 ...`.
- The lightx2v Seko LoRAs need `convert_lora.py --target default` for musubi (`/workspace/models/light_musubi/`).
- fp16 DiTs without fp8 OOM on 80 GB when a LoRA is merged at load; `--fp8 --fp8_scaled` fits both experts on the GPU.
  `--offload_inactive_dit` with fp8_scaled crashes (weights left on CPU), so it is not used.
- musubi batch mode decodes all latents at the end, so clips appear only when a batch finishes.

## Photos
Until hunter assets land, round 1 uses licensed Wikimedia Commons product photos (attribution in
`RUNS/learn/wan-round1/photos/SOURCES.json`). Training photos and held-out photos are disjoint.
