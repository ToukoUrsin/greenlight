# Greenlight film, draft 4: one becomes many

Writer 4 of 4. Angle: proof by scale and speed. The stages are shown once, in detail, on one business; then the same artefacts multiply across every film made today, the farm and the GPUs; the film ends on all the films at once, on the drop.
Looked at 11:43 UTC, 3 Dec 2026. Format 1920x1080, 30 fps, 1:59.0 (3570 frames). Music 120 BPM, so one bar is 2.0 s and every scene cut sits on an even second.

## Logline
You watch an ad for a two-person ceramics studio and like it; then you learn nobody ordered it, the studio does not know it exists, and by the end of the film there are (WALL_FILMS) of them, all made today, each for sale to its owner for EUR 99.

## The one business: Kaiuku Keramiikka (slug kaiuku)
Why this one for the cold open (six contact sheets opened in RUNS/review/films/: kaiuku-r0, xocolab-r0, teetao-r0, goodlifecoffee-r0, stadinpanimo-r0, slurp-r0, plus lumikajo-r0 and studiomuoto-r0): glossy pink ceramic bubbles under the word "delicious", a kiln door swinging open on orange glow out of black, then a magenta frog and cobalt hares with gold eyes. It is the only film where a stranger asks "what is that?" in the first second, and it has the strongest light change (black kiln to white wall on its own drop at 4.0 s). No people, no hands, no faces. Runner-up: stadinpanimo (the beer pour into the full yellow frame).
It also carries the story best: the hunt found 15 of their own ads this year in the Meta Ad Library, all photos, no video (deep/evidence.json d36), which is exactly the 13:25 targeting rule, and the kiln shot is a Blender blockout pushed through LTX (studio/MAKING.md, shots table, 1.5 to 4.0 s), so the cold open already contains the shot we later take apart.
Files: RUNS/biz/kaiuku/studio/out/final.mp4 (17.0 s, 1080x1920), DEEP.md, deep/evidence.json, deep/keenable_log.jsonl (126 rows), deep/assets/, studio/MAKING.md, director/concepts.json and director/judges.json, studio/review/r2/sheet.jpg, reachout.md, sales/draft-1..4.md.

