# learn: the loop that makes the next ad better than the last

Greenlight makes an ad for a business before the business asks, then sells it. This folder is the part that learns from what happened next.

## The loop in plain words

1. **Ads go out.** (Not today: reach-outs are drafted and shown, never sent.) Every ad page records what the owner does: opens it, plays it, watches it to the end, pays for it. These are `GLEvent`s (contracts/types.ts), kept by the web app.
2. **The bandit decides where to hunt next** (`bandit.ts`). Each segment (coffee roastery, florist, ceramics...) and each hook type (how the ad opens) is an arm. For every arm we keep a belief about three rates: opened if sent, watched through if opened, paid if watched. Thompson sampling draws from those beliefs 20,000 times and gives each arm the share of draws it won, with a 5% floor so no arm is ever written off. The result is `RUNS/learn/arms.json`: the hunter splits the next hunt by it.
3. **The video model is retrained on the clips that worked** (`select.ts`, `round.ts`). The clips of ads that were watched through or paid for become the training set of a LoRA for LTX, trained with the official Lightricks trainer on our own GPUs in 30 to 45 minutes. A paid ad counts three times.
4. **The new LoRA is tested before it serves** (`report.ts`). Product photos the training never saw, fixed seeds, old model next to new model, the same blind judge on both, a side-by-side video anyone can watch. Then the LoRA is copied to the serving machines as `gl-ltx-v<n>`.

One command runs a round: `bun learn/round.ts all --round round2` (stand-in score) or `... --score events` (real outcomes).

## Honest status today (3 Dec 2026)

**Stopped at 12:10 UTC by the director (SPEC.md, note of 14:10 EET).** Touko: the fine-tune should learn from how real ads performed, "not with some llm judge". The judge-picked rounds below are finished and will not be continued; the fine-tune that goes on is `gpu/train-ads` (`RUNS/learn/ads-round1/`, `status/ads-train.md`). What stays in use from this folder: the bandit (`bandit.ts`), the real-events selection (`select.ts --score events`), the fixed benchmark and the report. The numbers of rounds 1 and 2 describe `gl-ltx-v1` and `gl-ltx-v2` only (`RUNS/learn/direction.json`).

**No ad has been sold, and none has been sent.** Today every reach-out is drafted and shown, never sent, so no owner has opened, watched or paid for anything. The loop below is real machinery that ran on real GPUs; the signal it is built for does not exist yet. Everything is named accordingly (`score_source: "judge-standin"`).

- Round 1 is a **real fine-tune** (two H200s, the official Lightricks trainer, real checkpoints) on a **stand-in score**: a blind Claude vision judge looks at 6 frames of each candidate clip next to the real product photo and scores product fidelity, plausible motion and "looks like a paid ad", 0 to 10 each. The judge prompt was fixed before training and was not changed after we saw the result.
- **Round 1 result: no measurable improvement.** On 24 held-out inputs the judge gave the base model 5.51, the LoRA 5.46 and the random-clip control 5.53 (of 10); the judge's own repeat noise is 0.28 per clip. Fidelity went down 0.5, motion up 0.34. The LoRA is published as `gl-ltx-v1` to show the loop end to end, not because it is better, and it is not the factory default.
- Run B of every round is a **control**: the same recipe on clips picked at random. Without it "we train on what scores" would be a claim; with it, it is a measurement. In round 1 the control did as well as the selected clips.
- **The LoRA serves.** `gl-ltx-v1` renders through the same path every ad shot takes (`factory/shots.ts --lora gl-ltx-v1` on arctic-ltx1, 5 to 6 GPU seconds a shot); base and LoRA pairs on the same photo and seed are in `RUNS/learn/round1/serve/`.
- Round 2 ran as **one command** from candidates through training (11:37 to 12:08 UTC), on photos of 29 real businesses the hunter found, measured on the same held-out inputs and seeds as round 1. Its evaluation was cut when the two training machines were handed to LTX-2.5 serving (22 and 20 of 24 LoRA clips done); it was finished by hand over the 20 inputs every version has. **Result: no gain again** (5.37 against 5.42 for the base model, difference -0.05, standard error 0.22; the random control scored 5.65). Not published, not served. `RUNS/learn/round2/README.md` is written from the numbers.
- The swap to real outcomes is one flag: `--score judge` becomes `--score events`. `select.ts` then reads opens, watch-throughs and payments from the web app instead of `scores.jsonl`; the rest of the round is the same code. Run today it stops at the selection step and says why: zero real events.
- The base model is **LTX-2.3** (22B). LTX-2.5 was gated when the round started; the same code retrains on 2.5 by changing the checkpoint paths in `round.ts` (`BASE`).
- **The bandit has nothing to learn from yet, and says so.** An ad is a trial only when its owner really got it. Ads made and reach-outs drafted are counted per segment but are not trials, so every arm is at its prior and `arms.json` splits the next hunt evenly. Our own test clicks and sandbox payments never reach `arms.json` (`--include-test` writes a dry run to `arms.test.json`).
- The full measured results, with the videos and loss curves, are in `RUNS/learn/round1/README.md` and `RUNS/learn/round2/README.md` (written by `report.ts` from the numbers, not by hand).

