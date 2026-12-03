# Greenlight on Verda: from the first idea to a working prototype

Written for the Verda challenge. Every number here was measured today and names its source. This file is written by `bun demo/numbers.ts --fill demo/VERDA.src.md > demo/VERDA.md` (edit the .src.md, never VERDA.md). The account tables are read from the Verda API by hand and written into the .src.md with the time of reading. The lane status files (`status/ltx-serve.md`, `status/ltx-train.md`, `status/wan-serve.md`, `status/wan-train.md`, `status/blender.md`, `status/presenter.md`, `status/ads-train.md`, `status/INTEGRATION.md`) are the running log this page is taken from. Last refreshed 15:01 UTC, 3 Dec 2026.

## What Greenlight is
Our agents find a small business that already runs ads, make its ad without being asked, and sell it to the owner: EUR 99, EUR 79.20 if greenlit within 48 hours, one CREEM checkout. Verda is where the ads are shot, upscaled and voiced, and where the model that shoots them is fine-tuned on real ads.

## The idea, and what Verda changed about it
The first idea was to animate a business's own product photos with an image-to-video model on one GPU. Two problems showed up as soon as we wrote the plan down:

1. A video model given only a photo and a prompt invents things: a new label, a different bottle. For an ad that is the one thing that cannot happen. (Measured later on our own base clips: the judge's first verdict was "Invented gibberish label appears; cap and bottle facets reshape", status/wan-train.md.)
2. The claim "it gets better from what sells" needs training, and training on the serving GPU stops the factory.

So the plan became a small studio, one machine per job:

- **Layout before pixels.** A scene can first be built as grey blocks in Blender with the camera move locked, rendered as colour, depth and edges; a video model with a control adapter fills in the real scene on the same camera path.
- **The real product from the real photo.** Product shots start from the business's own photo (image-to-video), and the label holds while it stays the size it has in the photo (status/ltx-serve.md).
- **The best model, at full settings.** Since 12:19 UTC the films are shot on LTX-2.5 full (22B dev, Lightricks' two-stage recipe, 30 steps, native 1080p), spread over every machine that serves it.
- **Training next to serving, never on it.** Fine-tuning runs on its own GPUs while the serving GPUs keep making ads.

## The models we ran on Verda
| Model | What for | Where |
|---|---|---|
| LTX-2.5 22B dev (full), Lightricks, with its distilled LoRA for the stage-2 refine, x2 latent upscaler, Gemma 4 12B text encoder | generated shots of the V2 films, native 1080p, both formats | arctic-ltx2 (since 12:19 UTC), arctic-ft1 and arctic-ft2 (since 12:24), arctic-ltx3 to ltx8 (account 2) |
| LTX-2.3 22B distilled + IC-LoRA Union-Control, Lightricks | Blender blockout to real (control), the morning's shots; the base model of every LoRA round | arctic-ltx1, arctic-ltx2 until 11:20 UTC |
| Wan 2.2 I2V A14B, Wan-AI | photo-led shots, full 20-step base at 720p | arctic-video, arctic-train (second endpoint since 12:30 UTC) |
| InfiniteTalk on Wan 2.1 I2V-14B-480P (MeiGen-AI, Wan-AI), Z-Image-Turbo for the presenter stills | presenter ads (a synthetic person speaking to camera) | arctic-3d until 12:57 UTC, then arctic-talk1 and arctic-talk2 |
| Real-ESRGAN (x2 from the 1080p final) + NVENC | 4K versions of the finished films, 2160x3840 and 3840x2160 | arctic-4k |
| Blender (Cycles on GPU) | blockouts, label-true composites, product hero shots and stings | arctic-3d, arctic-cycles |
| LoRA rounds (see below) | fine-tunes of LTX-2.3 and Wan 2.2 | arctic-ft1, arctic-ft2, arctic-train, arctic-ads, -ads2 to -ads5 |

## The fine-tune rounds, said plainly
No fine-tune round made the model measurably better. We say so.

1. **LTX judge-picked round 1 (stopped by the director at 12:10 UTC).** 64 base-model clips, 29 passed a judge floor, 26 selected; LoRA trained 47.1 min on an H200 ($5.64). Blind judge on 24 held-out shots: base 5.51, LoRA 5.46, a random-pick control 5.53; the judge's own repeat noise is 0.28. Training on the model's own outputs cannot teach it what sells. Sources: RUNS/learn/summary.json, status/ltx-train.md.
2. **Wan round 1.** v0 3.90, v1 3.89 on 21 held-out clips (not distinguishable); a pixel metric found the LoRA learned exposure pumping (swing 20.1 to 31.7). gl-wan-v1 is not used in ads. Source: status/wan-train.md.
3. **Ads fine-tune round 1 (on real ads).** The Meta Ad Library read without login: 2844 single-shot clips cut and captioned from real video ads, 507 usable after screening, 160 brands; labelled by how long the advertiser kept paying for the ad (417 performer shots from ads shown 30 days or more, median 196 days; 90 non-performer shots from ads stopped within 7 days, median 3). LoRA P trained on 70 performer clips in 15 min ($2.81); five LoRAs took 163 GPU-minutes, USD 12.26. Gate on 24 held-out shots, no language model deciding: no gain beyond the noise yet. Sources: RUNS/learn/ads-round1/, status/ads-train.md.
4. **Ads fine-tune round 2 and the totals.** Round 2 trained on 1,146 usable clips of 328 brands (Keenable-found TikTok accounts included) by several methods (shared-start contrast, slider LoRA, offline DiffusionNFT, Flow-DPO, outcome tag), each against a random-label control. On 102 clips of 40 brands held out of everything, none of 12 fine-tunes beat chance (best AUC 0.51) (status/demo.md, the film's learning line). The whole ads fine-tune on Verda: 8 GPUs on 5 machines (four B200, one 4x RTX PRO 6000), 20.6 GPU-hours, about USD 123, 20 LoRA versions of LTX-2.3 by 7 methods plus Wan 2.2, 11:09 to 14:12 UTC; all five machines deleted after the weights and clips were copied to the box (status/ads-train.md, RUNS/learn/ads-round1/machines.json).
5. **What did carry a signal is a scorer, not the video model.** A caption critic fitted on 92,855 labelled short videos of 5,203 small-business accounts found through Keenable (label: views against the same account's median) ranks better from worse inside accounts it never saw: AUC 0.644 (90% interval 0.638 to 0.652). It needs no GPU (status/ads-train.md 14:49 UTC).

## Both Verda accounts, read from the Verda API at 15:00 UTC
Sources: account 1 `python3 -I /tmp/verda-scripts/v.py status` and its instance list (GET /instances, created_at); account 2 `gpu/ltx/verda2.sh GET /instances` and `GET /balance`. Keys come from hsec and are never printed. "Rented so far" and "GPU-hours so far" are (15:00 - created_at) x the hourly price (x the GPU count), for the machines still running at 15:00; machines already deleted (the five fine-tune machines arctic-ads to -ads5, deleted 13:41 to 14:12 UTC, status/ads-train.md) are not in these tables. Balances are what Verda reports, not an invoice.

| | Account 1 | Account 2 |
|---|---|---|
| Balance about 12:14 UTC (SPEC.md 14:16 EET note; status/ltx-serve.md) | USD 396.69 | USD 542.80 (before its first machine) |
| Balance 12:56 UTC (Verda API) | USD 328.24 | USD 487.06 |
| Balance 15:00 UTC (Verda API) | USD 187.99 | USD 200.52 |
| Spent 12:14 to 15:00 UTC | USD 208.70 | USD 342.28 |
| Machines running at 15:00 | 8 (8 GPUs) | 16 (30 GPUs) |
| Price of all running machines | USD 45.92/h | USD 168.71/h |
| Rented so far, running machines | USD 223.98 | USD 325.88 |
| GPU-hours so far, running machines | 38.8 | 52.0 |
| Balance lasts at this rate until about | 19:06 UTC | 16:11 UTC |

Together at 15:00 UTC: 24 machines, 38 GPUs, USD 214.63 an hour, 90.8 GPU-hours and USD 549.86 of rental on the machines still running. Spent on both accounts from 12:14 to 15:00 UTC by the balances: USD 550.99.

### Account 1 (first account; the director's note of 14:16 EET = 12:16 UTC says no new machines here; arctic-ads5 was created 12:20 UTC and deleted later)
| Machine | Verda instance type | GPUs | USD/h | Created (UTC) | Rented so far | GPU-hours so far | What it ran |
|---|---|---|---|---|---|---|---|
| arctic-video | 1RTXPRO6000.30V | 1 | 3.041 | 09:46 | $15.93 | 5.2 | Wan 2.2 I2V A14B serving (both experts) for photo-led shots; the full 20-step base by default since 12:14 |
| arctic-3d | 1A100.22V | 1 | 2.545 | 09:56 | $12.91 | 5.1 | Blender blockouts (colour, depth, edges), label-true composite pass, audio models (All-In-One beats); presenter clips (InfiniteTalk on Wan 2.1, ComfyUI) until 12:57 |
| arctic-train | 1A100.22V | 1 | 2.545 | 09:56 | $12.91 | 5.1 | Wan 2.2 LoRA round 1 (gl-wan-v1, not used in ads); second Wan 2.2 endpoint since 12:30 |
| arctic-ft1 | 1H200.141S.44V | 1 | 7.184 | 10:05 | $35.32 | 4.9 | LTX-2.3 LoRA round 1, run A (26 judge-picked clips, 1000 steps), candidate and evaluation clips; LTX-2.5 full serving since 12:24 |
| arctic-ltx1 | 1B200.30V | 1 | 10.19 | 10:05 | $50.09 | 4.9 | LTX-2.3 22B distilled serving (blockout to real, i2v, t2v) until about 13:46 UTC; LTX-2.5 full serving since then |
| arctic-ltx2 | 1B200.30V | 1 | 10.19 | 10:05 | $50.09 | 4.9 | LTX-2.3 serving until 11:20; LTX-2.5 distilled test 11:20 to 11:45 (not adopted); LTX-2.5 full 22B dev serving since 12:19 |
| arctic-ft2 | 1H200.141S.44V | 1 | 7.184 | 10:05 | $35.32 | 4.9 | LTX-2.3 LoRA round 1, control run B, candidate and evaluation clips; LTX-2.5 full serving since 12:24 |
| arctic-cycles | 1RTXPRO6000.30V | 1 | 3.041 | 11:15 | $11.42 | 3.8 | Blender Cycles GPU renders for the film agents (hero, sting) through factory/farm.ts blender --gpu |

### Account 2 (VERDA2; every machine rented from 12:19 UTC on)
| Machine | Verda instance type | GPUs | USD/h | Created (UTC) | Rented so far | GPU-hours so far | What it ran |
|---|---|---|---|---|---|---|---|
| arctic-ltx4 | 1B200.30V | 1 | 10.29 | 12:19 | $27.64 | 2.7 | LTX-2.5 full 22B dev serving (engine ltx25), native 1080p |
| arctic-ltx3 | 1B200.30V | 1 | 10.29 | 12:19 | $27.64 | 2.7 | LTX-2.5 full 22B dev serving (engine ltx25), native 1080p |
| arctic-ltx5 | 1B200.30V | 1 | 10.29 | 12:29 | $25.81 | 2.5 | LTX-2.5 full 22B dev serving (engine ltx25), native 1080p |
| arctic-ltx7 | 1H200.141S.44V | 1 | 7.256 | 12:30 | $18.16 | 2.5 | LTX-2.5 full 22B dev serving (engine ltx25), native 1080p |
| arctic-ltx6 | 2H200.141S.88V | 2 | 14.512 | 12:33 | $35.52 | 4.9 | LTX-2.5 full serving, two services on one machine (arctic-ltx6 on GPU 0, arctic-ltx8 on GPU 1) |
| arctic-4k | 4RTXPRO6000.120V | 4 | 12.284 | 12:38 | $29.04 | 9.5 | 4K finisher: Real-ESRGAN x2 from the 1080p final plus NVENC encode (factory/upscale4k.ts), both formats |
| arctic-talk2 | 2B200.60V (spot) | 2 | 10.29 | 12:45 | $23.09 | 4.5 | presenter ads (spot machine, can be taken back; talk.ts fails over to arctic-talk1) |
| arctic-talk1 | 4H200.141S.176V | 4 | 29.024 | 12:45 | $65.13 | 9.0 | presenter ads at the full model: InfiniteTalk on Wan 2.1 I2V-14B, 40 steps (ComfyUI) |
| arctic-ltx13 | 1H200.141S.44V (spot) | 1 | 3.628 | 13:32 | $5.31 | 1.5 | LTX-2.5 full serving (spot H200, can be taken back), since 13:46 UTC |
| arctic-ltx9 | 4H200.141S.176V | 4 | 29.024 | 13:32 | $42.51 | 5.9 | LTX-2.5 full serving, four services, one per H200 (arctic-ltx9 to ltx12), since 13:46 UTC |
| arctic-talk3 | 1H200.141S.44V | 1 | 7.256 | 13:33 | $10.55 | 1.5 | presenter ads at the full model (InfiniteTalk), third machine since 13:45 UTC |
| arctic-rx1 | 4RTXPRO6000.120V | 4 | 12.284 | 14:21 | $7.90 | 2.6 | "render pool" (Verda description); not written in any status file: what it ran is not recorded |
| arctic-rx4 | 1RTXPRO6000.30V | 1 | 3.071 | 14:23 | $1.90 | 0.6 | "render pool" (Verda description); not in any status file |
| arctic-rx3 | 1RTXPRO6000.30V | 1 | 3.071 | 14:23 | $1.90 | 0.6 | "render pool" (Verda description); not in any status file |
| arctic-rx5 | 1RTXPRO6000.30V | 1 | 3.071 | 14:23 | $1.90 | 0.6 | "render pool" (Verda description); not in any status file |
| arctic-rx2 | 1RTXPRO6000.30V | 1 | 3.071 | 14:23 | $1.90 | 0.6 | "render pool" (Verda description); not in any status file |

## From idea to prototype, in order (UTC, 3 Dec)
- Morning: contracts and lanes written (`SPEC.md`, `contracts/types.ts`). One HTTP shape for every GPU: `POST /v1/shots`, `GET /v1/shots/:id`, `GET /v1/health`. Machines register themselves in `RUNS/gpu/endpoints.d/`, so the factory does not care which model is behind a shot.
- 09:46 to 10:05: the first eight machines up (account 1). 10:18: LTX-2.5 weights gated (403); we serve LTX-2.3 meanwhile.
- 10:20: both B200s serving LTX. 10:27: first blockout-to-real shot (Blender depth in, real scene out, same camera). 10:25: Wan 2.2 serving on the RTX PRO 6000.
- 10:27 to 11:31: LTX judge-picked round 1 (candidates, blind selection, run A and control B on the two H200s, publish to the B200s, held-out eval).
- 10:30: the first two ads on the deployed site; the first CREEM sandbox payment unlocks one.
- 11:09 to 12:20: five machines for the ads fine-tune on real ads (arctic-ads to -ads5). 11:15: arctic-cycles for the film agents' Cycles renders.
- 11:18: Touko gets the LTX-2.5 gates opened; 11:20 to 11:45 the distilled 2.5 is tested and not adopted; 12:19 the founder chooses LTX-2.5 full, and arctic-ltx2 serves it.
- 12:19 to 12:45: account 2: six LTX-2.5 full services (arctic-ltx3 to ltx8, five machines), arctic-4k for 4K finishing, arctic-talk1 and arctic-talk2 for presenter ads at the full model.
- 12:43: ads fine-tune round 1 gate: no candidate passes. Round 2 starts on the larger set.
- 13:32 to 13:46: account 2: a 4x H200 machine (arctic-ltx9 to ltx12, one LTX-2.5 service per GPU), a spot H200 (arctic-ltx13), a third presenter machine (arctic-talk3); arctic-ltx1 moves from LTX-2.3 to LTX-2.5 full: 15 LTX-2.5 services (status/INTEGRATION.md 13:48 UTC).
- 13:41 to 14:12: the five fine-tune machines are deleted after their weights and clips were copied off (status/ads-train.md).
- 14:21 to 14:23: account 2: five RTX PRO 6000 machines described as "render pool" (arctic-rx1 to rx5); no status file records them.

## What we measured from the job log
`bun demo/numbers.ts --verda` (from `RUNS/gpu/machines.json` and `RUNS/gpu/usage.jsonl`, one row per GPU job; only the first eight machines write to it):

| Machine | GPU | Job today | USD/h | Up since (UTC) | Rented so far | Jobs | Job seconds | Job cost |
|---|---|---|---|---|---|---|---|---|
| arctic-ltx1 | B200 180GB | generate (ltx-serve): ltx control, ltx i2v, ltx t2v, ltx25 i2v | 10.19 | 10:05 | $50.25 | 354 | 6416.5 | $18.162 |
| arctic-ltx2 | B200 180GB | generate (ltx-serve): ltx i2v, ltx t2v, ltx control, ltx25 control, ltx25 ingredients, ltx ingredients, ltx25 i2v, ltx25 t2v | 10.19 | 10:05 | $50.25 | 193 | 6772.8 | $19.171 |
| arctic-ft1 | H200 141GB | fine-tune (ltx-train): candidate clips, fine-tune (LoRA), evaluation clips, ltx25 i2v, ltx25 t2v | 7.184 | 10:05 | $35.43 | 65 | 10316 | $20.586 |
| arctic-ft2 | H200 141GB | fine-tune (ltx-train): candidate clips, evaluation clips, fine-tune (LoRA), ltx25 t2v, ltx25 i2v | 7.184 | 10:05 | $35.43 | 40 | 8326.1 | $16.614 |
| arctic-video | RTX PRO 6000 Blackwell 96GB | generate (wan-serve): wan i2v | 3.041 | 09:46 | $15.98 | 17 | 1350.5 | $1.141 |
| arctic-train | A100 80GB | fine-tune (wan-train): wan i2v | 2.545 | 09:56 | $12.95 | 1 | 1596.3 | $1.129 |
| arctic-3d | A100 80GB | 3d+audio (blender,audio): blockout, hero, sting, composite, blockout+real | 2.545 | 09:56 | $12.95 | 258 | 9996.1 | $7.066 |
| arctic-cycles | RTX PRO 6000 Blackwell 96GB | blender-gpu (studio,films): sting, hero | 3.041 | 11:15 | $11.47 | 16 | 1440.1 | $1.216 |

"Job seconds" and "Job cost" count only time a job was running (seconds x the machine's hourly rate); they are not the rental bill. Other measured numbers (`demo/numbers.json`): 1409 GPU jobs, 25.2 GPU-hours of job time, $183.14 of job cost; a blockout render takes 21.4 s (median), an LTX shot 61.5 s (median over the day, mostly LTX-2.3). An LTX-2.5 full 4 s shot at 1080p takes 60 to 62 s on a warm B200 and 80 to 109 s on an H200 (status/ltx-serve.md, 12:20 to 12:41 UTC). One finished ad costs $20.65 and takes 24.2 minutes of machine time (pipeline ledger, mean and median).

## What went wrong, and what we would tell the next team
- Gated weights cost us the newest model for the morning. Check model gates before renting the GPU.
- Capacity runs out: at 12:30 UTC no single B200 or H200 was left in FIN-03 on account 2, so we took a 2x H200 and ran two services on it, one per GPU.
- On a 141 GB H200 the LTX-2.5 full weights do not all fit with the VAE decode: each H200 service failed one shot until weights were loaded per stage (LTX_RETAIN=0).
- In musubi-tuner, plain `uv run` after `uv sync --extra cu128` silently replaced the CUDA torch build. Call `.venv/bin/python` directly.
- Keep one small HTTP contract across every GPU: it let more than 20 machines with seven kinds of work come up without the lanes talking to each other.
- Fine-tuning a video model on its own best outputs, picked by a judge, does not improve it; real outcomes (how long an advertiser kept paying for an ad) are the label we use now, and the effect of one shot's look on that outcome is small (critic AUC 0.59 to 0.60 on unseen brands).

## Open
- arctic-train and the account 2 machines do not write to `RUNS/gpu/usage.jsonl`, so the job table covers only the first eight machines.
- Spend is read from balances and start times, not from Verda's invoice.
- Every machine on both accounts is deleted after the submission (delete lines in status/INTEGRATION.md).