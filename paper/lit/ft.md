# Fine-tuning open video models: synthesis for the Greenlight paper (ft lane)

Final version, 2026-12-03T12:29Z. All 64 works in `ft.jsonl` were fetched and read today (3 Dec 2026, via Keenable). That file holds exact quotes, numbers and BibTeX for each; keys are given in [brackets]. Anything marked "our inference" is a reading or extrapolation, not a result from the cited paper.

## 1. State of the art: open video bases (Dec 2026)

**LTX (Lightricks)**
- LTX-Video [hacohen2024ltxvideo] uses a 1:192 latent (32x32x8 pixels per token), so each clip costs few tokens to train on.
- LTX-2 [hacohen2026ltx2] is a joint audio-video DiT with a 14B video stream and a 5B audio stream. It relies on modality-aware CFG; reported results use s_t=3, s_m=3 for video.
- LTX-2.3 (22B) ships three relevant checkpoints [lightricks2026ltx23card]:
  - `dev`: "trainable in bf16".
  - `distilled`: "8 steps, CFG=1".
  - The distillation as a rank-384 LoRA, "applicable to the full model".
- LTX-2.5 keeps the dev/distilled split (distilled: "Fixed 8-step schedule, CFG=1") and ships a rank-450 distilled LoRA. It adds a Gemma 4 text encoder and multishot generation [lightricks2026ltx25card].
- Per the vendor, "the large majority" of LTX-2.3 LoRAs run unchanged on 2.5 [lightricks2026ltxloradocs; lightricks2026communitylora].

**Wan (Alibaba)**
- Wan 2.1 has 1.3B and 14B models [wan2025wan].
- Wan 2.2 A14B is a two-expert MoE split by timestep [wan2025wan22repo]. In I2V the expert boundary sits at t=900/1000 [kohya2025musubi].
- Wan 2.2 is the newest Wan with open weights. Wan 2.5, 2.6, 2.7 and 3.0 are API-only [modeltrends2026wanopen].
- 4-step CFG-free Wan serving uses LightX2V distill LoRAs (rank 64, one per expert) applied on the base model [lightx2v2025wan22distillloras; lightx2v2025wan21distill].

**Other open bases.** HunyuanVideo (13B+) [kong2024hunyuanvideo] and HunyuanVideo 1.5 (8.3B) [wu2025hunyuanvideo15]; Kandinsky 5.0 (2B/19B, training checkpoints released) [arkhipkin2025kandinsky5]; LongCat-Video (13.6B) [longcat2025video]; SkyReels-V2 [chen2025skyreelsv2]; Step-Video-T2V (30B) [ma2025stepvideo]; MAGI-1 (24B, autoregressive) [sandai2025magi1]; CogVideoX [yang2024cogvideox]; Mochi 1 (10B) [genmo2024mochi1]. Seedance 1.0 [gao2025seedance] and Waver [zhang2025waver] publish closed-model recipes.

**The large-lab recipe** is curate, caption densely, pre-train, SFT, RLHF/DPO with multi-dimensional rewards, then distil for serving [gao2025seedance; chen2025skyreelsv2; longcat2025video; arkhipkin2025kandinsky5]. Our lane is a small SFT on outcome-labelled real ads, served through a distilled model. It has no preference or reward stage.

## 2. Fine-tuning practice: concrete numbers

| knob | source | value |
|---|---|---|
| LTX LoRA rank/alpha | ltx-trainer [lightricks2026ltxtrainer] | code default 64/64, "typical range 8–128", examples use 32/32 |
| LTX LoRA targets | ltx-trainer | default `to_k, to_q, to_v, to_out.0` (attention only) |
| LTX lr / batch / steps | ltx-trainer example | 1e-4 / 1 / 2000; "a few hundred steps before a long run" |
| LTX timestep sampling | ltx-trainer | `shifted_logit_normal` ("recommended for LTX-2") |
| LTX I2V | ltx-trainer | first_frame condition with p=0.5 (the other half trains T2V) |
| LTX trainer validation | ltx-trainer | dev model, 30 steps, video CFG 3.0, STG on block 28, rescale 0.7 |
| LTX scale at inference | LTX blog [lightricks2026communitylora] | `--lora-scale` "typically runs 0.8–1.2" |
| LTX throughput (other trainer) | SimpleTuner [simpletuner2026ltx2] | "~30 min for 200 steps on A100-80G"; full bf16 needs about 48 GB |
| Wan 2.2 14B LoRA | ai-toolkit [ostris2025aitoolkitwan22] | rank 32, lr 1e-4, "500 - 4000 is a good range" of steps, caption dropout 0.05, switch experts every 10 steps |
| Wan 2.2 experts | musubi-tuner [kohya2025musubi] | boundary 0.9 for I2V and 0.875 for T2V; I2V high-noise expert trains on t 900-1000, low-noise on 0-900 |
| small-data video LoRA | Cosmos [nvidia2026cosmoslora] | rank 32 on attention and FFN; 92 training videos |
| LTX-2 IC-LoRA | ID-LoRA [dahan2026idlora] | "~3K training pairs on a single GPU" |

