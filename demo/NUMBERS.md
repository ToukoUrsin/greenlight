# Every number in the film and the pitch

No number is typed by hand. `bun demo/numbers.ts` reads the run data and writes `demo/numbers.json`; `bun demo/film/build.ts --strict` exits 1 while a number the film shows is still null, and `bash demo/film/render.sh delivery` refuses to render then. Print the current values: `bun demo/numbers.ts` (add `--verda` for the per-machine table).

A number measured some other way goes in `demo/numbers.override.json` as `{"TOKEN": {"value": "...", "source": "the command or file"}}`. No source, no override.

| Token | Where it shows | Comes from |
|---|---|---|
| ADS_MADE | pitch; the main film (`demo/film2`) | Director's definition (SPEC 13:20 EET): finished films that passed their critics = distinct slugs in `RUNS/films/done.jsonl` plus the studio lane's five (creem, keenable, boat, verda, kaffaroastery), each with a final.mp4 on disk. Four of the five are the sponsor ads. |
| FILMS_PASSED | pitch | `RUNS/films/done.jsonl`, distinct slugs only: films for real businesses that passed two critics |
| BEST_FILM, BEST_FILM_SCORE | the film opens with it at 15:30 EET (director) | `RUNS/films/done.jsonl`: highest mean of the two critic scores |
| WALL_TILES | fallback film: wall 0:54, close 1:51 | `RUNS/demo/footage/wall.marks.json` → `count`: the tiles of the grid the fallback film shows (`bun demo/film/prep.ts wall --studio`: studio finals only, no sponsors, no hunter-flagged business, no `wall.exclude`). The counter and the picture cannot disagree. Labelled "films finished today", not "passed". |
| WALL_FILMS | for `demo/film2` | count of `RUNS/biz/*/final.mp4` without sponsors, `_test`, stand-ins and `wall.exclude`. Finished files of any route. |
| REACHOUTS | pitch | count of `RUNS/biz/*/reachout.md` (written, shown, never sent) |
| FARM_CORES, FARM_JOBS, FARM_MACHINES | pitch (Verda), `demo/film2` | `status/farm.md` ("N farm cores"), `RUNS/farm/jobs.jsonl` rows with code 0 and their distinct machines |
| FEATURED_CALLS, CALLS_BY_TYPE | pitch, `demo/film2` | `RUNS/biz/<featured>/keenable_log.json` entries + `deep/keenable_log.jsonl` lines, and the same counted by endpoint |
| FEATURED_COST | pitch note | `RUNS/ledger.jsonl`: sum of cost_usd (else list_price_usd) over the featured slug's rows, stage total left out. Every run and revision today, tokens at list price. |
| ADS_CLIPS, ADS_USABLE, ADS_BRANDS, ADS_PERF, ADS_NONPERF, ADS_PERF_DAYS, ADS_NONPERF_DAYS | learn 1:28 | `RUNS/learn/ads-round1/counts.json` (thread "Fine-tune on ads that perform", status/ads-train.md): shots cut from real video ads in the Meta Ad Library, what was left after screening, and the two labels by a rule fixed beforehand (shown 30 days or more / stopped within 7 days) |
| ADS_TRAIN_P, ADS_TRAIN_MIN, ADS_TRAIN_COST | learn 1:38 | `RUNS/learn/ads-round1/round.json` → `runs.p` (`clips`, `train_s`, `gpu_usd`): LoRA P, trained on shots from ads that ran long |
| ADS_EVAL_N, ADS_GATE_LINE | learn 1:38 | `RUNS/learn/ads-round1/gate.json`: `base.n`, and `winner` turned into words (null → "no gain beyond the noise yet."). The gate is a critic fitted on the real ad outcomes plus fidelity and motion, no language model. It changes by itself when a later candidate passes. |
| BACKTEST_N, BACKTEST_STARTED | pitch | `RUNS/scout/backtest.json`: `gate.n` and the sum of `per_city[].started_ads` |
| HUNT_BUSINESSES | hunt 0:19, close 1:51 | `RUNS/hunter/candidates.jsonl`, distinct businesses |
| DOSSIERS | hunt 0:19 | count of `RUNS/biz/*/dossier.json`, stand-ins excluded |
| REVIEWS_READ | hunt 0:25 | sum of `dossier.reviews.length` |
| KEENABLE_CALLS | close 1:52 | sum of `dossier.keenable.calls` |
| HISTORY_FROM_YEAR | hunt 0:27 | earliest `history[].as_of` in the featured dossier (Keenable Time Machine); featured slug = `demo/capture/shots.json` → `slug` |
| COMP_AD_DAYS | hunt 0:30 | largest `competitor_ads[].days_running` in the featured dossier (Meta Ad Library) |
| EVIDENCE_LINKS | factory 0:34 | `storyboard.why.length` of the featured ad |
| BLOCKOUT_RENDER_S | factory 0:38 | `RUNS/gpu/usage.jsonl`, median seconds of blockout renders |
| LTX_SHOT_S | factory 0:42 | `RUNS/gpu/usage.jsonl`, median seconds of LTX shots |
| CRITIC_SCORE | factory 0:47 | `RUNS/demo/data/<featured>.critique.json` → `score`: the critic's verdict on the first cut of the featured ad (a copy of `RUNS/biz/<featured>/critique.json` taken at 11:20 UTC, so a later pipeline run cannot change what the film quotes) |
| CANDS, CANDS_PASSED, CANDS_SELECTED | not in the film any more (judge-picked rounds, stopped 14:10 EET) | `RUNS/learn/round1/selection_a.json` (`candidates`, `passed_floor`, `selected`) |
| GPU_COUNT, FT_GPUS, GEN_GPUS | learn 1:37, close 1:52 | `RUNS/gpu/machines.json` (count, by role) |
| GPU_RATE_PER_H | learn 1:37, pitch, VERDA.md | `RUNS/gpu/machines.json`: sum of usd_per_h |
| GPU_RENTED_USD | VERDA.md | `RUNS/gpu/machines.json`: sum of (now - started_at) x usd_per_h when numbers.ts ran. Not read from the Verda bill. |
| LORA_TRAIN_MIN, LORA_COST | pitch, VERDA.md (judge-picked round 1) | `RUNS/learn/summary.json` → `models[ltx].rounds[0]` (`minutes`, `train_cost_usd`) |
| JUDGE_BEFORE, JUDGE_AFTER, EVAL_N | pitch, VERDA.md | same round: `judge_before`, `judge_after`, `n_eval`. The two means are not distinguishable (status/ltx-train.md); the film says "Not better yet." |
| PAIR_V0, PAIR_V1 | not in the film any more | the judge's score of the one clip pair the film shows: `RUNS/learn/round1/eval/scores_v0.jsonl` and `scores_a.jsonl`, clip named in `RUNS/demo/footage/lora-v0.marks.json` |
| GPU_HOURS, GPU_COST, GPU_JOBS | close 1:51 | `RUNS/gpu/usage.jsonl`: rows, sum of job seconds, sum of job usd. Job time, not rented time. |
| STUDIO_FILMS | close 1:52 | `RUNS/ledger.jsonl`: distinct slugs with lane studio, stage film |
| WEBHOOK_MS | sale 1:19 ("unlocked in") | `RUNS/demo/footage/phone.marks.json`: `paid_at - back`, measured inside the capture (re-recorded 12:03 UTC on the one-price page) |
| WEB_URL | end card | `RUNS/env/web_url` |
| COST_PER_AD, MIN_PER_AD | pitch only, not in the film | `bun pipeline/gl.ts stats --json` (`cost_per_ad_real_usd_mean`, `minutes_per_ad_real_median`). They moved too much during the day to put on screen. |
| LORA_CLIPS | pitch, VERDA.md | `RUNS/learn/round1/timings.json` → `train_a.clips` |

