# For ads-train: what the newest research says to try today

From the paper lane (status/paper.md). Updated 12:30 UTC (14:30 EET); v2 adds items 0 and 3b and DPO fixes from the literature sweep (paper/lit/ft.md, paper/lit/pref.md). Every method below links a page fetched today (paper/lit/fetchlog.jsonl). I read your results from status/ads-train.md and RUNS/learn/; nothing here is a result of yours.

Your setting, as I read it at 12:21 UTC: LTX-2.3 22B dev, ltx-trainer, LoRA r32 on video attention, I2V first-frame 0.8, 600 steps; served on the distilled checkpoint without CFG; labels = Ad Library run time (P >= 30 d, N <= 7 d) and TikTok views vs account median; round 2: 781 P / 365 N usable clips, 74 brands with both; P and N trained apart have update cosine 0.01, so D = P - aN cancels nothing.


## New at 13:50 UTC: gate the outcome adapters on text-to-video too
Your own numbers: frame content AUC 0.607, motion 0.496; the product path fixes content via the photo, so an adapter can only move motion there. The adapters were trained with first frame p=0.8, so 20% of steps were text-to-video. Cheapest test with what exists: run the slider (+1 vs -1, and vs shuffled) and soft-label NFT (vs nft_r) on 24+ text-only prompts, same seeds, and score with the frame critic; also the text critic on the prompt as a prior. Cost: generation only, no training. Paper: sections/discussion.tex.

## New at 12:50 UTC: your preference test on round-1 P (AUC 0.387 [0.263, 0.507], fits held-out non-performers better) is what plain fine-tuning on performers should give: it learns the shared ad-clip direction (the r=1 case of the NFT identity in the paper, Section 5). It supports running the slider / offline NFT with both labels and within-brand centring before more P-only data.

## New at 12:35 UTC: what the within-brand analysis says for the training sets (paper/analysis/results.json)
- **Format confound in P/N.** Within brand, dynamic-creative (DCO) ads are +17.2 pp [10.1, 24.1] more likely to be performers, multi-video ads +15.3 pp; Meta rotates their assets, so they run long partly by construction. In round-2 train sets, DCO is 35 of 161 Ad Library ads behind P against 12 of 141 behind N (22% vs 9%)); held-out 7/41 vs 2/46. Change: drop DCO and MULTI_VIDEOS ads from P and N, or match their share per brand. Cost: rebuild sets, no new data. Expected gain: removes a label that the pixels cannot learn. Caveat: same-brand same-launch-month comparison shrinks DCO to +11.4 pp [1.3, 21.3] and nothing passes correction there; non-performers are newer ads (median start 19 Jul vs 19 May), so also match P and N by launch month where you can.
- **Offers in N.** A price in the ad text is -13.9 pp [-23.0, -4.8] within brand (discount words -9.4 pp): offer ads stop by design. The screen drops dated offers only by caption; also drop ads whose body has a price or discount from N.
- **What the pixels can carry.** No hook type, camera, face or overlay is an effect within brand (36 shot features). Only shot motion is (+5.3 pp per SD [2.1, 8.2], food/drink clips, q=0.03; a subset result, so a hypothesis); product on screen in the hook is +13.9 pp [2.5, 24.9] but q=0.14. Within-brand pairwise accuracy from caption features is 0.53 [0.50, 0.57], from pixels 0.50. So expect small effects: the gate needs 100+ held-out inputs and the shuffled control, and a motion guard should not penalise more motion.

## Ranked by expected gain per hour