**How our runs compare.** Our LTX runs use rank 32 on video attention for 600 steps on 70-240 clips. That is inside the defaults on rank and lr, but at the low end on steps: about 2.5-8.5 epochs at batch 1.

**LoRA vs full fine-tuning.** The vendor recommends LoRA. Full fine-tuning needs FSDP and produces checkpoints "tens of gigabytes in size" [lightricks2026ltxlorablog].

**Small data works for clean, single-axis contrasts:**
- Cinematic style was learned into Wan2.1 I2V-14B with cross-attention LoRA "within hours on a single GPU" [akarsu2025cinematicwan].
- Sparse, low-quality synthetic data beat photoreal data for adding camera controls (CVPR 2026) [cheng2025lessismore].
- In a controlled testbed, caption quality "significantly affects both model performance and training efficiency" [zheng2026movingalphabet].

**Data curation caveat.** Standard curation filters (watermark, OCR, aesthetic, motion) [paul2025viddatasets; zhang2025waver] flag text overlays and logos, which ads contain by design. Our screening must not let these filters select performers and non-performers unevenly.

**Trainers**
- ltx-trainer (official). It has no contrastive or negative objective and "no distillation-aware training mode" [ltx2issue175].
- diffusion-pipe: LTX 2.3 T2V since May 2026, plus held-out eval loss [russell2024diffusionpipe].
- SimpleTuner: LTX-2.3/2.5, both dev and distilled flavours [simpletuner2026ltx2]; slider LoRAs from positive and negative buckets [simpletuner2026sliderlora].
- musubi-tuner and ai-toolkit: Wan 2.2.
- finetrainers (diffusers) [hf2024finetrainers].

## 3. Using negatives: LoRA arithmetic, sliders, preference objectives

**Arithmetic (our D = P - a*N)**
- Task vectors can be negated and added. "Negating a task vector decreases performance on the target task, with little change in model behavior on control tasks" [ilharco2023taskarithmetic].
- Contrastive weight steering (ICLR 2026) does exactly our construction in LLMs: subtract the weights of two small fine-tunes with opposite labels. It "often generalizes further than activation steering" [fierro2025weightsteering].
- Naive LoRA addition is lossy:
  - Weight magnitudes govern composability, so normalize per layer [xu2026discolora].
  - Selecting Top-K elements per layer beats naive fusion [ouyang2025klora].
  - With LTX, stacking LoRAs is additive at runtime [lightricks2026communitylora]. So stacking P at +1 and N at -a should equal a merged-rank D, which is a sanity check worth running.

**Train the direction directly (sliders)**
- Concept Sliders learn one low-rank direction from contrasting examples [gandikota2023conceptsliders].
- Text Slider puts the direction in the text encoder, with "5x faster training than Concept Slider" [chiu2025textslider].
- TokenDial learns additive token directions in video DiTs [liu2026tokendial].
- SimpleTuner trains slider LoRAs from a positive and a negative bucket ("4–6 pairs is enough to start") and targets self-attention only [simpletuner2026sliderlora]. That maps directly onto performers vs non-performers.
- FreeSliders: training-free sliders need contrasting passes at inference [ezra2025freesliders]. Our reading is that this does not fit CFG=1 serving. Its finding that slider scale is non-linear and saturates does apply to choosing a.

**Preference and negative-aware objectives**
- Diffusion-DPO trains on winner/loser pairs; it used 851K pairs for SDXL [wallace2024diffusiondpo].
- DenseDPO shows whole-clip preferences confound with motion amount ("biases the annotators towards low-motion clips"). Structurally matched pairs fix this [wu2025densedpo].
- Cosmos-Framework ships offline DPO with a held-out preference objective as its validation metric [nvidia2026cosmosdpo].
- NPO trains a "negative" model and uses it through CFG [wang2025selfnpo]; that is our N LoRA, but it needs CFG.
- **DiffusionNFT** (ICLR 2026 Oral) contrasts positive and negative samples inside the flow-matching objective. It needs only clean samples and is "CFG-free": "up to 25x more efficient than FlowGRPO" [zheng2025diffusionnft]. Of all the work fetched, it is the closest fit to our constraints: real labelled clips, and no guidance at serving.
- Online RL (DanceGRPO, up to 181% gains) [xue2025dancegrpo] needs a reward on generated samples. Our critic (AUC 0.59) is too weak to optimize against safely (our inference).