## Commands

```bash
cd /home/ubuntu/work/arctichack
P="hsec exec --only CLAUDE_GATEWAY_KEY -- claude-gateway"    # Claude through the Claude gateway (candidates, judge, eval)

# a whole round on the stand-in score, one command (round 2 as it ran today: 29 real businesses, 58 clips, 400 steps). STOPPED by the director at 12:10 UTC: do not start another
$P bun learn/round.ts all --round round2 --eval-from round1 --per-biz 1 --max-photos 32 --motions 2 --steps 400
#   --eval-from round1   measure on round 1's held-out inputs and seeds (one benchmark for every round); no held-out business trains
#   --exclude slug,slug  businesses that must not train the model

# the same round, step by step
$P bun learn/round.ts candidates --round round1     # photos -> prompts -> jobs.jsonl, eval_jobs.jsonl (held-out photos)
   bun learn/round.ts generate   --round round1     # candidate clips on arctic-ft1 and arctic-ft2
$P bun learn/round.ts judge      --round round1     # scores.jsonl
   bun learn/round.ts select     --round round1     # selection_a.json (by score, with floors) and selection_b.json (random control)
   bun learn/round.ts eval0      --round round1     # held-out clips with the base model
   bun learn/round.ts train      --round round1 --steps 1000    # run A on ft1, run B on ft2, in parallel
$P bun learn/round.ts eval       --round round1     # held-out clips with each LoRA, blind judge, videos, README, results.json
   bun learn/round.ts publish    --round round1     # runs/a/lora.safetensors -> /workspace/loras/gl-ltx-v1.safetensors on the serving machines
   bun learn/round.ts serve      --round round1     # 3 benchmark inputs through factory/shots.ts with and without the LoRA
   bun learn/round.ts summary    --round round1     # RUNS/learn/summary.json and POST <web>/api/learn
$P bun learn/round.ts eval --round round1 --runs a --tag s05 --lora-strength 0.5    # a variant of a trained LoRA on the same benchmark

# a round on real outcomes: one flag (stops at select today: no real events)
$P bun learn/round.ts all --round round3 --score events
$P bun learn/round.ts all --round round3 --score events --include-test   # dry run on our own test events; never published
$P bun learn/round.ts all --round round3 --score brain                   # the brain lane's critic-gated clips (RUNS/brain/dataset.json)

# the bandit
bun learn/bandit.ts                  # real events only, from <web>/api/events -> RUNS/learn/arms.json
bun learn/bandit.ts --include-test   # dry run on test events -> RUNS/learn/arms.test.json
bun learn/bandit.ts --events events.jsonl --post
```

## Files

| file | what it does |
|---|---|
| `candidates.ts` | Claude vision describes each product photo and writes one prompt per motion type (push-in, orbit, light sweep, small life motion). Every 5th photo is held out; the evaluation set is frozen once training starts. |
| `judge.ts` | The stand-in score. 6 frames + the reference photo to Claude (Claude gateway), strict JSON: fidelity, motion, ad, one-line reasons. Never sees which model made the clip. |
| `select.ts` | Picks the training set. `--score judge`: clips over the floor (fidelity 6, motion 5, ad 4, total 6), best first, at most 3 per photo. `--score events`: clips of ads watched through or paid (paid = the CREEM `paid` event; a paid ad counts three times). `--score brain`: the brain lane's critic-gated list. `--score random`: the control. |
| `round.ts` | The driver. Runs the steps on the Verda machines over ssh and tmux, records time and cost in `timings.json` and one row per GPU job in `RUNS/gpu/usage.jsonl`. |
| `report.ts` | Evidence: `results.json`, `compare_v0_vN.mp4`, `grid_v0_vN.mp4`, `loss.png`, the round README, and `RUNS/learn/summary.json`: flat fields for the demo film (`train_minutes`, `clips`, `lora`, `headline`, `demo` with the clips to cut) and `models[].rounds[]` in one shape for every model family (the Wan and ads fine-tunes are merged in). |
| `bandit.ts` | Thompson sampling over segments (and hook types once storyboards carry `hook_type`), three-step Beta funnel, seeded so the same events give the same split. `sent` means the owner really got the ad. |
| `lib.ts` | Paths, ssh, rsync, the Claude call. |

The trainer side (what runs on the GPU machines) is in `gpu/train-ltx/`.

## What is weak

- The judge is not a buyer. It rewards what Claude thinks an ad looks like. Until real events arrive the loop is proven as machinery, not as a way to sell more.
- Round 1 trains the model on its own outputs, filtered. That can sharpen habits the judge likes; it cannot add knowledge the model does not have (for example correct small label text).
- 24 evaluation clips, one judge call each. We print the judge's own repeat noise next to the result so a small difference is not read as a win.
- Hook arms exist since 12:26 UTC: the director lane writes `hook_type` into storyboards, and `bandit.ts` keys the hook arms by it (place, price, product, proof, quote). All five are at their prior (20 % each): no trial yet. The kind of the first overlay is still reported apart as `overlay_kinds`, named as the stand-in it is.
- The real-events round has never trained, because nothing has been sent to an owner. The path runs (benchmark, selection, the stop) and a dry run on test events exercises the rest.