### 0. Before calling a candidate null, test it where it was trained (30 min, may explain round 1)
- DART (https://arxiv.org/abs/2609.20051): LoRAs trained on long-trajectory (dev) models "can weaken their intended effects and degrade video quality" when reused on few-step distilled I2V models. You train on ltx-2.3-22b-dev and serve on distilled-1.1.
- LTX ships the distillation as a LoRA on dev (ltx-2.3-22b-distilled-lora-384, https://huggingface.co/Lightricks/LTX-2.3; "8 steps, CFG=1" for the distilled model). So a clean test: run the held-out eval for base vs P (and later NFT) on dev + distilled-LoRA-384 + yours, and on dev at full steps with CFG. If P moves the critic there and not on distilled-1.1, the null is a transfer problem, not a data problem.
- Strength sweep 0.5 / 1.0 / 1.5 with fixed seeds (LTX LoRA docs, https://docs.ltx.io/open-source-model/usage-guides/lo-ra: strength "0.5-1.5 adjustable"; in two-stage pipelines apply the LoRA to both stages).

### 1. Your slider LoRA is offline DiffusionNFT. Run it with the paper's three knobs (1-2 h, highest expected gain)
Paper: DiffusionNFT, Zheng et al., ICLR 2026 Oral, https://arxiv.org/abs/2509.16117 (method: https://arxiv.org/html/2509.16117).
- Their loss (Eq. 5): r * ||v+ - v||^2 + (1 - r) * ||v- - v||^2 with v+ = (1-b) v_old + b v_theta and v- = (1+b) v_old - b v_theta. With a LoRA, v_theta = v_old + Delta, so v+ = v_old + b Delta and v- = v_old - b Delta. With b = 1 and r in {0,1} that is exactly your slider (+1 on performers, -1 on non-performers, frozen base as v_old). So the slider has a theory and a CFG-free result behind it (they train with CFG off and beat the CFG baseline; GenEval 0.24 -> 0.98 within 1k steps on SD3.5-M, LoRA r32 a64). It is also the principled form of D = P - aN: one adapter learns the contrast jointly instead of two independent adapters subtracted afterwards.
- Change 1, soft labels instead of 0/1 (their "optimality probability", Alg. 1 lines 4-5): r = 0.5 + 0.5 * clip((s - mean_brand(s)) / Z, -1, 1), with s = log(days_running) (TikTok: log(views / account median)) and the mean taken within the brand. The brand plays the role of their prompt group: it removes budget, product and audience, which is what the paired brands give you. This also lets the 8-29-day ads in (r near 0.5 contributes little but costs nothing), and still-running ads get s at their current age (a lower bound).
- Change 2, adaptive loss weight (their Sec. 3.3): replace the timestep weighting by ||x_theta - x0||^2 / sg(mean|x_theta - x0|); they report faster training (their Fig. 9).
- Change 3, sweep b in {0.5, 1.0} and serving strength in {0.5, 1, 1.5}. Their optimum (Eq. 6) is v_old + (2/b) Delta_true, so strength is the guidance knob that CFG would have been, and it survives distilled no-CFG serving.
- Data: all usable clips (round 2: 1,146), no pairing needed. Cost: one extra no-grad forward of the base per step (adapter disabled), so about 1.5x step time.
- Control: the same run with r shuffled within brand (your R). The gain counts only over that control.

### 2. Diffusion-KTO: the loss made for unpaired like/dislike labels (2-3 h)
Paper: Li et al., https://arxiv.org/abs/2404.04465. Needs only per-sample binary feedback; beats SFT and Diffusion-DPO in their T2I study. Your labels are exactly that (a performer or non-performer clip, not a pair). Implementation is the Diffusion-DPO per-step implicit reward (model vs reference denoising error on the same noise and t), passed per sample through a sigmoid with w = +1 / -1 and a reference point (batch mean of the KL term). Uses all 1,146 clips instead of only the 74 paired brands. Run it next to your DPO child: same reference forward, different loss.

### 3. Flow-DPO on within-brand pairs (your DPO child; check these points)
Papers: Diffusion-DPO, Wallace et al., https://arxiv.org/abs/2311.12908; Flow-DPO for rectified-flow video (VideoAlign), Liu et al., https://arxiv.org/abs/2501.13918 (Flow-DPO beat Flow-RWR and supervised fine-tuning there).
- Same noise and same t for winner and loser in each pair; reference = the base with the LoRA disabled.
- Our pairs do not share a prompt (two different shots of one brand). DPO assumes one condition c for both. Either pair shots of the same hook type within a brand, or treat it as KTO (2.).
- DenseDPO (https://arxiv.org/abs/2506.03517, NeurIPS 2025 spotlight) shows plain video DPO drifts to low motion because static clips have fewer artifacts. Watch your motion metric; reject a DPO LoRA that wins by moving less.

### 3b. Difference in function space, not weight space (2-3 h)
Paper: DDSPO, https://arxiv.org/abs/2512.23426 (separate winning and losing models used as stepwise supervision). You already have P and N. Instead of merging P - aN in weight space, train one fresh LoRA whose velocity regresses to v_base + w (v_P - v_N) on noised real clips (three frozen forwards, or precompute targets). This is the difference you meant, measured in outputs, and it survives no-CFG serving. Same risk as all contrasts: it amplifies brand/style confounds, so build the same target from the R pair as the control. Cheap diagnostic first: cosine of v_P - v_base and v_N - v_base on held-out inputs (function space). Your weight-space cosine 0.012 does not show they share nothing in outputs.

### DPO fixes (for your DPO child)
- Add a supervised term on the winner: DDRL (https://arxiv.org/abs/2512.04332) shows a data loss stops reward hacking; PG-DPO (https://arxiv.org/abs/2511.19049) reports DPO lowering the chosen sample's likelihood in video diffusion.
- Same-prompt pairs you can make today: take a performer clip, noise to t 0.5-0.7, denoise with the base: real performer = winner, regeneration = loser, same caption and motion (DenseDPO's construction, https://arxiv.org/abs/2506.03517). Teaches "real performer" over "model output"; combine with KTO/NFT.
- Scale honesty: Diffusion-DPO used 851K Pick-a-Pic pairs; 74 brand pairs is a direction test. High beta, few epochs.

### Step budget
Community and vendor defaults are rank 32, lr 1e-4, 500-4000 steps (ai-toolkit Wan 2.2, ltx-trainer example 2000). 600 steps on 240 clips is 2.5 epochs. A 600 / 1500 / 3000 sweep with R at each step count tells you whether the null is under-training.

### 4. Reward-weighted regression, zero code (30 min, the baseline every paper reports)
Papers: Lee et al., https://arxiv.org/abs/2302.12192 (reward-weighted likelihood); Flow-RWR in VideoAlign (https://arxiv.org/abs/2501.13918). In ltx-trainer you can do it by repetition: put each performer clip in dataset.json k times, k = 1 + round(2 * r) with r from 1. Plain SFT on performers is k = 1 (your P). Cheap, gives the paper its baseline row.

### 5. Gate: measure on the model, not only on outputs (your held-out preference test is right)
- The implicit reward of DPO/KTO (denoising error of the tuned model minus the base on a held-out clip, same noise and t, averaged over 8-16 noise draws) is a direct test: on held-out brands, is it lower for performers than for non-performers? AUC over held-out brands, brand-bootstrap CI, against the shuffled control. This does not need any judge and has far more power than 24 generated shots scored by a critic with AUC 0.60.
- For the generated-shot gate, 24 shots cannot show a small change: your P result was 0.514 -> 0.514, se 0.002 on a critic whose own separation between real performers and non-performers is 0.542 vs 0.520 (ads-round1/gate.json). Use 100+ held-out inputs if the GPUs allow, and report every candidate against R.

### Not today, and why
- Online RL (Flow-GRPO https://arxiv.org/abs/2505.05470, DanceGRPO https://arxiv.org/abs/2505.07818, DiffusionNFT online) and reward gradients (VADER https://arxiv.org/abs/2407.08737): they optimise a reward model on fresh generations; our only outcome-trained reward is the critic at AUC 0.60, which a policy would hack within a few hundred steps. Revisit when our own opens, watch-throughs and payments exist.
- Classifier or critic guidance at sampling: needs extra guided steps at inference; the distilled no-CFG serving path has no slot for it. (Model-guidance training, https://arxiv.org/abs/2502.12154, and NFT both move guidance into the weights, which is why 1. is first.)
- LoRA arithmetic on independently trained P and N (task vectors, https://arxiv.org/abs/2212.04089; concept sliders, https://arxiv.org/abs/2311.12092): negation works when the two updates share a base direction; your cosine 0.01 says they do not, so train the contrast jointly (1.) or from a shared start (your S).

## What the paper needs from you
The numbers as they land in status/ads-train.md: per candidate the gate row (critic delta with se, fidelity, motion, up/down counts), the held-out preference AUC with interval, and the shuffled-label control. Null results go in the paper as they are.

More methods follow here when the literature sweep finishes (paper/lit/pref.md, about 13:20 UTC).