Fixed, not measured: the price, EUR 99, and EUR 79.20 within 48 h (set in SPEC.md, charged by the CREEM product and its discount code).

Values at 12:29 UTC (they move all day; `bun demo/numbers.ts` prints the current ones): 15 films passed their critics (10 in done.jsonl plus the studio five; best by critics: kakkugalleria, 6.9), 22 studio films on the film's wall, 39 finished final.mp4 for real businesses of any route, 36 films started by film agents, 28 reach-outs written and none sent, 250 businesses found, 62 dossiers, 255 reviews read, 1304 Keenable calls in the dossiers (159 for Kaffa with deep research: search 90, time machine 48, fetch 21), backtest 346 businesses of which 18 started ads, 8 GPUs at $45.92/h together, 691 GPU jobs, 7.1 GPU-hours and $39.25 of job time, about $108 rented so far (start times x rates), farm 164 cores and 4962 jobs on 7 machines, LTX shot 11.6 s, blockout render 21.4 s, ads fine-tune: 2844 shots, 507 usable from 160 brands, 417 / 90 by label, LoRA P on 70 shots in 15 min for $2.81, "no gain beyond the noise yet" on 24 held-out shots; judge-picked round 1 (stopped): 47.1 min, $5.64, 5.51 before and 5.46 after; critic score of the first Kaffa cut 6.6, page unlocked 56 ms after the buyer landed back (capture of 12:03 UTC). Pitch only: $15.94 and 24.2 minutes per ad from the pipeline ledger (they were $3.82 and 13.7 at 11:27 UTC, which is why the film does not show them); Kaffa with every run and revision: $80.08 at list price. Nothing the film shows is unmeasured.

Known gaps
- GPU_HOURS and GPU_COST are job time. GPU_RENTED_USD estimates the rental from start times; the real bill is Verda's.
- STUDIO_FILMS counts slugs a film agent started on; it does not check that each one finished.
- WALL_TILES is a snapshot: it is the grid as it was cut. Films finished after the last `prep.ts wall --studio` are not in the fallback film. ADS_MADE grows as `done.jsonl` grows.
- ADS_MADE counts the four sponsor ads (they are in the studio lane's five). FILMS_PASSED is the count without them and without Kaffa.
- FEATURED_COST is every run and revision of the featured business, not the cost of one pass.
- WEBHOOK_MS is the time from landing back on the preview page to the page showing paid, inside the recording. It is not a webhook latency; the film words it as "unlocked in".
- The pair in the learning scene (PAIR_V0, PAIR_V1) is one of 24; it was picked because both clips are clean and its difference (+0.3) is small like the mean. The mean, shown beside it, is the result.
