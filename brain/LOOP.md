# The loop: how Greenlight learns as a whole

Written by `bun brain/cli.ts cycle` at 2026-12-03 12:38 UTC (cycle 35 of today; first 11:22 UTC). Every number is read from disk or the live event feed in that cycle. The same as JSON: `RUNS/brain/state.json` or `GET /api/learn` (key `brain`). In full sentences: `bun brain/cli.ts explain`.

Greenlight makes an ad nobody ordered and then tries to sell it. That is six decisions. Every outcome moves one of them, and each decision says which signal it rests on today. No owner has seen an ad yet, so today the signals are stand-ins, labelled as such.

```
Keenable hunt -> dossier -> film agent + critics -> buyer page + CREEM -> events
      ^              ^            ^         ^                  |
      |              |            |         |                  v
   hunt.json    creative.json  LESSONS.md  dataset.json   brain cycle (every 15 min)
   who next     hook priors    craft rules LoRA clips     state.json + changes.jsonl

senses: Keenable Time Machine (prior) and Monitors (outcome), CREEM webhooks (reward), Verda GPUs (retrain)
```

| Decision | Policy now | Signal today | Evidence |
|---|---|---|---|
| Who to hunt | Thompson split over 15 segments, prior from the scout backtest (346 businesses). Over the Wall bar 7.5: chocolate 2 of 3, craft-brewery 1 of 2, florist 2 of 3, ceramics 2 of 4, design 1 of 3, bakery 4 of 8. Online brands 69% of the next hunt, local 31%. Businesses that already run ads go first. | critic score (stand-in for sales); prior: backtest | 58 dossiers, 34 ads critiqued, 0 real events |
| What to make | No creative choice in the finished films is clearly ahead yet: the director keeps trying every hook type, first shot, length and route. Plan stage (8 plans, judge scores): the lenses "the first second" and "the opposite of the category" are level at the top; "craft and material", "the customer's own words", "the offer and the moment" scored lower by more than the noise. The thumb judge stops most for "the first second". | critic score (stand-in for sales); plan stage: judge score (stand-in for sales) | 23 films with a storyboard and a score, 8 plans judged |
| How to make it | 12 rules from the critics (brain/LESSONS.md), 12 in a film agent's brief. Top faults: frozen (28 films), off look (21 films), weak first second (20 films). | critic score (stand-in for sales) | 400 must-fixes, 37 films |
| The models | gl-ltx-v2: judge 5.37 against 5.42 for the base model (noise 0.2): keep the base model as default. Next dataset: fidelity first. Next round trains on: critic-gated clips (brain) + blind judge floor. | critic score (stand-in for sales) | 20 held-out clips, 12 critic-cleared clips |
| Price and offer | EUR 99, EUR 79.20 if greenlit within 48 h. One price; a test is designed and not running. | designed (no data) | 0 real payments; sandbox: 3 paid of 3 checkouts |
| Money | Per finished ad: template USD 0.88 to USD 2.54, studio USD 8.71, against EUR 99. Spend is not the limit; quality is. | measured cost | 465 ledger rows, 774 GPU rows |

## What it learned today

