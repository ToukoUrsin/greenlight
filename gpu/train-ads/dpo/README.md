# Preference optimisation of LTX-2.3 on real ad outcomes (ads-train lane)

No language model decides anything here: the only label is the ad's real outcome (Meta Ad Library run time 30+ days against
stopped within 7; TikTok views against the same account's median), from RUNS/learn/ads-round2/signal.jsonl.

## DPO (run `dpo`): Diffusion-DPO (Wallace et al. 2023) on the flow-matching loss
- Pair = (winner performer clip, loser non-performer clip). 450 of 600 scheduled pairs inside one brand (67 brands with both kinds,
  661 such pairs, round-robin over brands), 150 across brands within the same source and segment. Held-out brands never (make_pairs.py).
- One shared timestep, one shared noise (same tokens, prefix for the shorter clip) and one shared first-frame decision per pair;
  each clip its own caption. First-frame conditioning tokens are excluded from every loss (official loss mask).
- d_w = loss_theta(x_w) - loss_ref(x_w), d_l likewise, ref = frozen base (PEFT adapter disabled, no grad);
  loss = -log sigmoid(-beta (d_w - d_l)) + sft * (beta/2) * loss_theta(x_w)   (sft = 0.25: supervised term on the winner, scaled to
  the DPO gradient so it is not 1/1000 of it).
- beta constant, chosen by a 25-step sweep (1000, 3000, 10000) with a rule fixed beforehand: median |beta * margin| in the second
  half closest to 0.5 (RESEARCH.md 3a: 0.5-2 after 100-200 steps). Stop rule: checkpoints every 50 steps; the delivered weights are
  the latest checkpoint whose 50-step mean d_w <= 0 (winner fit not worse than base) - see run.json stop_rule.
- Recipe from gpu/train-ads/config.ts: rank 32 on video attention (attn1/attn2 q,k,v,out), lr 1e-4 AdamW linear decay, grad clip 1,
  gradient checkpointing on, bf16 autocast. Model loading, LoRA, optimizer: the official ltx-trainer (FlexibleStrategy).
  make_input() reproduces the trainer's process_modality bit for bit (test_equiv.py: all tensors equal).

## KTO (run `kto`): Diffusion-KTO (Li et al. 2024) over all 1,044 usable training clips
- d = loss_theta - loss_ref per clip, h = -beta d, z = running mean of h (EMA 0.98), loss = 1 - sigmoid(w (h - z)), w = +1 performer,
  -1 non-performer; label-balanced, brand-spread sampling; same beta as DPO.

## Held-out test (dpo_eval.py)
For each held-out clip (102 clips, 40 brands in no training set): delta = loss_base - loss_lora over K=3 fixed draws per clip.
AUC performer vs non-performer, 90% bootstrap interval over brands. (gpu/train-ads/pref/eval_pref.py by another child does the same
with a 95% interval; its runs can take these weights too.)

## Results (2026-12-03, arctic-ads5, 1x B200)
- dpo: beta 10000 (sweep: median |beta m| 0.11 / 0.29 / 0.81 for 1000 / 3000 / 10000), 450 pair steps, 3.64 s/step, 27 min, 57.6 GB.
  Implied accuracy on training pairs ~0.6 throughout (first fifth 0.60, last fifth 0.58): no rise. d_w and d_l both fall
  (the LoRA fits both kinds better than the base, d_w -2.2e-3, d_l about -1.9e-3 at the end), DPO loss heavy-tailed (single draws).
  Stop rule: 50-step mean d_w <= 0 in every window, final step kept.
  Held-out (102 clips, 40 brands, K=3): AUC 0.513 (90% 0.435-0.586); S for comparison 0.527 (0.455-0.607). Null result.
- kto: beta 10000, 600 steps, 2.37 s/step. Degenerate: the running reference point z drifted to -15.7 and d went up for BOTH
  labels (performers +1.2e-3, non-performers +1.7e-3 in the last 100 steps): the LoRA fits training clips worse than the base
  (violates the stop rule). Held-out: AUC 0.530 (0.422-0.641), mean delta -1.4e-3 for both labels (worse than base). Do not ship.

## Files
make_pairs.py, make_kto.py (box) -> RUNS/learn/ads-round2/dpo/. On the GPU machine: run_all.sh (preprocess, sweep, DPO, plot, eval),
chain_kto.sh + run_kto.sh (KTO), dpo_train.py, kto_train.py, dpo_common.py, dpo_eval.py, plot_dpo.py, plot_kto.py. Box: collect.sh, bring_up.sh.
