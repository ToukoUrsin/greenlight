# Judge seat: hackathon judge (thirty demo films today, scores the five criteria)

Read at 11:50 UTC. I reward a real working thing shown clearly and punish claims. Spot checks on disk at 11:50 UTC: RUNS/biz/kaiuku/director/concepts.json holds **3** concepts (not 5); plan/ directories now exist for 8 slugs (ettrumforsmycken, havu, kirjalanpaahtimo, mnop, monicabakka, rimitagreen, ryechocolates, soilofbeauty) but **not** for kaiuku or kaffaroastery; kaiuku has critic-1-A.md and critic-1-B.md in studio/review; kaffaroastery has studio/blockout/s2A to s2E; RUNS/creem/events holds 46 files; RUNS/films/done.jsonl does not exist.

## Ranking

| rank | draft | score /10 | one line |
|---|---|---|---|
| 1 | draft-2 (Kaffa, evidence becomes the frame) | 8.5 | The only draft where I watch the system work instead of being told it did: a stranger's review lifts off a fetched page and lands as frame one of the ad I just watched. |
| 2 | draft-1 (Kaiuku, shock first) | 7.5 | Cleanest shape and best cold open; one false number and the jaw-drop-2 footage is not on disk. |
| 3 | draft-4 (Kaiuku, one becomes many) | 7 | Most honest about what the files hold; s4 is a wall of numbers that reads as a dashboard in disguise and is the hardest to build in three hours. |
| 4 | draft-3 (scorecard) | 6.5 | Ticks every box, but two businesses kill the recognition that makes the wipe work, and two numbers are borrowed from other runs. |

## draft-2: 8.5

**Best moment: 0:27 to 0:36.** "Holy mother of coffee beans!" lifts off the Postcard page and re-sets as the exact first frame of the ad from 0:00, then their headline, their pack photo, their price and their deadline do the same. As a judge this is proof, not a claim: I can check each source against the ad I already saw. It also earns Keenable better than any call counter.
Also strong: real UTC slates as the spine; the critic's 6.6 "sent back" verbatim; the critic's phrase becoming rule BL-03; the honest LoRA "level with base, stays off"; refuses to show the $6.35 mean for Kaffa.
Problems:
- **Plan beat 0:40 to 0:44.5 has no data**: no RUNS/biz/kaffaroastery/plan/ at 11:50 UTC. Its own fallback (hold the 16 evidence lines) must be the default, or the plan stage must run on Kaffa now; a plan made after the film must never be shown as what shaped it.
- **"At 10:18 this morning we did not know they existed"** is a claim, not a measurement: the first logged call proves when the dossier started, not that the hunt discovered them then (NEEDS 5 admits it). Say "first call 10:18:57 UTC" or cut.
- {WIPE_S} and {KAFFA_COST} are unmeasured; phone capture is stale (shows packs and EUR 349/299 tiers, against the 13:40 note). Both must be redone or the lines dropped.
- "Two critics" story is weaker here: Kaffa has one critic verdict on the first cut, no rounds. Do not imply rounds.
- Five lift-off match cuts are the costliest motion work in any draft; they are buildable in Remotion in three hours only if the page captures exist as images (2016 page must be typeset text, labelled).
- "To the pixel" (v5) needs pack_check evidence on screen or a softer line.

## draft-1: 7.5

**Best moment: 0:11.0**, the hard cut to black after 11 s of the Kaiuku ad and "Nobody asked for this ad." The strangest, most English, most watchable ad on disk opens the film with no excuse around it. The empty sixteenth "video" slot after 15 photo ads (0:28.5) is the best business-logic picture in any draft.
Problems:
- **False: "Five strategists pitched the ad. Three judges picked one."** Kaiuku's director/concepts.json holds 3 concepts. The draft says "check at build", but the spoken line is written as fact. Use the file's number or run the plan stage on Kaiuku.
- **Jaw drop 2 footage not found**: the grey kiln blockout video is missing by the draft's own check. Without it the film's drop falls back to another business, which breaks the recognition the drop relies on.
- "24 films today" counts 4 sponsor films (creem, keenable, verda, boat); the business count is 20. "about $6.35 each" is a ledger mean that may include template ads; unverified for studio films.
- Kaiuku critic files are in studio/review (critic-1-A/B), so that gap is smaller than the draft thinks; but "round 4" vs status.json round 5 vs the brief's "up to three" must be read, not assumed.
- The Kaffa side step (0:37) breaks the one-business rule the draft sets itself; fine, but label the business clearly.
- "The clean file and the licence key are hers": gendered guess about a two-person studio. Use "theirs".