## Rules this draft keeps
- No dashboard, console, chart, progress bar or log window. Every picture is a real artefact set as film: a page, a photo, a sentence, a grey render, a frame of an ad, a phone.
- Never said or shown: platform, tool, API product, dashboard, agents buying.
- Every number is a token from REPO/demo/numbers.json (list at the end; the missing ones are named with their source). Voice lines with numbers are recorded last, after `bun demo/numbers.ts`.
- Payments are sandbox and the film says so in voice (V9) and on screen (s3).
- Only finished studio films appear as ads (RUNS/biz/*/studio/out/final.mp4). Vertical 9:16 ads are never stretched: they sit at full height (608x1080) or as tiles.
- The reach-out is on screen with "shown, not sent" next to it, in voice too (V8).
- Type: one grotesque family, white on near-black (#0b0b0c), one accent (the green of the greenlight, used only for: the judges' winning score, "paid", the end card). Small source lines in 22 px mono under every artefact: file or URL, date.

---

## s1. Cold open: an ad nobody ordered. 0:00 to 0:14 (14 s)

| time | picture | words on screen | voice | sound |
|---|---|---|---|---|
| 0:00.0 to 0:08.0 | The Kaiuku ad, its first 8.0 s, uncut, clean (no watermark), full height in the centre of a black frame (608x1080). Pink bubble cluster and "delicious" (0 to 1.5), black, the kiln door swings open on orange glow (1.5 to 4.0), the magenta frog punches in on the ad's own drop (4.0), the frog through three glazes (6.0 to 8.0). No logo of ours, no caption, nothing that says what film this is. Source: RUNS/biz/kaiuku/studio/out/final.mp4 0.0 to 8.0 s. | only the ad's own type | none | The ad's own ElevenLabs track at full level, its drop at 0:04.0. This is the only music for 8 s. |
| 0:08.0 to 0:11.5 | Hard freeze on the first hare frame (cobalt hare, gold eyes). The frame does not move. The black on both sides stays empty for 12 frames, then one line sets left of the ad, a second right of it. | left: "Nobody ordered this ad." right: "Kaiuku Keramiikka, Helsinki. Two people. They have not seen it." | V1 | The track cuts dead on the freeze: 12 frames of true silence, then the voice, dry, close. Under it only a low room tone. |
| 0:11.5 to 0:14.0 | The frozen ad slides to the left third. The wordmark sets on the right with the one sentence under it. | "Greenlight" then "Our agents find a business, make its ad without being asked, and sell it to the owner." | V2 | One soft kick on 0:12.0 and on 0:13.0 (the film's pulse arriving). |

**JAW DROP 1, 0:08 to 0:10.** Why it works: the judge has just watched 8 seconds of a finished ad and judged it as an ad, with no warning that it is ours. The silence and the sentence change what they saw after the fact. Every later scene answers the question this plants: how.
**Creativity is earned at 0:08**: the idea itself (make first, ask after) lands in one line over a frozen frame.

---

## s2. One, in detail: how that ad came to exist. 0:14 to 0:52 (38 s)

The Kaiuku ad stays on screen the whole scene as a 304x540 tile in the lower left corner, muted, looping. Everything else is what it was made from.

| time | picture | words on screen | voice | sound |
|---|---|---|---|---|
| 0:14.0 to 0:21.0 HUNT | Real Keenable calls on Kaiuku, set as lines of type, one per beat then faster: the query or URL exactly as sent, and the page that came back sliding in behind each line as a real screenshot (kaiuku.fi shop, the momono stockist page, the Design Joulu exhibitor list, the Facebook page with "Not yet rated (0 reviews)"). Lines come from RUNS/biz/kaiuku/deep/keenable_log.jsonl; pages from deep/raw and deep/assets. 12 lines readable, the rest stream to the count. | top left small: "Keenable" then the count climbing to "(KAIUKU_CALLS) calls on one studio" and the four kinds as they occur: search, fetch with schema, time machine, Meta Ad Library | V3 | Film score enters on 0:14.0: kick and a muted bass, 120 BPM. One dry tick per call line, on 16ths when they speed up. |
| 0:21.0 to 0:27.0 WHAT THE HUNT FOUND | The Meta Ad Library, read through Keenable: Kaiuku's own (KAIUKU_OWN_ADS) ads this year laid out as their real stills in three rows (deep/assets, evidence d36), every one a photo; an empty slot at the end with a thin outline in 9:16. Then one verbatim line with its source, large: the stockist's ad caption (d28), Finnish with the English under it. | "(KAIUKU_OWN_ADS) ads in 2026. 0 video." then: "Oma suosikkini on kultasilmäinen Jänö" / "My own favourite is the gold-eyed Jänö" with the source line "Brinkka, Turku, ad caption, 29 May 2026 (not a customer review)" | V4 | Bass drops out for the quote (one bar), a single piano note under the Finnish line. |
| 0:27.0 to 0:33.0 PLAN | The concept cards deal in from the right, each with its real title and one-line idea, and the judges' marks land on each card as small numbers under the judge's name (owner, thumb, truth), with one verbatim weakness line from a judge on a losing card (e.g. the thumb judge on "Delicious, They Said": "Frame 0 is black text on a white card, which reads as an ad and has nothing physical to stop a thumb."). The losers dim; the winner stays and its green score holds. Source, in order of preference: RUNS/biz/kaiuku/plan/PLAN.md with its five concepts and three judges once the plan stage has run on Kaiuku (not there at 11:47 UTC); until then RUNS/biz/kaiuku/director/concepts.json (three concepts at 11:47: "Delicious, They Said", "Light Crosses Glaze", "Kiln Carousel") and director/judges.json (scores per lens). The cards on screen and V5 follow whichever file is used: five and three only if the file has five and three. | the real titles; the judges' names; the scores as in the file; one judge's sentence verbatim | V5 | A card snap per deal (5), three soft stamps per card rolled fast, one clean tone on the winner at 0:32.0. Hi-hats enter. |
| 0:33.0 to 0:41.0 MAKE | Left half: the film agent's code for the kiln scene scrolling at reading speed (the real Remotion composition from RUNS/biz/kaiuku/studio/film/, 2 s). Then full frame, 9:16 centred and doubled side by side: the grey low-poly Blender blockout of the kiln (studio prep kiln/kilnB blockout.mp4) plays; at 0:36.0 a vertical wipe crosses it left to right in 2.0 s and behind the wipe is the LTX control take (kilnB-s42.mp4), the same camera, the same door swing, now orange and real. It is the shot from 0:02 of the cold open. Hold the finished shot 1 s; the corner tile is at the same moment of its loop (sync the loop to this). | "Blender blockout" under the grey, "LTX-2 on a Verda B200, (LTX_SHOT_S) s" under the render; small: "arctic-ltx1" | V6 | Music opens up: full drums from 0:36.0. The wipe has a rising filtered noise that ends in the kiln's own door sound from the ad's effects track (RUNS/biz/kaiuku/studio/audio). |
| 0:41.0 to 0:46.0 CRITICS | The contact sheet of an early cut (RUNS/biz/kaiuku/studio/review/r2/sheet.jpg, or RUNS/review/films/kaiuku-r0.jpg) fills the frame; two critics' verdicts set over it as two short typed notes with their real must-fix lines and scores (RUNS/biz/kaiuku/critique.json and studio/review). The sheet flips: round 1, round 2, to the last round; the score ticks up; the word "passed". | "Critic A (score)" "Critic B (score)" one real must-fix line each, verbatim; "round (KAIUKU_ROUNDS): passed" | V7 | A paper flip per round. A low "no" tone on each send-back, the clean tone from the plan beat on "passed". |
| 0:46.0 to 0:52.0 REACH OUT | The message, set as a message: the Finnish DM from RUNS/biz/kaiuku/reachout.md in one bubble, the English under it, the ad's poster attached. First line large: "Katsoin Kaiukun 15 mainosta tältä vuodelta" / "I looked at 15 of Kaiuku's ads from this year". The price line visible. A plain stamp across the corner. | the message verbatim; stamp: "Shown here. Not sent." ; "EUR 99. EUR 79.20 if greenlit within 48 h." | V8 | Drums drop to kick only. No send sound: the absence is the point. |

**JAW DROP 2, 0:36 to 0:38.** Why it works: recognition. The grey box wipes into a shot the judge already watched and believed 34 seconds ago, so the technical claim (blockout, control take, real product kept true) needs no explaining; they see their own earlier belief being built.
**Keenable integration is earned at 0:14 to 0:27** (the calls as sent, four kinds named, the Ad Library finding that decides the pitch).
**Technical execution is earned at 0:33 to 0:46** (code, blockout into LTX on a B200, two critics, rounds), and again at 1:20 to 1:28 (the farm).

---

## s3. Sell: the owner's side. 0:52 to 1:08 (16 s)

One continuous phone capture in real time, no cuts inside the payment: RUNS/demo2/phone-kaiuku.mp4 (to capture on the live buyer page for kaiuku; the existing RUNS/demo/footage/phone.mp4 is the Kaffa page from 10:50 UTC and is the fallback). The phone is a clean 9:16 screen with rounded corners in the centre, no hand, no device chrome beyond the corners.

| time | picture | words on screen | voice | sound |
|---|---|---|---|---|
| 0:52.0 to 0:58.0 | The private buyer page opens: the Kaiuku ad plays with the watermark across it; under it the one reason line and one price and one button. | left of the phone, small: "the private page, (WEB_URL)"; right: "one price, one button" | V9 (first two sentences) | Music thins to bass and a pulse: this is the quiet scene. Phone taps as recorded. |
| 0:58.0 to 1:03.0 | Tap. The CREEM checkout, as it is, with the EUR 79.20 total after the 48 h discount. The test card goes in. Pay. | "CREEM checkout" and, in the accent colour, "sandbox payment" for the whole time the checkout is on screen | V9 (last sentence: "One CREEM checkout, sandbox today.") | Key ticks for the card. One bar of held breath (bass only) before the pay tap. |
| 1:03.0 to 1:08.0 | Back on the page. In the same shot the watermark wipes off the playing ad left to right, the download and the licence key appear under it. Push in slowly on the clean ad until it fills the frame height. | "paid" in green; "(WEBHOOK_MS) ms from return to paid"; "clean file + licence key" | V10 | The clean tone again (third time: winner, passed, paid: the film's own "greenlight" sound). The watermark wipe has a soft glass sweep. Music returns under it. |

**CREEM integration is earned at 0:58 to 1:05** (real checkout, real discount total, sandbox said twice, the unlock driven by the webhook in the same take).
**The demo is earned at 1:03**: an unbroken take from watermarked to paid to clean. Secondary gasp, not counted among the three.

---

## s4. Many: the same artefacts, multiplied. 1:08 to 1:44 (36 s)

Rule of the scene: nothing new is introduced. Each beat starts on the exact frame from s2 or s3 (same layout, same place on screen) and then the frame pulls back to show it was one of many. The cut rate doubles every 12 s. The music adds one layer per beat.

| time | picture | words on screen | voice | sound |
|---|---|---|---|---|
| 1:08.0 to 1:12.0 | The clean Kaiuku ad at full height. On 1:10.0 it steps to the left and a second finished film stands next to it (stadinpanimo), on 1:11.0 a third (xocolab), each starting on its own first frame. | "one" then nothing | V11 | Drums back in full on 1:10.0. A pitched hit per film that appears; the pitch rises by a step each time and keeps rising for the whole scene. |
| 1:12.0 to 1:20.0 HUNT x all | The Keenable call lines from 0:14 return in their column; the camera pulls back and it is one column of (DOSSIERS), the pages behind them tiling into a mosaic of real fetched pages (RUNS/biz/*/deep/assets, dossier screenshots). 1:15.0: two pages step forward side by side: kaffaroastery.fi as fetched by the Keenable time machine on 9 Feb 2016 next to the page of 29 Nov 2026 (RUNS/biz/kaffaroastery/dossier.json history[], deep/raw), a slow wipe between them. 1:17.5: verbatim lines with sources pass in three rows at reading speed for the nearest row: "The first roaster was a popcorn machine." (kaffaroastery.fi) ; "...a 'New England IPA' that knocked my (a native New Englander) socks off." (Tripadvisor review, Jun 2019, Stadin Panimo) ; "Shop will be updated as soon as the kiln has cooled off again!" (kaiuku.fi). | "(HUNT_BUSINESSES) businesses found" "(DOSSIERS) researched" "(KEENABLE_CALLS_ALL) Keenable calls" ; under the pair: "kaffaroastery.fi, 2016 | 2026, Keenable time machine" ; "(REVIEWS_READ) reviews read, each with its source" | V12 | Ticks become a 16th-note texture. Synth pad enters. |
| 1:20.0 to 1:28.0 MAKE x all | The kiln blockout/LTX pair from 0:36 returns, pulls back: a 4x2 field of pairs from other films (RUNS/biz/naritea/blockout/s1 with shots/s1.mp4, stadinpanimo pour, the others under RUNS/biz/*/blockout with their shots), all grey; one wipe crosses the whole field at once and they are all real. 1:24.0: the frames of the films as strips of 35 mm-style film running across the screen in six rows, frames landing out of order as chunks finish, and under each chunk in tiny edge-code type the machine that rendered it (arctic-ltx1, arctic-ft2 ... from RUNS/farm/jobs.jsonl). The six rows are the six machines. | "(GPU_COUNT) Verda GPUs, two of them B200" "(GPU_JOBS) GPU jobs" then "(FARM_REMOTION) render chunks on (FARM_CORES) cores, the same machines" | V13 | The field wipe gets the same rising noise as 0:36, eight voices wide. Bass moves up an octave. |
| 1:28.0 to 1:34.0 LEARN x all | Contact sheets of first cuts (RUNS/review/films/*-r0.jpg) fan across the frame with the critics' real must-fix lines pinned on them; the lines lift off the sheets and collect into a short list of rules, typed (REPO/brain/LESSONS.md, the real sentences). Beside them CREEM event names fall in as received in the sandbox (checkout.completed and the others in RUNS/creem/events) and a Keenable Monitor line per filmed business ("watching: Meta Ad Library, kaiuku"). One honest small line at the bottom. | "(MUST_FIXES) must-fixes from critics on (FILMS_REVIEWED) films became (RULES) rules" "CREEM events: the reward. Keenable Monitors: what happened after." small: "First LoRA on a Verda H200: (LORA_CLIPS) clips, (LORA_TRAIN_MIN) min, judged (JUDGE_AFTER) against (JUDGE_BEFORE) for the base. No gain yet; round two is training." | V14 | Paper flips in a roll. Hats double. |
| 1:34.0 to 1:40.0 SELL x all | The Kaiuku message from 0:46 returns, pulls back: (REACHOUTS) messages in their own languages, each with its film's poster and the stamp "Shown here. Not sent." Then two numbers, large, alone on black, cut on the beat. | "(REACHOUTS) messages written. 0 sent." then "USD (COST_PER_AD) to make" / "EUR 99 to buy" ; small: "median (MIN_PER_AD) min of work per ad" | V15 | Everything but kick and the rising pitch drops out for the two numbers. |
| 1:40.0 to 1:44.0 RISER | All of it (pages, grey boxes, sheets, messages) rushes back into a single 9:16 frame in the centre: the Kaiuku frog, the frame from 0:04. It holds, alone, on black, for the last second. | none | none | Riser over two bars. At 1:43.5 everything stops: half a second of silence on the held frog. |

**Business logic is earned at 1:34 to 1:40**: who is targeted and why (0:21, businesses that already run photo ads and no video), what it costs to make against what it sells for, and that the message is written and held, not sprayed.
**Technical execution, second time, 1:20 to 1:28**: the field of blockouts turning real in one wipe, and the render farm shown as film stock with machine names as edge codes (no bars, no gauges).

### CLEAN OUT POINT: 1:44.0 (frame 3120)
Picture: a single held 9:16 frame on black, no type. Sound: 0.5 s of silence ending exactly on the bar line, drop on the next frame. No voice line crosses it (V15 ends by 1:39). Anything can be cut in from frame 3120: the teammate's Times Square scene takes the drop that our wall would take, and since its screens play our ads the held frog becomes the first screen. The music from 1:44 on is delivered as a separate stem (15 s, drop on its first frame) so either ending sits on it. If Times Square is used, V16 and V17 can be laid over it unchanged or dropped; the film still closes.

---

## s5. All of them at once, on the drop. 1:44 to 1:59 (15 s)

| time | picture | words on screen | voice | sound |
|---|---|---|---|---|
| 1:44.0 to 1:50.0 | THE DROP. On the first frame the held frog is one tile among all of them: every finished studio film playing at once, three rows of 9:16 tiles (213x360 each, nine across), rows drifting slowly in opposite directions so the count need not fill a grid, each film on its own time. Built new for this film from RUNS/biz/*/studio/out/final.mp4 into RUNS/demo2/wall.mp4 (only films that passed the critics; never the early template ads). On each bar one tile swells to full height for 12 frames and returns: stadinpanimo's pour, xocolab's box, slurp's blue door, teetao's gold. | none for 4 s, then small bottom left: "all made today, 3 Dec 2026" | none (4 s of music only) | DROP on 1:44.0: full band, the pitch that has been rising since 1:10 resolves. Each swell ducks the music 3 dB for that film's own hit. |
| 1:50.0 to 1:55.0 | The wall keeps playing and dims to 40 percent. Two lines set over it, one per bar. | "(WALL_FILMS) films. Made today." / "Nobody asked for any of them." | V16 | Music holds the groove, no new layers. |
| 1:55.0 to 1:59.0 | Cut to near-black. The wordmark in green, the sentence, the price. Under it the three sponsors by what they did. Small credits at the bottom. The last tile left alive in the corner is the Kaiuku hare, still looping. | "Greenlight" / "Our agents find a business, make its ad without being asked, and sell it to the owner. EUR 99." / "Hunt: Keenable. Checkout: CREEM (sandbox today). GPUs and render farm: Verda." / small: "Open models and software: LTX-2, Wan 2.2, Blender, Remotion, ElevenLabs. No ad in this film was edited by a person. Nothing was sent to any business." / (WEB_URL) | V17 | Final hit on 1:56.0, the clean "greenlight" tone one last time, tail rings out to 1:59.0. |

**JAW DROP 3, 1:44.0.** Why it works: for 104 seconds the judge has been asked to believe in one ad; the half second of silence makes them lean in on that single frame, and the drop answers with every film at once, all moving, all different brands. Scale is not claimed with a number first: the number comes six seconds later, after the eye has already counted "many".
**The demo is earned a second time at 1:44**; **creativity** a second time at 1:50 ("Nobody asked for any of them").

---

## The three jaw drops
1. 0:08: the ad you just watched was ordered by nobody and its owner has not seen it. (Reframes 8 s the judge already believed.)
2. 0:36: a grey Blender box wipes into the kiln shot from the cold open. (Recognition does the explaining.)
3. 1:44: silence on one frame, then every film made today at once on the drop. (Scale seen before it is counted.)

## Where each criterion is earned
| criterion | second | by what |
|---|---|---|
| Technical execution | 0:33 to 0:46, again 1:20 to 1:28 | ad written as code, blockout into LTX on a B200, two critics and rounds; then the field of pairs and the farm as film stock |
| CREEM and Keenable integration | Keenable 0:14 to 0:27 and 1:12 to 1:20; CREEM 0:58 to 1:05 and 1:28 to 1:34 | calls as sent, time machine pair, Ad Library finding, Monitors as outcome signal; real checkout with the discount total, webhook unlock, events as reward |
| Business logic | 0:21 to 0:27 and 1:34 to 1:40 | target those who already run photo ads; USD to make against EUR 99; message written, held |
| Creativity | 0:08, 1:50 | make first, ask after |
| Demo | 1:03 and 1:44 | unbroken take from watermark to paid to clean; all films at once |

## Voice-over (186 words; limit 190)
One voice, close, dry, level. No rise at the ends of lines. Numbers are read from numbers.json at record time; if a value changes the line changes with it.

| id | starts | line | words |
|---|---|---|---|
| V1 | 0:08.5 | Nobody ordered this ad. The studio it is for does not know it exists. | 14 |
| V2 | 0:11.5 | Our agents found the business, made the ad, and put a price on it. | 14 |
| V3 | 0:15.0 | It starts as a hunt on Keenable. One hundred and twenty-six calls on one small studio. | 16 |
| V4 | 0:21.5 | Fifteen ads this year. All photos. No video. | 8 |
| V5 | 0:27.0 | Five strategists pitch a film. Three judges score them. One wins. | 11 |
| V6 | 0:33.0 | A film agent writes it as code. A grey kiln in Blender goes through LTX on a Verda B200. | 19 |
| V7 | 0:41.5 | Two critics send it back until it passes. | 8 |
| V8 | 0:46.0 | Then the message: here is a video I made for you. Shown here, not sent. | 15 |
| V9 | 0:53.0 | The owner opens a private page. One price. One CREEM checkout, sandbox today. | 13 |
| V10 | 1:03.5 | Paid. The watermark comes off. The file is theirs. | 9 |
| V11 | 1:08.5 | That was one. Here is the day. | 7 |
| V12 | 1:13.0 | Sixty-two businesses researched. | 3 |
| V13 | 1:21.0 | Every frame rendered on one hundred and sixty-four cores, on the Verda machines that run the models. | 17 |
| V14 | 1:29.0 | Every critic's note and every CREEM event comes back as a lesson. | 12 |
| V15 | 1:35.0 | Six dollars thirty-five to make. Ninety-nine euros to buy. | 9 |
| V16 | 1:50.0 | Twenty-four films, made today. Nobody asked for any of them. | 10 |
| V17 | 1:56.0 | Greenlight. | 1 |

Silences that must stay silent: 0:00 to 0:08.5 (the ad speaks for itself), 1:40 to 1:50 (riser, silence, drop).

## Music and sound
- One track, 120 BPM, cut so the drop is at 1:44.0. Shape: nothing of ours for 8 s (the ad's own track) / silence 0:08 / pulse from 0:14 / full drums 0:36 / thin for the phone 0:52 to 1:03 / back 1:03 / one new layer every beat of s4 with a pitch rising from 1:10 / riser 1:40 / silence 1:43.5 / drop 1:44.0 / final hit 1:56.0.
- One recurring sound, the clean tone: on the winning concept (0:32), on "passed" (0:45), on "paid" (1:03), on the end card (1:56). Four times, never elsewhere. By the third time the judge hears "greenlight" without being told.
- Effects on cuts: ticks on Keenable lines; card snaps and stamps in the plan; rising noise on both blockout wipes; paper flips on critic rounds; no sound on the unsent message; recorded taps on the phone; glass sweep on the watermark; a pitched hit per film in s4 and s5.
- Effects sit 4 to 6 dB under the music, voice 6 dB over it (the audio lane's rule in FILM_AGENT.md 5.5). ElevenLabs for voice, music and effects.

## Every number used, and where it is measured
Tokens marked NEW are not in REPO/demo/numbers.ts yet; values are as read at 11:43 UTC and will move.

| token | value now | measured from | used at |
|---|---|---|---|
| KAIUKU_CALLS (NEW) | 126 | rows of RUNS/biz/kaiuku/deep/keenable_log.jsonl (add dossier.keenable.calls if the hunt's first pass is counted; say which) | 0:14, V3 |
| KAIUKU_OWN_ADS (NEW) | 15, 0 video | RUNS/biz/kaiuku/deep/evidence.json d36 (Meta Ad Library through Keenable); same figure in reachout.md | 0:21, V4, 0:46 |
| concepts, judges, scores (NEW) | 3 concepts in director/concepts.json at 11:47; scores per lens in director/judges.json (thumb judge: 4 and 7 on the first two) | RUNS/biz/kaiuku/plan/PLAN.md when it exists, else RUNS/biz/kaiuku/director/concepts.json and judges.json | 0:27, V5 |
| LTX_SHOT_S | 11.6 | RUNS/gpu/usage.jsonl, median seconds of LTX shots | 0:36 |
| critic scores, KAIUKU_ROUNDS (NEW) | round 5 in status.json; check against the critics' files | RUNS/biz/kaiuku/critique.json, studio/review/, status.json .round | 0:41 |
| price | EUR 99 / EUR 79.20 within 48 h | SPEC.md 13:15 and 13:40 notes; the CREEM discount code | 0:46, 0:58, 1:34, 1:55, V15 |
| WEBHOOK_MS | 105 (Kaffa capture) | marks file of the phone capture: paid_at minus back. Re-measure in RUNS/demo2/phone-kaiuku.marks.json | 1:03 |
| WEB_URL | greenlight-arctic.fly.dev | RUNS/env/web_url | 0:52, 1:55 |
| HUNT_BUSINESSES | 250 | RUNS/hunter/candidates.jsonl, distinct | 1:12 |
| DOSSIERS | 62 | count of RUNS/biz/*/dossier.json, stand-ins excluded | 1:12, V12 |
| KEENABLE_CALLS_ALL (NEW) | 1255 in dossiers + 2637 rows in 13 deep logs | sum of dossier.keenable.calls plus rows of RUNS/biz/*/deep/keenable_log.jsonl (check for double counting before adding) | 1:12 |
| REVIEWS_READ | 255 | sum of dossier.reviews.length | 1:17 |
| history years | 2016 and 2026 | RUNS/biz/kaffaroastery/dossier.json history[].as_of (2016-02-09, 2026-11-29) | 1:15 |
| GPU_COUNT | 8 (two B200 180GB) | RUNS/gpu/machines.json | 1:20 |
| GPU_JOBS | 491 (498 rows at 11:43) | RUNS/gpu/usage.jsonl rows | 1:20 |
| FARM_CORES (NEW) | 164 | REPO/status/farm.md (200 cores on six machines, 6 left free on each); `bun factory/farm.ts status` | 1:24, V13 |
| FARM_REMOTION (NEW) | 1986 of 2310 farm jobs | RUNS/farm/jobs.jsonl, rows with kind remotion | 1:24 |
| MUST_FIXES, FILMS_REVIEWED, RULES (NEW) | 166, 32, 13 | last row of RUNS/brain/cycles.jsonl (cycle 8, 11:42 UTC); RUNS/brain/lessons.json | 1:28 |
| LORA_CLIPS, LORA_TRAIN_MIN | 26, 47.1 | RUNS/learn/summary.json | 1:28 small type |
| JUDGE_BEFORE, JUDGE_AFTER | 5.51, 5.46 | RUNS/learn/summary.json (24 held-out inputs) | 1:28 small type |
| REACHOUTS (NEW) | 18 | count of RUNS/biz/*/reachout.md | 1:34 |
| COST_PER_AD | USD 6.35 | `bun pipeline/gl.ts stats`: cost_per_ad_real_usd_mean (RUNS/ledger.jsonl) | 1:34, V15 |
| MIN_PER_AD | 17.4 | same: minutes_per_ad_real_median | 1:34 small type |
| WALL_FILMS (NEW) | 24 studio finals on disk at 11:43 (20 businesses plus the creem, keenable, verda and boat films); numbers.json ADS_MADE says 27 from the old wall | count of the tiles actually in RUNS/demo2/wall.mp4, each a RUNS/biz/*/studio/out/final.mp4 that passed its critics | 1:50, V16 |
| "five strategists, three judges, two critics" | 5, 3, 2 by the briefs; Kaiuku's own files show 3 concepts at 11:47 | REPO/studio/briefs/; counted from the file shown at 0:27. If Kaiuku has no five-concept plan by the build, V5 becomes "Three concepts are pitched. The judges score them. One wins." (10 words) | V5, V7 |

## Open points for the director (found while looking)
- No RUNS/biz/*/plan/PLAN.md existed at 11:47 UTC, for any business. Kaiuku's director/concepts.json has three concepts, not five. The plan beat and V5 must show what the file holds; running the plan stage on Kaiuku before the build is the way to keep "five strategists, three judges" true on screen.
- RUNS/films/done.jsonl did not exist at 11:43 UTC; "passed the critics" has to be read from each film's own status or critique file.
- Kaiuku's status.json says round 5 while the brief says up to three critic rounds: V7 says "until it passes" and the screen shows the measured round count, whatever it is.
- The buyer-page capture for Kaiuku does not exist yet (the existing one is Kaffa, 10:50 UTC, before the page lost its pricing tiers). It is the one piece of footage s3 cannot do without.
- Time machine screenshots: dossier history[] has no image; the 2016 page must be rendered from the fetched HTML in RUNS/biz/kaffaroastery/deep/raw.
- CREEM event count: RUNS/creem/events holds 46 files while the brain cycle reports 81 test events. The film shows event names, not a count, until one source is agreed.
- Kaiuku has no customer reviews anywhere (DEEP.md section 2): the film never shows stars for it and labels the Brinkka line as an ad caption. The verbatim customer review with source in this film is Stadin Panimo's Tripadvisor line at 1:17.
- The first LoRA did not beat the base model (5.46 against 5.51). The draft says so in small type at 1:28 rather than hiding the learn stage or overstating it.