**Motion vs appearance.** A single LoRA couples motion and appearance. MotionDirector's dual spatial/temporal paths separate them [zhao2023motiondirector]. Product identity is a reference-conditioning problem [liu2025phantom; jiang2026dualcast; dahan2026idlora], so it should stay out of the outcome LoRA.

## 4. Distilled, CFG-free serving

- **Guidance is folded into the weights.** Guided distillation trains a single model to match the CFG-combined output, then cuts steps [meng2023guideddistill]. Guidance-free training reaches CFG quality with one model [chen2025gft]. Under on-policy distillation, negative-branch information can be lost ("Negative Branch Asymmetry") [li2026rethinkingcfgopd]. So with CFG=1, negatives must enter through the training loss, which is our premise.
- **Dev-to-distilled transfer is lossy.**
  - LoRAs trained for long trajectories "can weaken their intended effects and degrade video quality" on few-step models [li2026dart].
  - CASA (not cited here; author list not confirmed on the fetched page) reports the same.
  - "When you train directly on a step distilled model, the distillation breaks down very quickly" [ostris2025zimageadapter].
  - Standard SFT of step-distilled models "would compromise their inherent few-step inference capability" [jiang2026dopsd].
  - The LTX community raised exactly our dev-to-distilled question (issue #175) [ltx2issue175].
- **Distillation as a stackable LoRA** is how vendors ship it: LTX distilled-LoRA 384/450, LightX2V rank-64 per expert, and LongLive-Plug's CFG and few-step LoRAs on "54 downstream models" [yang2026longliveplug].
- **Distillers.** rCM is the large-scale video distiller; it matches DMD2 with better diversity [zheng2025rcm]. The Self Forcing code base underlies the LightX2V Wan distills [huang2025selfforcing].

## 5. What transfers to our lane (LTX-2.3/2.5 and Wan 2.2 LoRAs, 100-1000 clips)

1. **Rule out a transfer null before calling round 1 a signal null.** We train on dev, but trainer validation samples use dev with CFG 3 and STG, while we serve the 8-step CFG=1 distilled model.
   - Score P/N/D/R on dev at full steps with CFG, and on distilled.
   - Sweep LoRA scale 0.5/0.8/1.0/1.2/1.5 with fixed seeds.
   - In two-stage pipelines, apply the LoRA to both stages [lightricks2026ltxloradocs].
   - If an effect shows only on dev, it is the DART problem. Then train on distilled (SimpleTuner `2.3-distilled`), use a de-distill adapter, or recalibrate.
2. **Add a model-internal gate next to the CLIP critic.** Measure held-out flow-matching loss (or DPO implicit reward) on brand-held-out performer vs non-performer clips [russell2024diffusionpipe; nvidia2026cosmosdpo]. If P lowers held-out performer loss more than non-performer loss, and R does not, the LoRA learned outcome-specific structure even if samples don't show it.
3. **Put negatives into training, not inference.** In order of effort:
   - (a) Merged D with per-layer magnitude normalization [xu2026discolora], checked against runtime stacking.
   - (b) A slider LoRA from performer and non-performer buckets [simpletuner2026sliderlora; gandikota2023conceptsliders].
   - (c) Offline Diffusion-DPO on the 74 within-brand pairs [wallace2024diffusiondpo; nvidia2026cosmosdpo].
   - (d) A DiffusionNFT-style negative-aware flow-matching loss on real clips [zheng2025diffusionnft].
   - For Wan 2.2, build every artifact per expert.
4. **Localize where any signal lives.**
   - Attention-only vs attention+FFN [nvidia2026cosmoslora].
   - Temporal vs spatial [zhao2023motiondirector].
   - On Wan: high-noise-only (composition/motion) vs low-noise-only (texture) LoRAs [kohya2025musubi].
5. **Budget and controls.** Sweep steps (600/1500/3000) with the R control at each step count; the community range is 500-4000. Match P and N on brand, product category, duration and motion amount [wu2025densedpo; zheng2026movingalphabet]. Use a vertical resolution bucket; the vendor default is landscape 960x544x49.
6. **Captions.** Use shot-language captions (camera, composition, pacing) [chen2025skyreelsv2]. Then the C arm's outcome tag is the only systematic caption difference, and CFG=1 serving loses nothing that captions could carry.

## Not opened / excluded

Excluded because the fetched page lacked the author list, so they cannot be cited under the rule:
- VideoDPO (2412.14167)
- Diffusion-NPO (2505.11245)
- CASA data-free LoRA transferability (2605.01929)
- Emergent few-shot VDMs (2506.07280)
- MotionEcho (2506.19348)
- VC4VG (2510.24134)
- PNAPO (2605.09433)
- Diffusion-APO (2605.07503)
- LoRACLR (2412.09622)
- Discriminator-free video DPO (2504.08542)
- PG-DPO (2511.19049)
- PU negative guidance (2610.19802)
