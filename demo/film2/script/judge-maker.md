# Judge: line producer and fact checker (seat "maker")

Checked against RUNS at 11:50 to 11:56 UTC, 3 Dec 2026. Question from this seat: can five scene builders and a sound designer make this in 45 minutes from files that exist now, and is every number measured.

## Facts on disk that change the drafts
- **No five strategists anywhere for the featured slugs.** RUNS/biz/{kaiuku,kaffaroastery,leipomovayrynen}/plan/ does not exist. director/concepts.json has **3** concepts and judges.json has **3** entries for all three slugs. plan/ exists only for ettrumforsmycken, havu, kirjalanpaahtimo, mnop, monicabakka, rimitagreen, ryechocolates, soilofbeauty. "Five strategists pitched" over Kaiuku or Kaffa cards is false today.
- **The Kaiuku blockout is missing.** MAKING.md cites "prep kiln/kilnB-s42.mp4", but no kilnB* or blockout file is under RUNS/biz/kaiuku, RUNS/films/prep or RUNS/studio. Only the LTX result exists (studio/film/public/kiln.mp4). The Kaiuku "grey kiln wipes into the real kiln" moment cannot be built from disk. **Kaffa's pair exists**: RUNS/demo/footage/blockout-1..3.mp4, RUNS/review/studio/kaffaroastery/ (ltxA/B, hero_pair, r1 to r4 sheets), studio/shots/.
- Keenable counts: kaiuku deep log 126 lines (true), kaffaroastery deep log 138 lines (true), leipomovayrynen 171. Note that the first-pass keenable_log.json is a separate file, so "159" (draft 2) has to be computed from both logs by numbers.ts, not typed in.
- Kaffa critic score 6.57 in kaffaroastery/critique.json (so 6.6 is fine if rounded by code). There is **no RUNS/biz/kaiuku/critique.json**; Kaiuku critic files are studio/review/critic-1-A.md and -B.md.
- Reach-outs: reachout.md and sales/draft-1..4.md exist for kaiuku, kaffaroastery and leipomovayrynen.
- CREEM sandbox events: RUNS/creem/events/evt_*.json exist. Phone captures exist for Kaffa (RUNS/review/web/preview-phone-full-kaffa-live.png, RUNS/review/demo/capture-phone.jpg), but none for Kaiuku. A /v/kaiuku capture has to be made, and the one-price page is not verified live.
- Kaffa presenter: RUNS/biz/kaffaroastery/presenter/out/draft1..3.mp4 exist (drafts, not a final).
- numbers.json (11:49 UTC): COST_PER_AD = **$10.00**, ADS_MADE 27, STUDIO_FILMS 24, KEENABLE_CALLS 1255, HISTORY_FROM_YEAR 2016, COMP_AD_DAYS 279, EVIDENCE_LINKS 16. **$6.35 is not in numbers.json.** **164 cores is not a token**, and status/farm.md has no "164" line I could find. Both need a FARM_CORES and per-film cost token before anyone says them.
- RUNS/films/done.jsonl does not exist. The wall has to come from RUNS/biz/*/studio/out/final.mp4 (25 on disk, including creem, keenable and verda, which are sponsor stand-ins and must be excluded).
- RUNS/demo2/ and RUNS/review/demo2/ do not exist yet.

## Scores

### Draft 1 (shock first, Kaiuku): 6/10
- Best moment: s1, the hard cut to black at 0:11, then "Nobody asked for this ad. / Nobody made it by hand. / The studio it is for has not seen it." over the dim hare. It is cheap to build and certain to land.
- False or unbuildable: s3 "Five concept cards" from concepts.json, but the file holds 3. JAW DROP 2 rests on the Kaiuku kiln blockout, which is not on disk. Re-rendering the blockout plus LTX is not a 45-minute job. "164 cores, 6 machines" is not measured as a token. Critic rounds and scores are "not yet read" (the draft admits this). The phone capture for /v/kaiuku has to be made new. The s2 Kaffa side step drags in a second business with no payoff.
- Good: the 0-reviews honesty card and the 15 Ad Library cards (d36) are real, and the "sandbox payment" type is large.

### Draft 2 (one business end to end, Kaffa): 8/10
- Best moment: 0:24 to 0:29, Autumn K.'s Postcard review "Holy mother of coffee beans!" lifts off the page and lands as the ad's first frame. It is a true evidence-to-frame match cut, and every piece exists.
- Buildable: the Kaffa chain is the most complete on disk (blockout pair, rejected take, critic 6.57, four reach-out drafts scored 7/4/6/3, phone capture, presenter drafts). One business means fewer assets to find for five builders.
- False or unmeasured: plan/ for Kaffa is missing, so five cards and three judges must drop to the real 3 concepts in director/, or the beat goes. The count "to 159" must be computed from both logs. {KAFFA_COST} has no token. The farm beat at 1:00.5 (render chunks "fill") must use a real farm log, not a mock-up. The music-at-0:10 mute "on beat frame 300" needs checking against the ad's real grid.
- Risk: the evidence-to-frame lines for each of the 16 why[] links (0:36) look close to a diagram. Keep them as pure type and lines with no boxes.

### Draft 3 (the scorecard: Väyrynen open, Kaffa pipeline): 7/10
- Best moment: 0:26 to 0:32, the 2017 and today split where "Kahvin on tehtävä vaikutus." is underlined on both sides. It is the one picture only Keenable's time machine can give, and the data is on disk (d62, d10).
- Buildable: it uses the real Kaffa blockout (RUNS/demo/footage/blockout-2.mp4) and states the fallbacks (reach-out drafts instead of the plan beat, typeset text if the 2017 page will not render). A real line producer wrote this.
- False or unmeasured: "Made for $6.35": numbers.json says $10.00, and the figure is either stale or per-film and unsourced. "search 83 · fetch with schema 15 · time machine 40" must come from counting the log by type, and it is unverified. The 0:46 "three more pairs from finished studio films" are unverified, since few blockout dirs exist. "Five strategists" (0:37) is false for Kaffa today, though the draft names its fallback. Opening on one business and following another costs clarity: the judge never sees the bakery again.

### Draft 4 (one becomes many, Kaiuku): 6/10
- Best moment: 1:44, the half-second hold on the frog, then every finished film at once on the drop. It is the scale payoff, and the films exist (24 real non-sponsor final.mp4).
- Most honest about numbers: the tokens are placeholders, and it explicitly says "five and three only if the file has five and three". It quotes a stockist caption as "not a customer review".
- Unbuildable in time: JAW DROP 2 needs the Kaiuku kilnB blockout (missing). s4 "4x2 field of pairs" from RUNS/biz/*/blockout is unverified and most films have none. It needs new tokens (WALL_FILMS, REACHOUTS, WEBHOOK_MS, LTX_SHOT_S, KAIUKU_OWN_ADS), a Kaiuku phone capture, and Kaiuku critique.json (missing). It is the most assets and the most builders' time of the four, and s4 multiplied artefacts risks reading as a montage of screens.

## Ranking from this seat
1. Draft 2: buildable today, single chain, every artefact found.
2. Draft 3: best Keenable picture, best fallbacks, but fix $6.35 and the split cold open.
3. Draft 1: best cold-open words, but its centre moment has no source file.
4. Draft 4: best ending, but too many missing assets and tokens for 45 minutes.

## What the cut needs whichever draft wins
- Feature Kaffa for the pipeline (only slug with a blockout pair on disk), or regenerate a Kaiuku blockout through the farm first.
- Plan beat: show 3 concepts and 3 judges from director/ (true), or wait for a plan/ run. Never say "five" over a business without five.
- Add tokens to demo/numbers.ts: FARM_CORES, FEATURED_COST (per ad, from ledger), FEATURED_CALLS (both logs), CALLS_BY_TYPE, CRITIC_SCORE (6.57 -> 6.6), WALL_FILMS (final.mp4 minus creem, keenable, verda, the underscore-prefixed test slugs and the boat stand-in).
- New phone capture of the one-price buyer page for the featured slug, then the CREEM sandbox checkout. Say "sandbox" on screen while the checkout is visible.