## draft-4: 7

**Best moment: 0:33 to 0:38**, the kiln blockout wiping into the shot seen at 0:02, with the Kaiuku ad still looping in the corner at the same moment. Recognition does the explaining. Also the only draft that is exact about the plan stage (3 concepts, V5 changes with the file) and about the LoRA result.
Problems:
- **s4 (1:08 to 1:44) is a numbers wall**: 250, 62, 1255 + 2637, 8, 491, 1986, 164, 166/32/13, 18, 6.35, 17.4 in 36 s. No chart, but to a judge it reads as a dashboard told in type, and every one is a new token to add and verify. Cut to three numbers.
- **Unbuildable in three hours as written**: the 4x2 field of blockout pairs, the film-strip farm with edge codes per chunk, the mosaic of fetched pages, the rush-back into one frame. Pick one of them.
- naritea blockout/LTX pair at 1:20 belongs to a business with no finished studio film; use pairs from finished films only.
- KEENABLE_CALLS_ALL adds dossier and deep logs with a known double-count risk; "Sixty-two businesses researched" only if stand-ins are excluded.
- Kiln blockout source (prep kilnB) still unconfirmed, same as draft-1.
- Jaw drop 3 is scale, not the sale: the watermark wipe is demoted to "secondary". For CREEM judges the sale should be a peak.

## draft-3: 6.5

**Best moment: 0:26**, the 2017 and today split from the Keenable time machine with "Kahvin on tehtävä vaikutus." underlined on both: a picture only that sponsor can make. The 2 s of total silence on "Processing" before the watermark wipe (1:28) is the best sound idea in the four drafts.
Problems:
- **Two businesses break the film's best trick**: the cold open is Väyrynen, the wipe at 0:40 is a Kaffa shot the judge has never seen, so jaw drop 2 is a technique demo, not recognition.
- **Borrowed numbers**: "real time from Pay to unlock: 6.2 s" is the kakkugalleria capture shown on the Kaffa phone; "81 sandbox events" conflicts with 46 files in RUNS/creem/events. Both must be measured on the take shown or cut.
- "Made for $6.35 / Sold for EUR 99" is its business-logic peak, and $6.35 is the unverified all-ads mean (one Kaffa studio run alone lists $14.06): the headline claim is the weakest-measured one.
- Plan beat on Kaffa has no plan on disk (fallback given).
- Saying the one sentence at 0:14 is a pitch line in the first quarter; it tells before it shows.
- The scorecard angle shows in the film: each beat is labelled for a criterion and it reads as a checklist.

## What the winning film should take from the others

Draft-2's spine (one business, evidence becomes the frame, real timestamps), with draft-1's cold-open timing and the empty sixteenth "video" slot, draft-3's 2 s silence before the watermark wipe, and draft-4's honesty rules (plan count from the file; LoRA result as measured). Business choice: Kaffa has the full chain on disk (blockout s2A to s2E, LTX take, critic, reach-out, phone); Kaiuku is the better ad but its blockout is missing. If the Kaiuku blockout can be found or re-rendered on the farm in the next hour, Kaiuku with draft-2's structure is the strongest film.

## Rules to hold in any draft
- Spoken counts (strategists, judges, critics, rounds, films) are read from the files of the business shown, at lock.
- Films count excludes the four sponsor films unless the wall shows them.
- No cost-per-ad on screen unless measured over studio films with all stages.
- Every phone-capture number (ms or s) comes from the take that is on screen.
