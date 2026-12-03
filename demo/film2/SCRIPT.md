# Greenlight demo film: final script

Director's cut of the four drafts, 3 Dec 2026, 12:02 UTC. 1920x1080, 30 fps, 3540 frames = 1:58.0. Five scenes, contiguous. Clean out point at 1:48.0 (frame 3240). Voice-over 186 spoken words (limit 190). PLAN.json holds the same beats in frames and is the file the builders read; if the two differ, PLAN.json wins.

**Logline.** You watch a good ad for a coffee roaster. Then you learn nobody asked for it, nobody made it by hand and the roaster has not seen it; the film then answers, in order, how it knew them, how it was made, how it is sold and whether it was luck.

**One business, start to end: Kaffa Roastery (slug `kaffaroastery`).** The cold open and every artefact after it belong to the same ad, so each reveal is a recognition: the review sentence at 0:39 is the frame seen in the first two seconds, the grey blocks at 0:56 are the mug shot seen at 0:02.5, the clean ad at 1:28 is the ad from 0:00.

**What was taken from where.**
- Draft 1 (the viewer's winner): the spine. The ad with nothing around it, the hard cut to black, three lines, then each scene answers the question the last one left.
- Draft 2 (the judge's and the maker's winner): the business and the chain of files, and the best single idea: a stranger's review sentence lifts off the fetched page and lands as the first frame of the ad.
- Draft 3: the 2016/2017 and today split from Keenable's time machine with one underlined line, and two seconds of total silence between Pay and the watermark wipe.
- Draft 4: Greenlight is named and the one sentence is said by 0:17; the ending is a half second of silence on one frame, then every film at once and "Nobody asked for any of them."

**Problems the judges named, and what this script does about each.**
- "Five strategists, three judges" is false for the featured business: the film shows and says three concepts and three judges, with the real names, lenses (thumb, evidence, shootable) and scores from director/concepts.json and judges.json.
- The Kaiuku kiln blockout is not on disk: Kaffa is featured; its blockout (studio/blockout/s2A to s2E) and takes (studio/shots/s2_ltx*.mp4) exist.
- Cost per ad ($6.35, $10.00, $12.14 in three reads): not shown, not spoken.
- "24 films" counted sponsor films: the wall is business films only (21 at 11:58 UTC) and the number on screen is the number of tiles on screen.
- Numbers borrowed from other runs (6.2 s pay to unlock, 81 events, 105 ms): none shown. No timing of the unlock is shown at all.
- Stale phone capture with the old tiers: s4 makes a new capture of the one-price page and the sandbox checkout.
- "10:18 we did not know they existed": the voice says "Before today" (the reach-out file records that the CRM had no record of them); the time of the first call appears only as small type read from the log (10:18:57 UTC).
- Latencies, UTC slates, the same move five times, statistics in the learn beat: cut. The evidence-to-frame move happens three times (2 s, then 1 s, 1 s). The learn beat is one picture.
- One critic for Kaffa (critique.json), not two: the voice says "a critic". "Early cut", not "first cut".
- Kaffa runs 0 ads today: shown plainly as what the Ad Library read found; no competitor is named; the film makes no targeting claim about Kaffa.
- RUNS/films/done.jsonl does not exist: nothing in the film says "passed the critics"; the wall is "films today".
- Owner's gender: "theirs".
- The pack keeps turning under the reveal (draft 2): the reveal is a hard cut to black with the lines full width.

**Look.** Ink ground (#0B0D0C), off-white type (Schibsted Grotesk), IBM Plex Mono only for measured things, green only for the dot and the one sweep at 1:28, Kaffa's yellow only for Kaffa's own words. One artefact at a time, large, as an object. A source line under each (host · date · evidence id). The vertical ad always at full height, never re-cut.

**Never on screen or spoken:** platform, tool, API product, dashboard, generate, agents buying; any panel, table, meter, tab or chart; a competitor's name; a real person's face; a number that is null in PLAN.json numbers.

---

## s1 · 0:00.0 to 0:24.0 · The ad, then the fact

Frames 0 to 720 (720). Leaves the viewer asking: Then who made it, and how did it know anything about this roastery?

| t | frame | Picture | On screen | Source |
|---|---|---|---|---|
| 0:00.0 to 0:10.0 | 0 | The Kaffa Roastery ad from its frame 0, untouched and uncut, full height (608x1080) centred on ink. No frame, no label, no mark of ours, no voice. | only the ad's own words | public/shared/kaffa-ad.mp4 0.0 to 10.0 s (frozen copy of RUNS/biz/kaffaroastery/studio/out/final.mp4, taken 12:00 UTC) |
| 0:10.0 to 0:11.0 | 300 | JAW DROP 1. Hard cut to black, mid phrase, two seconds after the ad's own drop. One second of nothing. | (black) | - |
| 0:11.0 to 0:13.0 | 330 | Black. Line one, set left at display size, appears whole (no typing). | Nobody asked for this ad. | - |
| 0:13.0 to 0:15.0 | 390 | Line two under line one. | Nobody made it by hand. | - |
| 0:15.0 to 0:17.0 | 450 | Line three. Behind the type, the ad frame at 10.0 s frozen at 8 % brightness. | Kaffa Roastery has not seen it. | public/shared/kaffa-ad.mp4 frame at 10.0 s |
| 0:17.0 to 0:23.0 | 510 | The lines clear. The ad comes back in the centre and runs backwards, 10.0 s to 2.0 s, easing to a stop. Top left the green dot comes on with the wordmark; the one sentence sets under it clause by clause with the voice. | Greenlight · Our agents find a business, make its ad without being asked, and sell it to the owner. | public/shared/kaffa-ad.mp4 reversed (pre-reverse on the farm into public/s1/) |
| 0:23.0 to 0:24.0 | 690 | The ad lands and freezes on its frame 60 (2.0 s), the whole yellow sentence with its attribution "Autumn K. on Postcard": HOLY MOTHER OF COFFEE BEANS! Hold one second. s2 starts from this exact frame. | (the ad frame; the sentence stays) | public/shared/kaffa-ad.mp4 frame 60 (PLAN.ad.match_frame) |

Voice:
- v1 at 0:11.0 (frame 330): "Nobody asked for this ad."
- v2 at 0:13.0 (frame 390): "Nobody made it by hand."
- v3 at 0:15.0 (frame 450): "Kaffa Roastery has not seen it."
- v4 at 0:17.2 (frame 516): "Greenlight. Our agents find a business, make its ad without being asked, and sell it to the owner."

Sound:
- 0:00.0: the ad's own mix, untouched, full level (120 bpm, its drop at 8.00 s)
- 0:10.0: music cut dead on frame 300, 0.3 s tail, then room tone only
- 0:11.0: low soft hit, line one
- 0:13.0: low soft hit, line two
- 0:15.0: low soft hit, line three; under it the film's pulse starts at 120 bpm
- 0:17.0: tape-rewind texture under the reversed ad, pitch falling, ends on the bar line at 0:24
- 0:23.0: soft thump as the frame lands (the thump the ad opens with)

---

## s2 · 0:24.0 to 0:46.0 · How it knew them (Keenable)

Frames 720 to 1380 (660). Leaves the viewer asking: Fine, it knows them. How does that become a film?

| t | frame | Picture | On screen | Source |
|---|---|---|---|---|
| 0:24.0 to 0:27.0 | 720 | The frozen yellow frame slides to the right third and dims. Left: the first real calls of the hunt as film type, one line per beat, verbatim query or URL, no latencies, no boxes. The word Keenable top left, stays for the whole scene. | Keenable · search / fetch / time machine lines verbatim · small: first call {FIRST_CALL_UTC} UTC, 3 Dec 2026 | RUNS/biz/kaffaroastery/keenable_log.json entries[]; RUNS/biz/kaffaroastery/deep/keenable_log.jsonl |
| 0:27.0 to 0:30.0 | 810 | The pages those calls returned slide past behind as tall captures; one count runs to the real number and stops. | {FEATURED_CALLS} calls · one coffee roaster | RUNS/biz/kaffaroastery/studio/capture/desktop-full.png, pages/, deep/raw/ |
| 0:30.0 to 0:34.0 | 900 | Then and now. Left: kaffaroastery.fi as Keenable's time machine holds it, 9 Feb 2016 sliding to 21 Feb 2017. Right: the page today. A year line 2016 to 2026 under both. The line "Kahvin on tehtävä vaikutus." is underlined on the 2017 page and on today's. | kaffaroastery.fi · 9 Feb 2016 · Keenable time machine / today · the same line on their site since 2017 | RUNS/biz/kaffaroastery/dossier.json history[]; deep/evidence.json d62, d10; deep/raw time machine fetches; studio/capture/desktop-01.png. If the old page cannot be shown as a page, set the fetched text plainly and label it "text as fetched"; never redraw their site. |
| 0:34.0 to 0:35.5 | 1020 | One plain card: what Meta's Ad Library shows for them, read through Keenable. | Meta Ad Library, read through Keenable · ads running today: 0 | RUNS/biz/kaffaroastery/dossier.json own_ads (e8). No competitor name on screen. |
| 0:35.5 to 0:38.0 | 1065 | The Postcard page about Kaffa as fetched. The camera pushes into one review, by Autumn K.; everything else on the page dims until only its first sentence is lit. | Autumn K. on Postcard · postcard.inc · fetched 3 Dec 2026 · e14 | dossier.json reviews[] (e14, postcard.inc/places/kaffa-roastery-helsinki); capture the page for this beat if no image exists (bun REPO/studio/capture.ts URL RUNS/demo2/s2/postcard --pages 0) |
| 0:38.0 to 0:42.0 | 1140 | The sentence lifts off the page, crosses the frame and re-sets itself line by line in the ad's yellow capitals. At 0:39.0 it is the exact frame 60 of the ad (2.0 s, PLAN.ad.match_frame): match cut, and the ad plays on from there for two seconds at full height. | (the sentence itself) | public/shared/kaffa-ad.mp4 from frame 60; type matched to the ad frame (font from RUNS/biz/kaffaroastery/studio/film/) |
| 0:42.0 to 0:44.0 | 1260 | Same move, faster. Their home page headline "Joulukahvi on täällä!" lifts off the capture and lands as the title of the ad's candle shot. | their headline · kaffaroastery.fi · e3 | studio/capture/desktop-01.png; ad at 5.5 s |
| 0:44.0 to 0:46.0 | 1320 | Their shop packshot peels off the product page and lands on the hero pack of the ad. | their product photo · kaffaroastery.fi/products/joulukahvi | RUNS/biz/kaffaroastery/assets/photo-15.jpg; ad at 10.0 s |

Voice:
- v5 at 0:24.2 (frame 726): "Before today we did not know they existed."
- v6 at 0:27.2 (frame 816): "Keenable found them. 159 calls on one coffee roaster. Their site back to 2016. The ad library. And one stranger's review."
- v7 at 0:38.3 (frame 1149): "That sentence became the first frame."
- v8 at 0:42.2 (frame 1266): "Their headline became the title. Their photo became the pack."

Sound:
- 0:24.0: pulse at 120 bpm; a tick on each call line
- 0:27.0: hi-hat enters; count ticks stop dead on the number
- 0:30.0: tape-rewind under the year line, stops on the beat at 0:34
- 0:35.5: music thins to the pulse; riser from 0:37.0
- 0:39.0: HIT on the landing at 0:39.0: the same thump the ad opens with; the ad's own audio for two seconds
- 0:42.0: whoosh, then hit on the landing at 0:43.0
- 0:44.0: whoosh, then hit on the landing at 0:45.0

---

## s3 · 0:46.0 to 1:12.0 · How it was made (plan, make, critic; Verda)

Frames 1380 to 2160 (780). Leaves the viewer asking: And then what, you send it to them?

| t | frame | Picture | On screen | Source |
|---|---|---|---|---|
| 0:46.0 to 0:51.0 | 1380 | Three concept cards, each with its real name. Three judges' marks land on each with the real scores. Two cards fall away; the quote concept stays. | Really Tasty, Proven · Red Bag, No Wrapping · One Bag Carousel · judges: thumb, evidence, shootable · scores from the file · 3 concepts, 3 judges | RUNS/biz/kaffaroastery/director/concepts.json (3), director/judges.json (thumb 6/5/5, evidence 8/6/6, shootable 7.5/6/6.5). Show names and scores only; the card's own hook text quotes another reviewer and is not shown as if it were the film. |
| 0:51.0 to 0:54.0 | 1530 | The film as code: real lines of the Kaffa film's source at reading size, and beside them the frame those lines draw, assembling. Text and frame only, no editor window. | file name in small mono type | RUNS/biz/kaffaroastery/studio/film/src/ |
| 0:54.0 to 0:56.0 | 1620 | Full 16:9: the grey low-poly Blender blockout of the mug shot, camera pushing in. | Blender blockout | RUNS/biz/kaffaroastery/studio/blockout/s2C/blockout.mp4 (check studio/MAKING.md for the blockout that fed the kept take); RUNS/demo/footage/blockout-*.mp4 as second source |
| 0:56.0 to 1:01.0 | 1680 | JAW DROP 2, first music drop. A hard vertical wipe crosses in 12 frames: grey blocks become the finished take, same camera, same layout: the mug shot the viewer saw at 0:02.5. Hold. At 0:59 the take shrinks into the centre column and is the ad again (2.47 to 5.0 s). | Blender blockout / LTX-2 on a Verda B200 · {LTX_TAKE_S} s | RUNS/biz/kaffaroastery/studio/shots/s2_ltxC5.mp4 (kept take: confirm in MAKING.md), ltxC5.log for the seconds; studio/review/s2_pair.jpg |
| 1:01.0 to 1:05.0 | 1830 | The pack. Their packshot wraps onto the pouch and becomes the hero. Then a take that failed: the Wan 2.2 take over their candle photo with the changed label ringed, struck through. | The label is their own photo. · Wan 2.2 changed the label. Rejected. | RUNS/biz/kaffaroastery/assets/photo-15.jpg; studio/review/hero_pair.jpg; studio/review/s3_wan.jpg, s3_crop.jpg; studio/shots/s3_wan.mp4 |
| 1:05.0 to 1:10.0 | 1950 | The critic. The verdict verbatim, large, over the frames it is about. The score. At 1:06.5 the words SENT BACK set across it. Then the revisions flip past as contact sheets, oldest to newest. | verdict verbatim · 6.6 / 10 · SENT BACK · revision times from the file names | RUNS/biz/kaffaroastery/critique.json (score 6.57, fixes[]); RUNS/review/studio/kaffaroastery/final-1036 to final-1150, r1.jpg to r5.jpg; RUNS/demo/footage/crit-before.jpg, crit-after.jpg |
| 1:10.0 to 1:12.0 | 2100 | The final render arrives as strips of frames from the machines and closes into one film. | rendered on {FARM_CORES} cores across the same Verda machines | RUNS/biz/kaffaroastery/studio/out/render*.log, parts/; RUNS/farm/jobs.jsonl. Strips of the film's own frames, not bars or meters. |

Voice:
- v9 at 0:46.2 (frame 1386): "Three concepts. Three judges. The quote wins."
- v10 at 0:51.2 (frame 1536): "A film agent writes the ad as code."
- v11 at 0:56.5 (frame 1695): "Grey blocks in Blender become the shot you saw, through LTX on Verda GPUs."
- v12 at 1:01.2 (frame 1836): "The label stays their photo."
- v13 at 1:05.2 (frame 1956): "A critic scored an early cut 6.6 and sent it back."

Sound:
- 0:46.0: kick enters; card flicks on beats; low thud as two cards fall
- 0:51.0: bass adds
- 0:54.0: riser over one bar, peak placed on 0:56.0
- 0:56.0: FIRST DROP: hit plus sub on the wipe, full kit
- 1:03.0: low thud on the strike-through
- 1:06.5: hit on SENT BACK; music to half
- 1:07.5: one snare per sheet flip
- 1:10.0: strips land on sixteenths; music falls to bass and pulse by 1:12.0

---

## s4 · 1:12.0 to 1:36.0 · The message and the sale (CREEM)

Frames 2160 to 2880 (720). Leaves the viewer asking: Is this one lucky ad?

| t | frame | Picture | On screen | Source |
|---|---|---|---|---|
| 1:12.0 to 1:19.0 | 2160 | Near black. The message, English text large, one sentence at a time; the Finnish original smaller beside it. A stamp sits above it for the whole beat. | message verbatim · stamp: SHOWN, NOT SENT · 3 Dec 2026 · EUR 99, or EUR 79.20 within 48 hours | RUNS/biz/kaffaroastery/reachout.md, reachout.json (editor's final, 11:37 UTC) |
| 1:19.0 to 1:23.0 | 2370 | The link in the message opens into a phone: the private buyer page, the ad playing under its watermark, one price, one button. | the page as it is · EUR 99 | NEW capture of the live buyer page /v/kaffaroastery (one price, one button) into RUNS/demo2/s4/. The 10:50 UTC capture is stale (old tiers): do not use it. Watermarked ad: public/shared/kaffa-preview.mp4 |
| 1:23.0 to 1:26.0 | 2490 | A tap on the button. The CREEM checkout as it really is, the sandbox store name readable, total EUR 79.20. | CREEM checkout · sandbox payment (plain type beside the phone, not small) | NEW capture of the CREEM sandbox checkout, same session |
| 1:26.0 to 1:28.0 | 2580 | Pay is tapped. The processing state. Two seconds with no sound at all. | (only what the checkout shows) | same capture; hold the processing frame, cut CREEM's real wait to 2.0 s and say so in the README of the scene |
| 1:28.0 to 1:32.0 | 2640 | JAW DROP 3, main drop. Back on the page: one green hairline sweeps left to right and the watermark is gone behind it. The phone grows to full height: it is simply the ad again, clean, playing. | sandbox payment | public/shared/kaffa-preview.mp4 cross-wiped to public/shared/kaffa-ad.mp4 (frame-identical apart from the watermark; check length first) |
| 1:32.0 to 1:36.0 | 2760 | Under the ad two things slide up: the clean file and the licence key (first five characters, the rest dotted). | clean 1080x1920 file · licence key · sandbox payment, CREEM's own order and licence key | the capture after payment; RUNS/creem/events/evt_*.json for the order |

Voice:
- v14 at 1:12.2 (frame 2166): "The message our agent would send. Shown today, not sent."
- v15 at 1:19.2 (frame 2376): "A private page. One price. One CREEM checkout,"
- v16 at 1:23.2 (frame 2496): "a sandbox payment today."
- v17 at 1:29.0 (frame 2670): "The watermark comes off."
- v18 at 1:32.2 (frame 2766): "The clean file and licence key are theirs."

Sound:
- 1:12.0: almost silent: pulse only, one soft key per sentence
- 1:19.0: the ad's own music returns, filtered, as if from the phone speaker
- 1:23.0: tap; card click
- 1:24.0: riser from 1:24.0
- 1:26.0: tap on Pay, then TOTAL SILENCE 1:26.0 to 1:28.0 (no room tone, no tail)
- 1:28.0: MAIN DROP on frame 2640: peel on the first wipe frame, filter opens, the ad's music at full band with the film's kit
- 1:32.0: two soft ticks; chime on the key

---

## s5 · 1:36.0 to 1:58.0 · It learns, and it is not one ad

Frames 2880 to 3540 (660). Leaves the viewer asking: (none: the story is told at the out point)

| t | frame | Picture | On screen | Source |
|---|---|---|---|---|
| 1:36.0 to 1:41.5 | 2880 | One picture. The critic's phrase from s3, "overlays that cover both labels", travels across black and becomes the first sentence of a rule, set large. Two small source lines stand under it, left and right. | BL-03. Never put type, a price pill or a gradient over the product or its label. · left: CREEM events, the reward (the real event names of this sandbox sale) · right: Keenable Monitor on kaffaroastery.fi, what they do next | RUNS/biz/kaffaroastery/critique.json; REPO/brain/LESSONS.md line 19 (BL-03); RUNS/creem/events/evt_*.json; RUNS/hunter/monitors.json (kaffaroastery.fi) |
| 1:41.5 to 1:42.0 | 3045 | Half a second of silence on a single frame: the clean Kaffa pack alone on ink. | (nothing) | public/shared/kaffa-ad.mp4 hero frame |
| 1:42.0 to 1:44.0 | 3060 | JAW DROP 4, the last drop. Every finished business film of the day at once, all playing, edge to edge, no gaps, no labels, Kaffa in the centre. Each tile starts on its own strongest frame. | (only the films) | RUNS/biz/*/studio/out/final.mp4 without boat, creem, keenable, verda and underscore slugs (21 at 11:58 UTC; count again at build and use that count). Pre-compose the wall as one mp4 on the farm (ffmpeg xstack) into RUNS/demo2/s5/. Look at every tile: no real person's face. A finished presenter cut may be one tile, marked "AI-made presenter"; a draft may not. |
| 1:44.0 to 1:48.0 | 3120 | Two lines set over the wall, centre, on an ink band. | {WALL_FILMS} films today. · Nobody asked for any of them. | count = tiles on screen |
| 1:48.0 to 1:48.5 | 3240 | CLEAN OUT POINT at 1:48.0 (frame 3240): full wall, every tile moving, bar line, one beat of air, no voice across it. Then the wall clears to black from the edges. | - | - |
| 1:48.5 to 1:52.0 | 3255 | Black. The green dot comes on, then the wordmark, then the one sentence, set as in s1. | Greenlight · Our agents find a business, make its ad without being asked, and sell it to the owner. | REPO/web/BRAND.md logo rules |
| 1:52.0 to 1:54.0 | 3360 | The price, one line. | EUR 99 · EUR 79.20 if greenlit within 48 h | SPEC.md director note 13:40 EET |
| 1:54.0 to 1:58.0 | 3420 | Small type, three lines. | Hunt: Keenable. Sale: CREEM (payments in this film are sandbox payments). GPUs and render farm: Verda. · Open models and software: LTX-2, Wan 2.2, Blender, Remotion, ElevenLabs. · No message was sent to any business. No real person appears. | REPO/status/ltx-serve.md, wan-serve.md, audio.md for the exact model list (LTX-2.3 and LTX-2.5 both appear there; All-In-One only if the music lane still uses it) |

Voice:
- v19 at 1:36.2 (frame 2886): "The payment is the reward. Keenable watches what they do next. The next ad learns."
- v20 at 1:44.0 (frame 3120): "Nobody asked for any of them."
- v21 at 1:48.8 (frame 3264): "Greenlight."

Sound:
- 1:36.0: build: bass back, hats, a rising pad; tick per source line
- 1:41.5: SILENCE for 15 frames
- 1:42.0: LAST DROP on frame 3060: full band; tiles need no ticks
- 1:48.0: one beat of air on the bar line at 1:48.0 so another ending can start on a downbeat
- 1:48.5: the three soft hits of s1, one for the dot, one for the name, one for the sentence
- 1:54.0: last chord rings out, silence by 1:57.5

---

## The four jaw drops
1. 0:10.0: the cut to black, then "Nobody asked for this ad."
2. 0:39.0 and 0:56.0: a stranger's sentence becomes the first frame; grey blocks become the shot the viewer already believed (first music drop).
3. 1:26.0 to 1:28.0: two seconds of silence after Pay, then the watermark wipes off (main drop).
4. 1:41.5 to 1:42.0: silence on one frame, then every film at once.

## Where each criterion is earned
| Criterion | When | What |
|---|---|---|
| Technical execution | 0:46 to 1:12 | concepts and judges, the film as code, Blender blockout into LTX on Verda, a rejected take, the critic's verdict, the render farm |
| CREEM and Keenable | Keenable 0:24 to 0:46 (search, fetch, time machine, Ad Library) and 1:36 (Monitor); CREEM 1:19 to 1:36 (checkout, order, licence key) and 1:36 (events as reward) | each sponsor works in two places |
| Business logic | 1:12 to 1:36 | the message, one price, the 48 h line, one checkout, the unlock |
| Creativity | 0:10 and 0:39 | the customer who never asked; evidence becoming the frame |
| Demo | 0:00 to 0:10, 1:28, 1:42 | the ad itself; the sale as one wipe; the wall |

## Music
120 bpm, beat 15 frames, bar 60 frames. 0:00 to 0:10 the ad's own mix (120 bpm, same tempo as the film's score). 0:10 dead cut, room tone, three soft hits. 0:15 pulse starts; 0:24 to 0:46 pulse plus one layer per beat of the hunt, hit at 0:39. 0:46 kick and bass, riser at 0:54, FIRST DROP 0:56. Half time at 1:06.5, down to bass and pulse by 1:12. 1:12 to 1:26 nearly empty, riser from 1:24, TOTAL SILENCE 1:26 to 1:28, MAIN DROP 1:28 with the ad's own music opening up. 1:36 build, 15 frames of silence at 1:41.5, LAST DROP 1:42, one beat of air at 1:48.0 (out point), then three soft hits and a chord that is silent by 1:57.5. One calm voice, dry and close; never duck the music more than 6 dB.

## Voice-over, whole (186 spoken words)
s1: Nobody asked for this ad. Nobody made it by hand. Kaffa Roastery has not seen it. Greenlight. Our agents find a business, make its ad without being asked, and sell it to the owner.

s2: Before today we did not know they existed. Keenable found them. 159 calls on one coffee roaster. Their site back to 2016. The ad library. And one stranger's review. That sentence became the first frame. Their headline became the title. Their photo became the pack.

s3: Three concepts. Three judges. The quote wins. A film agent writes the ad as code. Grey blocks in Blender become the shot you saw, through LTX on Verda GPUs. The label stays their photo. A critic scored an early cut 6.6 and sent it back.

s4: The message our agent would send. Shown today, not sent. A private page. One price. One CREEM checkout, a sandbox payment today. The watermark comes off. The clean file and licence key are theirs.

s5: The payment is the reward. Keenable watches what they do next. The next ad learns. Nobody asked for any of them. Greenlight.

## Every number
| Name | Value | Source |
|---|---|---|
| FEATURED_CALLS | 159 | RUNS/biz/kaffaroastery/deep/keenable_log.jsonl lines (138) + RUNS/biz/kaffaroastery/keenable_log.json entries (21); counted 11:59 UTC. Spoken in v6: recount before the voice is recorded. |
| FIRST_CALL_UTC | 2026-12-03T10:18:57.999Z | timestamp of the first entry of RUNS/biz/kaffaroastery/keenable_log.json; s2 builder reads it; if the entries carry no time, leave the small line out |
| HISTORY_FROM_YEAR | 2016 | RUNS/biz/kaffaroastery/dossier.json history[].as_of (9 Feb 2016), demo/numbers.json HISTORY_FROM_YEAR |
| TAGLINE_SINCE | 2017 | RUNS/biz/kaffaroastery/deep/evidence.json d62, d10 |
| OWN_ADS_RUNNING | 0 | RUNS/biz/kaffaroastery/dossier.json own_ads (e8): s2 builder confirms before showing |
| PLAN_CONCEPTS | 3 | RUNS/biz/kaffaroastery/director/concepts.json length |
| PLAN_JUDGES | 3 | RUNS/biz/kaffaroastery/director/judges.json length (thumb, evidence, shootable) |
| CRITIC_SCORE | 6.6 | RUNS/biz/kaffaroastery/critique.json score 6.57, rounded to one decimal |
| LTX_TAKE_S | not measured: not shown | RUNS/biz/kaffaroastery/studio/shots/ltxC5.log (GPU seconds of the kept take); s3 builder reads it, shows nothing if not found |
| FARM_CORES | 164 | REPO/status/farm.md line 20: 200 cores on six Verda machines, 6 left free on each; confirm with bun factory/farm.ts status |
| AD_SECONDS | 16.5 | ffprobe RUNS/biz/kaffaroastery/studio/out/final.mp4 (11:57 UTC) |
| PRICE_EUR | 99 | SPEC.md director note 13:40 EET |
| PRICE_48H_EUR | 79.2 | SPEC.md director note 13:40 EET; must match the total on the CREEM sandbox checkout capture |
| WALL_FILMS | 21 | count of RUNS/biz/*/studio/out/final.mp4 without boat, creem, keenable, verda and underscore slugs, 11:58 UTC; s5 builder recounts and shows the number of tiles actually on screen |
| WIPE_S | not measured: not shown | not measured: never shown |
| COST_PER_AD | not measured: not shown | not shown: the ledger mean mixes template ads and studio films (numbers.json said $12.14 at 11:50, $10.00 at 11:49, drafts said $6.35) |

Spoken numbers: 159, 2016, three, three, 6.6. If FEATURED_CALLS moves before the voice is recorded, v6 changes with it.