- **Craft.** 400 must-fixes from 37 films, each given a root cause by Fable, became 12 rules: BL-01 product not real (19), BL-02 off look (21), BL-03 type over product (10), BL-04 crop soft (14), BL-05 weak first second (20), BL-06 end card (16), BL-07 wrong source (11), BL-08 frozen (28), BL-09 claim mismatch (7), BL-10 pacing (9), BL-11 audio (14), BL-12 unreadable type (10). Before and after: not measurable yet: the rules went into the film agent brief at 11:53 UTC; 7 film agents have read them since, and none of those films has a first-round critic score yet. A critic fix round moves the score by +0.66 on average (26 films).
- **The critics.** Studio critics on the first round, 14 films with both: truth and brand 6.69, the viewer's eye 6.38 (the eye is lower in 9 of 14). Truth and brand finds most: end_card 16, off_look 15, crop_soft 14, product_not_real 14; the eye: frozen 31, audio 31, end_card 12, product_not_real 12.
- **Studio against template.** First-round critic mean: template normal 6.75 (n 17), studio (film agent) 6.54 (n 14), template fast 6.36 (n 6); no option is ahead by more than the noise (template normal 6.75 against studio (film agent) 6.54, lead 0.21, noise 0.54): keep trying all of them. Different critics score the two kinds, so this is a reading, not a verdict.
- **Models.** gl-ltx-v2 trained on 23 of 58 clips (21.84 min on H200 141GB, USD 2.62). Blind judge on 20 held-out clips: 5.42 base, 5.37 LoRA, no difference beyond the judge's repeat noise. Product fidelity 5.45 -> 5.1, motion 5.65 -> 5.9. So the next dataset is gated on fidelity first, the same fault as the critics' most common must-fix.
- **Hunt.** Segment prior from the scout backtest (Keenable Time Machine as of 2025-12-03, 346 businesses, 33 were seen running Meta ads that started after that date, or expanding, by today (scout's label; a business that only rotated its creatives also counts), base rate 10%), shrunk to the pooled rate with the weight of 20 businesses ... Scout's per-business model: above the random average, inside what random picking reaches 1 time in 20, so brain uses the segment rates only.
- **Hunt, our own ads.** Online brands: 5 of 15 critiqued ads over the Wall bar; local: 7 of 19. Dossier signals against the first-round score: trigger no clear effect, quotes3 no clear effect, photos5 helps at the edge of the noise (0.82 against 0.8; 5 dossier signals were tested, so a hit this close to the noise may be chance; the films without are mostly cheap template-fast films, so the mode may be the cause), own_ads too little evidence, hunter80 no clear effect. Hunter's score against the critic: Spearman 0.02 (n 34).
- **Creative.** hook: no winner (quote 5 against product 4.9, lead 0.1, noise 2); first shot: no winner (i2v 5.8 against blockout 4.75, lead 1.05, noise 2.2); length: no winner (18-20 s 7.25 against 15-17 s 6.43, lead 0.82, noise 0.9); route: no winner (blockout-ltx 6.76 against 3d 6.61, lead 0.15, noise 1.2). A winner needs a lead larger than twice the standard error.
- **Plan judges.** Plan stage, 8 plans of five concepts, each scored by three judges (owner, thumb, truth; sum of 30): the first second 22.38 and the opposite of the category 22.38 are level (no gap larger than the noise); craft and material 19.06, the customer's own words 18.44, the offer and the moment 17.81 are behind the top one by more than the noise. Highest sum per plan: the first second 3, the opposite of the category 3, craft and material 1. Chosen by the creative director (8 decided): the first second 3, the opposite of the category 3, craft and material 1, the offer and the moment 1.
- **The thumb judge.** The thumb judge (does a viewer stop in the first second), 8 plans: the first second leads (8.19 against 7.5 for the opposite of the category over 8 plans; the lead 0.69 is larger than the noise 0.53). Its first pick per plan: the first second 6, the opposite of the category 2. The owner judge puts first: the opposite of the category 4, craft and material 3, the first second 1; the truth judge: the opposite of the category 5, the first second 2, craft and material 1.
- **Do the judges agree.** The three judges put the same concept first in 0 of 8 plans. Of 8 decisions, 7 took the highest sum; the choice was the first pick of the owner judge in 5, of the thumb judge in 4, of the truth judge in 4.
- **Notes from the plans.** The creative directors left 5 notes for brain in PLAN.md; 4 of them say a generated, redrawn or invented product or place lost points with the judges, which is the same fault as craft rule BL-01 and as the fidelity drop of the first LoRA.
- **Money.** template fast USD 0.88 per ad (1 of 6 over the Wall bar); template normal USD 2.54 per ad (10 of 17 over the Wall bar); studio (film agent) USD 8.71 per ad (1 of 14 over the Wall bar). Tokens at list price, the runs are on seats.

## Its senses: the sponsors' products

| Sponsor | Sense | Used for | Today | Signal |
|---|---|---|---|---|
| Keenable | Time Machine (search as of a past date) + Meta Ad Library read through fetch | the hunt prior: which kind of business started paying for ads in the year after | 346 businesses as of 2025-12-03; 18 run Meta ads today that all started after that date (9 with video; scout's label, a creative rotation also counts), 33 with those ads or an expansion | backtest |
| Keenable | Monitors, dated search and the Ad Library after an ad was shown | the outcome CREEM cannot see: did the business start video ads, did our film or its idea appear in their Ad Library or channels, did the site change | 2 monitors live (lapland-local-news, helsinki-food-news, news feeds, not watching any business we made an ad for), 2 results so far, 0 outcome lines in RUNS/scout/outcomes.jsonl (the file brain reads when scout writes one). No ... | designed (no data) |
| CREEM | webhooks into the event feed (web /api/events) | the reward: checkout started, paid, discount used, refund | real: 0 checkouts, 0 paid, 0 refunds. Sandbox (our own runs, test card): 9 checkout starts (3 businesses), 3 paid, 0 refunds. Sandbox events never move a policy | test sales (our own sandbox events) |
| Verda | GPUs for the retrain and the judge clips | the model stage: a LoRA round is trained and judged against the base model | round1: 26 clips, 1000 steps, 47.1 min on H200 141GB (USD 5.64); blind judge 5.51 base -> 5.46 LoRA: no difference beyond the judge's repeat noise | judge score (stand-in for sales) |

## Changes of mind today

35 cycles since 11:22 UTC; 171 lines in changes.jsonl, 140 after the first cycle (which only records the starting beliefs). The last ones (`bun brain/cli.ts changes` for all, with before and after):

- 12:28 UTC **models**: 12 critic-cleared LTX clips ready for the next round, 12 rejected Why: +2 critiques (ryechocolates r1 8, ryechocolates r2 8.14); +1 learn results (round2); +1 ltx clips (now 12)
- 12:28 UTC **models**: Wan LoRA gl-wan-v1: evaluated, 15 of 108 clips selected by the same judge, judge 3.9 -> 3.89 Why: +1 learn results (round2)
- 12:28 UTC **models**: LoRA round2: no difference beyond the judge's repeat noise (blind judge 5.42 base, 5.37 LoRA, 5.65 random control) Why: +1 learn results (round2)
- 12:28 UTC **price**: sandbox only: 3 businesses paid with a test card after 3 started a checkout (our own runs, proves the plumbing, says nothing about price) Why: +25 events test (now 148)
- 12:28 UTC **money**: studio (film agent): about USD 8.71 per finished ad (37 ads; tokens at list price, the runs are on seats), 11% of the EUR 78.88 net price if EUR 1 = USD 1 Why: +6 ledger rows (now 465); +47 gpu rows (now 692); +2 critiques (ryechocolates r1 8, ryechocolates r2 8.14)
- 12:37 UTC **hunt**: 5 or more clean product or place photos: helps at the edge of the noise (0.82 against 0.8; one of 5 dossier signals tested, so one such hit is expected by chance) (+0.82 on the first-round score, 29 ... Why: no new evidence in this stage's inputs: the rule or its reader changed in brain/ code
- 12:37 UTC **hunt**: 5 or more clean product or place photos: helps at the edge of the noise (0.82 against 0.8; 5 dossier signals were tested, so a hit this close to the noise may be chance; the films without are mostly ... Why: no new evidence in this stage's inputs: the rule or its reader changed in brain/ code

## What is real and what is a stand-in

- Real sales: 0 real events, 0 real payments. Nothing has been sent to any business, so no owner has seen an ad.
- Test sales: 160 events from our own sandbox runs (test card). They prove the plumbing and never move a policy.
- Critic score is the stand-in for sales in hunt, creative, craft and the next LoRA dataset; the blind judge score is the stand-in in LoRA round 1.
- Judge score in the plan stage: 8 plans, each scored by three judge agents (owner, thumb, truth). The "owner" judge is an agent sitting in the owner seat, never the real owner; no owner has seen a plan or an ad.
- Backtest: the hunt prior per segment comes from the scout lane (346 businesses as of 2025-12-03 on Keenable Time Machine, outcome read today). It is real history of other businesses, not our sales.
- Designed, no data: the price (one price, experiment designed, not running), the rule that businesses already running ads go first (one seller's self-reported figures), and the Keenable outcome check after an owner has seen an ad.
- Stand-in for the buyer in craft: revision notes and critic files are our own agents' judgement, never an owner's.

## Where each lane reads it

| File | Reader | What for |
|---|---|---|
| `RUNS/brain/hunt.json` | hunter, scout | segment shares, film_next (runs-ads first), hunt_next, online brand against local, the backtest prior |
| `RUNS/brain/creative.json` | director | hook priors; first shot, length and route tables |
| `brain/LESSONS.md`, `brain/LESSONS.brief.md` | studio film agents | the craft rules (BL-nn); the brief is the short form for a prompt |
| `RUNS/brain/dataset.json` | ltx-train, ltx-serve | next round's score source, which model should be the default, the dataset gate, critic-cleared clips |
| `RUNS/brain/offers.json` | web, creem | the offers and the price test design (not running) |
| `RUNS/brain/money.json` | pipeline, demo | cost per finished ad and per wall-ready ad, per way of making it |
| `GET /api/learn` -> `brain` (x-gl-key) | any agent with the web key | the whole state, the last 25 changes, who is next |
