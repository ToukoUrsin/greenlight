# Judge: the viewer (a stranger on YouTube, sound on, no context)

Written 3 Dec 2026, 11:52 UTC. I read SPEC.md director notes from 13:10 EET on and the four drafts; I did not read the other judges' files. Checks on disk were made at 11:50 UTC and are listed at the end.

## Ranking from this seat

| draft | score | one line |
|---|---|---|
| 1 (Kaiuku, shock first) | 8.5 | The only draft where each scene answers the question the last one left in my head. I never ask "why am I being shown this". |
| 2 (Kaffa, evidence becomes the frame) | 7.5 | Holds the best single idea of the four (a stranger's sentence lifts off a page and becomes frame one), then loses me twice in lists. |
| 4 (Kaiuku, one becomes many) | 7 | Best first 68 s and best last 15 s; the 36 s between them are numbers and mosaics and I drift. |
| 3 (scorecard, two businesses) | 6 | Written for a judge's sheet. As a stranger I lose the ad I liked at 0:14 and never get it back. |

**What I would build:** draft 1's spine, with four grafts: draft 2's sentence-to-frame match cut done large in the hunt, draft 4's naming of Greenlight and the one sentence by 0:14, draft 3's two seconds of dead silence between Pay and the watermark wipe, and draft 4's silence on one frame then every film at once on the drop with "Nobody asked for any of them."

## Draft 1: 8.5

**Gripped.** 0:00 to 0:19. Pink ceramic bubbles and a kiln door in black are odd enough that I do not skip, the words are English, and the cut to black in the middle of a bar is felt before it is understood. "The studio it is for has not seen it" is the line I repeat to a friend. 0:53.6: I recognise the kiln shot as grey boxes; I already believed it, so no caption has to persuade me. 1:25: the same ad a third time, now clean.

**Lost.** 0:34.5 "Reviews found: 0. So the ad quotes none": honest, but to a stranger it reads as a failure card with no pay-off; give it 1.5 s or fold it into the Ad Library beat. 0:37 "For a roastery, the same hunt read its site back to 2016": a second business arrives with no reason I can feel, in Finnish, for 6 s; I think the film changed subject. Either cut it to 3 s as "and for others" or earn it with one English line of what stayed the same since 2017. 1:32 to 1:38: two threads, a rule called BL-01, a backtest of 346 and a LoRA line in six seconds; I take in none of it. One picture only: the empty sixteenth slot with the eye on it.
Greenlight is not named until 1:45. For 105 s I do not know whose film this is; draft 4 fixes this at 0:11.5.

**Best moment.** 0:53.6, the grey Blender kiln wiping into the shot from 0:01.5 on the film's own drop.

**What I tell a friend.** "An AI found a tiny ceramics studio, made its ad without being asked, and the studio does not even know yet. You see it pay for itself at the end."

**False, unmeasured, unbuildable, off-story.**
- "Five strategists pitched. Three judges picked one": RUNS/biz/kaiuku/director/concepts.json holds 3 concepts and kaiuku has no plan/ directory. Spoken as written it is false today.
- The grey kiln blockout is not on disk under RUNS/biz/kaiuku (only studio/film/public/kiln.mp4, the LTX take). Jaw drop 2 does not exist until it is re-rendered on the farm with the same camera. This is the first thing to make.
- "Her photo. Untouched pixels" with a difference check that "finds nothing": unmeasured, and almost certainly not literally true once the photo is scaled and graded in the film. Say "the studio's own photo" and show the rejected takes; drop the pixel claim. "Her / hers": the owner's gender is assumed; say "theirs".
- "24 films today" counts the four sponsor films (boat, creem, keenable, verda); 25 finals were on disk at 11:50 and RUNS/films/done.jsonl does not exist, so "passed the critics" is not measurable from the file the rules name.
- "about $6.35 each to make" is the mean over all ads in the ledger, template ads included; draft 2 found a single studio run listed at $14.06. Unmeasured for studio films.
- "paid to clean in 105 ms" was measured on the Kaffa capture; no phone capture of /v/kaiuku exists.
- RUNS/biz/kaiuku/deep/raw holds 15 text files and no page images: the three full-screen pages and the Ad Library row have to be captured or set from evidence, never drawn.
- Correction in the draft's favour: the two critics' files for Kaiuku do exist (RUNS/biz/kaiuku/studio/review/critic-1-A.md and critic-1-B.md), and RUNS/hunter/monitors.json does name kaiuku.fi.

## Draft 2: 7.5

**Gripped.** Frame one is a stranger shouting "HOLY MOTHER OF COFFEE BEANS!" in yellow on black: I stop. "At 10:18 this morning we did not know they existed" is the best spoken line in any draft. 0:24 to 0:29: the camera pushes into a review on a real page, the sentence lifts off and lands as the exact frame I watched at 0:00. That is the moment I understand what the thing does, with no explaining. 1:27: watermark off on the main drop.

**Lost.** The reveal at 0:10 is weaker than draft 1's: the pack keeps turning and the lines sit in a side field, so the floor does not drop. 0:14 to 0:17: latencies in ms and UTC slates on everything; I do not care that a search took 264 ms, and it starts to look like a log. 0:29 to 0:40: the same move five times, then "16 choices, each tied to a source"; the third repeat is where I look away. 0:53.5 to 1:03.5: clay pouch, a rejected Wan take, a waveform with a beat grid, render chunks: four ideas in ten seconds with no voice. 1:37 to 1:43.5: "8.7 % against 1.7 %, n = 346" and "5.46 against 5.51 on 24 held-out inputs": I have no idea what is being compared. The film then ends its story on a silent pack at 1:44, which is flat after the wipe.

**Best moment.** 0:27.0, "That sentence became the first frame."

**What I tell a friend.** "It read some stranger's review of a coffee roaster and built the whole ad out of that one sentence."

**False, unmeasured, unbuildable, off-story.**
- Kaffa has 0 ads running today. SPEC 13:25 aims Greenlight at brands that already run ads, and the film would show the opposite as its only example.
- Plan beat: kaffaroastery has 3 concepts in director/concepts.json and no plan/. The draft's note "no plan directory exists for any business" is out of date: eight slugs have plan/ at 11:50 (ettrumforsmycken, havu, kirjalanpaahtimo, mnop, monicabakka, rimitagreen, ryechocolates, soilofbeauty), none of them Kaffa.
- One critic and one verdict (6.6 on the first cut at 10:56), where the story is two independent critics over rounds. The opening film is the one whose first cut scored 6.6.
- "Keenable found them" unconfirmed (the draft says so). {WIPE_S} and {KAFFA_COST} unmeasured. Buyer page capture is stale and showed packs and a monthly plan at 11:37.
- A competitor's name and ad (BotaCoffee, 279 days) on screen is a second real business that the story does not need.
- In its favour: it is the only draft that refuses $6.35, and a Monitor for kaffaroastery.fi is in RUNS/hunter/monitors.json.

## Draft 4: 7

**Gripped.** 0:00 to 0:14: fastest to orient me. By 0:14 I have seen the ad, heard "Nobody ordered this ad", read the studio's name and the one sentence. 0:36: the kiln wipe with recognition. 1:03: an unbroken take from watermark to paid to clean. 1:43.5 to 1:50: half a second of silence on the frog, then every film at once on the drop and "Nobody asked for any of them" is the strongest ending of the four. The recurring clean tone (winner, passed, paid, end) is a real film idea.

**Lost.** The sale is over at 1:08 and the film has 36 s of "and here is the day" before the drop. 1:12 to 1:40 puts roughly fifteen numbers on screen (250, 62, calls, 255, 8, 491, 1986, 164, 166, 32, 13, 18, 6.35, 99, 17.4) over page mosaics, a field of grey boxes and film strips with machine names. However it is typeset, that is the dashboard coming back, and it is exactly where a YouTube viewer leaves. The corner tile looping the ad for 38 s in s2 pulls my eye off every artefact. 0:21: the verbatim line is an ad caption from a stockist, labelled "not a customer review"; I do not know why I am reading it.

**Best moment.** 1:44.0, silence on one frame, then all the films at once on the drop.

**What I tell a friend.** "They made twenty-odd ads in a day for businesses that never asked, and each one is sitting there for sale at 99 euros."

**False, unmeasured, unbuildable, off-story.**
- Unbuildable in three hours as written: s4 alone needs a page mosaic, a 4x2 field of blockout and render pairs, film strips keyed to RUNS/farm/jobs.jsonl, a fan of contact sheets, 18 messages and a new wall, on top of everything draft 1 needs.
- The 4x2 field names RUNS/biz/naritea, which has no finished studio film (draft 3 found this): against the rule that only finished studio films appear.
- "Five strategists, three judges": 3 concepts for Kaiuku; the draft says so and offers a true fallback line, which is the right handling.
- KEENABLE_CALLS_ALL may double count; CREEM events 46 files against 81 reported; $6.35 and 17.4 min are all-ads figures, and V15 speaks $6.35 aloud. "Sixty-two businesses researched" sits oddly beside 13 deep logs.
- "24 films" includes the four sponsor films. No Kaiuku blockout on disk, no Kaiuku phone capture, "round 5" against a brief of up to three rounds.

## Draft 3: 6

**Gripped.** 1:28 to 1:30: two seconds of total silence on "Processing", then the watermark wipes off on the drop. Best staging of the sale in any draft; I lean in. "Made for / Sold for" as two lines alone is the kind of frame people screenshot. The 2017 and today split with one underlined sentence is a clear single picture.

**Lost.** The cold open is in Finnish capitals with no English; I cannot read what the ad says, and it is cut down to 9 s by us, so I am not even watching the ad as made. At 0:14 the bakery is dropped for a coffee roaster and never returns until the wall. Two things break at once: I stop caring about the first ad, and the blockout wipe at 0:40 is of a shot I have never seen, so it is a technique demo and not a recognition. The drop lands at 0:40 while the voice does not start until 0:42.5, on a scene I have no stake in. The one sentence is spoken at 0:14.5 over black for 7 s: the slowest stretch of any draft, right after the hook. 1:37 to 1:44 is three log lines and a LoRA score.

**Best moment.** 1:28.0 to 1:30.0, the silence after Pay and the wipe on the second drop.

**What I tell a friend.** "Some AI ad thing; there was a nice bit where the watermark comes off when you pay." I would not remember which business it was about.

**False, unmeasured, unbuildable, off-story.**
- "It cost six dollars thirty-five to make" is spoken as the business-logic moment and is not a measured cost of a studio film with all stages. This is the riskiest number in any draft.
- "real time from Pay to unlock: 6.2 s" was measured on kakkugalleria and is shown on Kaffa.
- "Real reviews, word for word" (plural) over one review. "Two critics watch it" over one critic's verdict. "8 Verda GPUs" next to "164 cores" and "81 sandbox events" against 46 event files.
- Plan beat has no data for Kaffa (3 concepts). The three extra blockout pairs at 0:46 are not identified on disk. Kaffa runs 0 ads today.
- Re-cutting the bakery ad to 9 s sits badly beside "No person made it" and the rule that no ad is edited.

## Checked on disk at 11:50 UTC
- RUNS/biz/kaiuku/deep/keenable_log.jsonl: 126 lines. RUNS/biz/kaffaroastery/deep/keenable_log.jsonl: 138 lines. Both spoken counts hold.
- director/concepts.json has 3 concepts for kaiuku, kaffaroastery and leipomovayrynen. plan/ exists for 8 other slugs only.
- No file with "blockout" in its name under RUNS/biz/kaiuku. RUNS/biz/kaffaroastery/studio/blockout has s2 and s2A to s2E.
- RUNS/biz/kaiuku/studio/review has critic-1-A.md and critic-1-B.md. RUNS/review/films has kaiuku-r0 and kaiuku-r1.
- RUNS/films/done.jsonl does not exist. 25 RUNS/biz/*/studio/out/final.mp4.
- RUNS/hunter/monitors.json names kaiuku.fi and kaffaroastery.fi.
- reachout.md exists for kaiuku, kaffaroastery and leipomovayrynen. Presenter drafts exist for kaffaroastery (1) and xocolab (3); none is marked final.
- Not checked by me: the ads themselves frame by frame, the $6.35 figure, the CREEM event counts, the live buyer page.
