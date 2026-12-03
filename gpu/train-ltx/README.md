# gpu/train-ltx: what runs on the fine-tune machines

Three small scripts around the official Lightricks code (github.com/Lightricks/LTX-2: `ltx-pipelines` for generation, `packages/ltx-trainer` for training). They are copied to `/workspace/gl/` on arctic-ft1 and arctic-ft2 by `learn/round.ts`, which is the normal way to run them. Direct use:

```bash
# candidate or evaluation clips: model loaded once, one clip per job line {id, image, prompt, seed}
cd /workspace/LTX-2 && uv run python /workspace/gl/gen_batch.py --jobs /workspace/data/round1/jobs.jsonl --out /workspace/out/round1/cand --shard 0/2
#   with a LoRA:   ... --lora /workspace/runs/round1_a/lora.safetensors 1.0
#   defaults: 704x1280, 73 frames, 24 fps (3 s), LTX-2.3 distilled 1.1, two stages (8 + 3 steps) with the x2 spatial upscaler

# training: the official trainer, plus a loss log
cd /workspace/LTX-2/packages/ltx-trainer
uv run python scripts/preprocess.py /workspace/runs/round1_a/config.yaml --overwrite     # latents and text embeddings
uv run python /workspace/gl/train_gl.py /workspace/runs/round1_a/config.yaml             # -> out/checkpoints/step_*/weights.safetensors, out/samples/, out/loss.jsonl, out/run.json

# loss curve
cd /workspace/LTX-2 && uv run --with matplotlib python /workspace/gl/plot_loss.py /workspace/runs/round1_a/out "title"   # -> loss.json, loss.png
```

- `gen_batch.py`: `DistilledPipeline` image-to-video. Photos on a plain background are padded with the border colour (the product is never cropped); other photos are centre-cropped to 9:16. Skips clips that already exist. Writes `<id>.mp4`, `<id>.json` (seconds), `_first/<id>.jpg` (the exact first frame, used as the judge's reference).
- `train_gl.py`: calls `LtxvTrainer` unchanged. The trainer only reports loss to its progress bar or W&B, so this wrapper records every step to `loss.jsonl` (loss, noise bucket, learning rate, step time).
- `plot_loss.py`: raw loss and a moving average, and the loss inside each noise bucket for the first and last third of training (the fair way to read a flow-matching loss).

## The recipe of round 1 (written by learn/round.ts into config.yaml)

LoRA rank 32, alpha 32, on the video attention layers (attn1 and attn2: to_k, to_q, to_v, to_out.0); base `ltx-2.3-22b-dev`; one bucket 704x1280x73; audio skipped; first frame given as condition in 80% of steps (the model is used image-to-video); AdamW, lr 1e-4, linear decay; batch 1; 1000 steps; gradient checkpointing on; 2 validation videos and a checkpoint every 250 steps.

Round 2 used the same recipe at 400 steps (validation videos and a checkpoint every 100 steps), because round 1's 1000 steps lowered product fidelity and gained nothing. It took 21.8 minutes on an H200 (USD 2.62) and gained nothing either. Training on these machines stopped at 12:10 UTC (director's note): arctic-ft1 and arctic-ft2 now serve LTX-2.5; all weights, samples and loss files are in `RUNS/learn/round1|round2/runs/`.

Measured on an H200 (141 GB): 52.6 GB VRAM, 2.5 s per step, 1000 steps in about 45 minutes with the validation videos. Without gradient checkpointing the same bucket runs out of memory at 139.7 GB. Generation: 13 to 14 s per 3 s clip, 24.4 GB.

The LoRA is the trainer's own `weights.safetensors`. It was trained on the dev checkpoint and is used on the distilled 1.1 checkpoint: `LoraPathStrengthAndSDOps(path, 1.0, LTXV_LORA_COMFY_RENAMING_MAP)`, or `"lora": "gl-ltx-v1"` in a request to gpu/ltx/server.py once the file is in `/workspace/loras/`.

## Setting up a machine from nothing

```bash
apt-get update && apt-get install -y ffmpeg rsync jq tmux git python3-dev build-essential    # python3-dev: Triton compiles at first run
curl -LsSf https://astral.sh/uv/install.sh | sh
git clone https://github.com/Lightricks/LTX-2 /workspace/LTX-2 && cd /workspace/LTX-2 && uv sync
# The Hugging Face token goes in through stdin only, never on a command line and never into the repo:
#   hsec exec --only HF_TOKEN -- sh -c 'printf %s "$HF_TOKEN"' | ssh root@IP 'mkdir -p ~/.cache/huggingface && cat > ~/.cache/huggingface/token && chmod 600 ~/.cache/huggingface/token'
# Weights: Lightricks/LTX-2.3 (22b dev, 22b distilled 1.1, spatial upscaler x2 1.1) -> /workspace/models/ltx-2.3, Gemma 3 text encoder -> /workspace/models/gemma3
```

LTX-2.5 is gated; when the licence is accepted, download it next to 2.3 and change `BASE` in learn/round.ts.
