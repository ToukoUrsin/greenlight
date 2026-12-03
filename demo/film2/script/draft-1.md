# Greenlight demo film, script draft 1 (angle: shock first)

Written 3 Dec 2026, about 11:45 UTC, from what is on disk now. 1920x1080, 30 fps, 117.9 s (3537 frames). Five scenes, contiguous. Voice-over 188 words.

**Logline.** You watch a good ad for a small ceramics studio. Then you learn nobody asked for it, nobody made it by hand, and the studio has not seen it; the rest of the film answers, in order, the four questions that fact raises.

**The one business.** The whole film follows one ad, Kaiuku Keramiikka (slug `kaiuku`), so every artefact the viewer sees belongs to the film they watched in the first 11 seconds. One short side step to Kaffa Roastery for the time machine, because Kaiuku's site has only one snapshot.

**Why Kaiuku opens** (I opened 8 contact sheets: ekberg, goodlifecoffee, kaiuku, kakkugalleria, piilola, slurp, stadinpanimo, leipomovayrynen):
- A stranger cannot look away from the objects: a glossy pink bubble cluster under the word "delicious", gold-eyed frogs, hare masks. Nothing else on disk is this odd.
- Every word in it is English (from kaiuku.fi/en), so a judge reads it at once. Most of the others are Finnish.
- It has the film's best cut built in: black kiln, door opens, drop at 4.5 s, flood to white on the magenta frog.
- The kiln shot is a Blender blockout pushed through LTX, so the "grey blocks become the shot you already saw" moment is real for this very ad.
- It fits the targeting rule: 15 photo ads in Meta's Ad Library this year, no video (evidence d36).
- Its reach-out is written and is the strongest on disk (RUNS/biz/kaiuku/reachout.md).
- Runner-up if the critics' ranking at 13:30 UTC says otherwise (director's 13:20 EET rule): leipomovayrynen (embers, black ground; Finnish text), then slurp. The script holds with any of them; s2 and s3 swap artefacts by slug.

**Look of the film.** One warm off-black ground. One artefact on screen at a time, large, as an object: a page, a photo, a message, a phone. Source line under each in small mono type (domain, date, evidence id). The camera moves from artefact to artefact; nothing sits in a panel, a tab, a table or a meter. The vertical ad always plays at full height (608x1080).

**Sound plan.** The cold open is the ad's own track (ElevenLabs, 112 BPM, marimba and dry percussion, its drop at 4.5 s). The film's score is written at the same 112 BPM (bar = 2.143 s) so the ad's music can come back on the phone in s4 without a clash. Scene cuts sit on bar lines. The film's own drop is at 0:53.6 (bar 25), on the blockout wipe. Voice is one calm speaker, dry, close, no music duck deeper than 6 dB.

---

## s1 · 0:00.0 to 0:19.3 · the ad, then the fact

Viewer's state going in: none. Coming out: "then who made it, and how did it know anything about this studio?"

| t | Picture | On screen | Voice | Sound |
|---|---|---|---|---|
| 0:00.0 to 0:11.0 | RUNS/biz/kaiuku/studio/out/final.mp4 from 0.0 to 11.0 s, full height, centred, black either side. No frame, no label, no logo of ours. Pink bubble cluster, kiln door opening on orange glow, the drop, the magenta frog, the three glaze cuts, the hares. | Only the ad's own words: "delicious", "as soon as the kiln has cooled off again!", "wall-art pieces", "self designed and produced glazes" | none | The ad's own mix at full level. Kiln door whoosh at 1.5 s, its drop at 4.5 s. |
| 0:11.0 | Hard cut to black in the middle of a bar. **JAW DROP 1.** | | | Music cut dead. 1.2 s of nothing but room tone. |
| 0:12.2 to 0:15.0 | Black. White type, one line at a time, set left, each line appears whole (no typing effect). | "Nobody asked for this ad." | "Nobody asked for this ad." | One low soft hit per line, nothing else. |
| 0:15.0 to 0:17.0 | Same. Line two under line one. | "Nobody made it by hand." | "Nobody made it by hand." | Second hit. |
| 0:17.0 to 0:19.3 | Line three. Behind the type, very dim, the frozen last frame of the ad (the hare mask) at 8 % brightness. | "The studio it is for has not seen it." | "The ceramics studio it is for has not seen it." | Third hit, and under it a single pulse begins at 112 BPM. |

Why jaw drop 1 works: for 11 seconds the judge has filed this as a real studio's ad and has already judged it as good. The black and the silence take that back. The shock is not "AI made a video"; it is that the customer does not exist yet. It only works if there is no title, no voice and no Greenlight mark before 0:11.

---

## s2 · 0:19.3 to 0:42.9 · how did it know them (Keenable)

Answers: "how did it know anything about this studio?" Leaves: "fine, it knows them; how does that become a film?"

| t | Picture | On screen | Voice | Sound |
|---|---|---|---|---|
| 0:19.3 to 0:24.5 | The real calls, as type. Lines from RUNS/biz/kaiuku/deep/keenable_log.jsonl scroll up fast in mono, one line per call (search query text, fetch url, schema name); every sixth line stops for 5 frames so it can be read. Behind them, the pages those calls returned slide past as tall page captures (RUNS/biz/kaiuku/deep/raw/). A small count in the corner runs to the real number and stops. | "Keenable" (word mark, small, top left, stays for the scene) · count "126 calls · one business" | "Our agents found the studio with Keenable. One hundred and twenty-six calls on this one business:" | Pulse plus a tick on each stopped line. Hi-hat enters at 0:21.4. |
| 0:24.5 to 0:28.5 | Three pages, one after another, each full screen for 1.3 s with one phrase lit in yellow marker: kaiuku.fi/en ("one ceramicist and one assistant", d1; "self designed and produced glazes", d2), the shop notice ("as soon as the kiln has cooled off again!", d3), the Design Joulu exhibitor list (d33). Each lit phrase lifts off the page and flies to the left edge, where the ad's matching frame waits as a small still. | Source line under each: domain · fetched 3 Dec 2026 · d1, d3, d33 | "its site, its shop, its fairs, Meta's Ad Library." | Paper slide on each page, soft click when a phrase lands on its frame. |
| 0:28.5 to 0:34.5 | Meta Ad Library page for Kaiuku Keramiikka (RUNS/biz/kaiuku/deep/raw/adlib2.md and its capture). The 15 boosts dated 5 Jan to 29 Nov 2026 lay out as a row of 15 photo cards with their start dates. A sixteenth slot at the end is empty, outlined, labelled "video". It stays empty for a full second. | "15 ads read · 5 Jan to 29 Nov 2026 · all photos" then "video: 0" · source: Meta Ad Library via Keenable, d36 | "Fifteen ads this year. All photos. Not one video." | Fifteen quick ticks on the beat grid (sixteenth notes), then a bar of held bass under the empty slot. |
| 0:34.5 to 0:37.0 | One honest card: the Facebook page line "Not yet rated (0 reviews)" (d38) full screen, then DEEP.md line 13 beside it: "Never show star ratings or 'customers say'." | "Reviews found: 0. So the ad quotes none." | none | Music thins to pulse only. |
| 0:37.0 to 0:42.9 | Side step, another business. Split screen: left, kaffaroastery.fi as it was (Keenable time machine, 9 Feb 2016, then 2017, 2018: RUNS/biz/kaffaroastery/dossier.json history[] and deep captures); right, the page today (29 Nov 2026). A year counter runs 2016 to 2026 as the left page changes. The line "Kahvin on tehtävä vaikutus." lights on the 2017 page and on today's page (d62, d10). Then one verbatim review slides over: "Rehellisesti sanottuna parasta kahvia mitä oon tähän mennessä juonut." with its English and its source (Aliza, verified buyer, own shop, d118). | "Kaffa Roastery · 2016 / today" · "same line on the site since 2017" · review with source line | "For a roastery, the same hunt read its site back to 2016." | Tape-rewind effect under the year counter, stops on the bar line at 0:42.9. |

Notes for the build: the count must be the count of lines in the log on the day of render. If the capture of the Ad Library page is text only (adlib2.md), set the 15 cards from the ad records in deep/evidence.json d36 with the real images in deep/assets; no invented thumbnails.

---

## s3 · 0:42.9 to 1:10.7 · how it was made (plan, make, critics; Verda)

Answers: "how does that become a film?" Leaves: "and then what, you send it to her?"

| t | Picture | On screen | Voice | Sound |
|---|---|---|---|---|
| 0:42.9 to 0:49.3 | Five concept cards fan out, each the strategist's real title and one-line idea from RUNS/biz/kaiuku/director/concepts.json. Three judge marks land on each (owner, thumb, truth) with the real scores from director/judges.json. Four cards drop away; the winner turns over and is the storyboard frame of the pink cluster. | Concept titles verbatim · judges "owner · thumb · truth" with scores · "1 of 5" | "Five strategists pitched the ad. Three judges picked one." | Kick enters. Card flicks on beats; a low thud as four drop. |
| 0:49.3 to 0:53.6 | The film as code: the real Remotion scene file from RUNS/biz/kaiuku/studio/film/ scrolls, full screen, large type, and the frame it draws assembles beside it line by line (the "delicious" hook). Not an editor window: only the text and the frame. | "A film agent wrote it as code." file name in small type | "A film agent wrote it as code." | Riser over two bars, up to the drop. |
| 0:53.6 to 1:00.0 | **THE DROP. JAW DROP 2.** Full screen: the grey low-poly kiln blockout (the Blender take behind prep kiln/kilnB-s42.mp4; pair it with RUNS/biz/kaiuku/studio/film/public/kiln.mp4). The door swings open in grey. A vertical wipe crosses left to right in time with the door: behind it, the same frames as the LTX render, orange glow, the exact shot from 0:01.5. Wipe runs once, then back half way and holds so both halves move together. | "Blender blockout" / "LTX-2 on Verda B200" · small: "LTX shot, median 11.6 s" | "The kiln started as grey blocks in Blender and became a shot through LTX on Verda GPUs." | Drop on 0:53.6: full kit and bass. The kiln whoosh from the ad itself is laid on the wipe. |
| 1:00.0 to 1:04.3 | The opposite rule. Her own photo of the magenta frog (deep/assets) and the ad frame side by side, a difference check sweeps across and finds nothing. Then two rejected takes flash with a red strike: the image-to-video takes that changed the bubbles and the frog (MAKING.md). | "Her photo. Untouched pixels." · "2 takes thrown out: they changed the product" | "The frogs are the studio's own photos, untouched." | Two short reject hits on the off-beats. |
| 1:04.3 to 1:10.7 | Critics. The contact sheet of round 0 (RUNS/review/films/kaiuku-r0.jpg) full screen; two critics' verdict lines are written over the frames they are about, verbatim from the critic files; their scores. Sheet flips to the next round, the marked frames change, score rises; flip again to the final sheet. In the last second, pull back: the final render as chunks landing from six machines (RUNS/farm/jobs.jsonl rows for this slug), shown as six strips of frames closing into one film. | Verdict lines verbatim · "critic A {score} · critic B {score}" per round · "round {n}" · "rendered on 164 cores, 6 Verda machines" | "Two critics sent it back until it held." | One snare per round flip. Music drops to bass and pulse on 1:08.6 to set up the quiet of s4. |

Why jaw drop 2 works: the viewer has seen the kiln shot once, believed it, and now sees it was grey boxes. Recognition does the work; no caption has to claim anything. It is also where the film's own music drops, so picture, memory and sound hit on one frame.

---

## s4 · 1:10.7 to 1:32.1 · the message and the sale (CREEM)

Answers: "and then what?" Leaves: "is this one lucky ad?"

| t | Picture | On screen | Voice | Sound |
|---|---|---|---|---|
| 1:10.7 to 1:18.0 | Near black. The reach-out, English version from RUNS/biz/kaiuku/reachout.md, set large as a message, three sentences arriving one at a time: "I looked at 15 of Kaiuku's ads from this year in Meta's Ad Library: all still photos, not one video. So I, an AI agent at Greenlight, made you a 17-second vertical video without being asked ..." The phrase "without being asked" is lit. A stamp sits top right the whole time. The Finnish original ghosts behind at 15 %. | Message verbatim · stamp "SHOWN, NOT SENT · 3 Dec 2026" · "EUR 99, or EUR 79.20 within 48 hours" | "This is the message our agent would send. Shown, not sent." | Almost silent: pulse only, one soft key per sentence. |
| 1:18.0 to 1:21.5 | The link in the message opens into a phone (real capture of greenlight-arctic.fly.dev/v/kaiuku, recaptured with demo/film/prep.ts phone for this slug). The ad plays on the phone with the watermark across it; its own music returns, low. Headline from reachout.md: "Made for Kaiuku Keramiikka, unasked. Every word in it is from kaiuku.fi." One price, one button. | Page as it is · "EUR 99" · button "Greenlight it" | "Ninety-nine euros, one CREEM checkout," | The ad's marimba, filtered, as if from the phone speaker. |
| 1:21.5 to 1:25.0 | Thumb taps. The CREEM checkout as it really is, "by Sandbox store" readable, total EUR 79.20 with the launch code. Pay. | "CREEM" word mark · "sandbox payment" in plain type beside the phone, not small | "a sandbox payment today." | Tap. Card click. One bar with the music held back. |
| 1:25.0 to 1:29.0 | **JAW DROP 3.** Back on the page. The watermark wipes off the playing ad left to right, the picture goes clean, the ad's music opens to full band on the same frame. Phone grows to full height; it is now simply the ad again. | "paid → clean in {WEBHOOK_MS} ms" (measured in the capture) | "The watermark comes off." | Filter opens on the wipe. One bright hit exactly on the first clean frame. |
| 1:29.0 to 1:32.1 | Under the ad, two things slide up: the download of the clean file and the licence key (real key from the sandbox run, middle characters dotted). | "clean 1080x1920 file" · "licence key" | "The clean file and the licence key are hers." | Two soft ticks. Bar line at 1:32.1. |

Why jaw drop 3 works: it is the same ad for the third time, and each time it has meant something else: a real ad, a pile of evidence and grey blocks, and now a product somebody owns. The watermark leaving is the only picture of a sale that needs no explaining, and nobody on our side touched anything between the message and the key.

---

## s5 · 1:32.1 to 1:57.9 · not one ad, and it learns · out point at 1:45.0

Answers: "is this one lucky ad?"

| t | Picture | On screen | Voice | Sound |
|---|---|---|---|---|
| 1:32.1 to 1:38.6 | The phone shrinks to the centre. Two threads leave it. Right: the CREEM events from the sandbox run as plain lines in order (checkout started, paid, discount used; RUNS/creem/events). Left: a Keenable Monitor on kaiuku.fi and on its Ad Library page, drawn as the empty sixteenth slot from s2 with a small eye on it, "watching since {date}". Both threads run down into one line of text: a real rule from RUNS/brain/lessons.json (for example BL-01, "Build every product shot as image-to-video from a real product photo ..."), then the scout's test as one line. | "CREEM: reward" · "Keenable Monitors: what she does next" · lesson verbatim · small: "targeting tested on the web as it was on 3 Dec 2025, 346 businesses (Keenable time machine)" · small: "LoRA fine-tunes on Verda" | "Each payment is the reward. Keenable Monitors watch what the business does next. The next ad starts from that." | Build begins: bass back, hats, a rising pad. |
| 1:38.6 to 1:45.0 | The lesson line becomes the first frame of another ad. Then the screen fills: finished studio films only (RUNS/biz/*/studio/out/final.mp4), each playing, vertical, first 3, then 8, then all, in a grid that is cut as film (tiles arrive on the beat, each on its own strongest frame). Kaiuku stays in the centre. One tile is a presenter cut if one is finished by render time, marked "AI-made presenter". | "24 films today" · "about $6.35 each to make" | none (music carries) | Full band. Tiles land on sixteenths. Last tile on the bar line at 1:45.0. |
| **1:45.0** | **CLEAN OUT POINT.** Full grid, every tile moving, music on a bar line with a one-beat gap, no voice across the cut, all of the story told. The Times Square ending can be cut in here: the grid of tiles match-cuts to screens playing the same ads. | | | One beat of air at 1:45.0 so either ending can start on a downbeat. |
| 1:45.0 to 1:52.5 | Our ending. The grid pulls back until the tiles are small points of colour, then they clear to black from the edges, leaving only the Kaiuku ad's end card small in the centre, then black. The one sentence, set as in s1, same type, same place. | "Our agents find a business, make its ad without being asked, and sell it to the owner." | "Twenty-four films today. Greenlight: our agents find a business, make its ad without being asked, and sell it to the owner." | Music falls back to the pulse and the three soft hits of s1, one per clause. |
| 1:52.5 to 1:57.9 | Black. Name, price, address. Then small type. | "Greenlight" · "EUR 99 · EUR 79.20 if greenlit within 48 h" · "greenlight-arctic.fly.dev" · small: "Hunt: Keenable. Sale: CREEM (sandbox payments in this film). GPUs: Verda." · smaller: "LTX-2, Wan 2.2, Blender, Remotion, ElevenLabs, All-In-One. No message was sent to any business. No real person appears." | none | Last hit at 1:52.5, tail rings out to 1:57.9. |

---

## The three jaw-drop moments

1. **0:11.0, the cut to black and "Nobody asked for this ad."** The judge has already accepted the ad as a real studio's work. The fact arrives after the judgement, not before it.
2. **0:53.6, grey Blender blocks wipe into the kiln shot from 0:01.5.** A shot the viewer believed turns out to have been boxes. Lands on the film's drop.
3. **1:25.0, the watermark wipes off on the phone after the CREEM checkout.** Third time the same ad plays, now owned. A sale with no person in it, shown in one picture.

## Where each judging criterion is earned

| Criterion | Second | What earns it |
|---|---|---|
| Technical execution | 0:53.6 to 1:10.7 | Blockout to LTX on Verda B200, the untouched-product check, two critics over rounds, the render landing from 6 machines and 164 cores |
| CREEM and Keenable integration | Keenable 0:19.3 to 0:42.9 (calls, schema fetches, Ad Library, time machine) and 1:32.1 (Monitors, backtest on last year's web); CREEM 1:21.5 to 1:29.0 (checkout, discount, webhook, licence key) and 1:32.1 (events as reward) | Both sponsors do work in two separate places, hunt and learn, sale and reward |
| Business logic | 0:28.5 (15 photo ads, no video: she already buys ads) and 1:10.7 to 1:18.0 (the message, the price, the 48 h line) | Who we pick, why now, what we ask, what it costs |
| Creativity | 0:11.0 | The product is an ad for somebody who never asked, and the film makes the viewer the first person fooled by it |
| Demo | 0:00.0 to 0:11.0 and 1:25.0 | The ad itself with no excuse around it; the sale as one wipe |

## Every number, and where it is measured

| On screen or spoken | Value now | Measured from | Token |
|---|---|---|---|
| Keenable calls on this one business | 126 | line count of RUNS/biz/kaiuku/deep/keenable_log.jsonl (the first dossier pass adds dossier.keenable.calls = 30; the film says 126 and means the deep hunt) | add FEATURED_KEENABLE_CALLS to demo/numbers.ts |
| Ads read in Meta's Ad Library | 15, dated 5 Jan to 29 Nov 2026, all photos, 0 video | RUNS/biz/kaiuku/deep/evidence.json d36, raw page deep/raw/adlib2.md | add FEATURED_OWN_ADS, FEATURED_OWN_VIDEO_ADS |
| Reviews found | 0 | RUNS/biz/kaiuku/DEEP.md line 13, evidence d38 | add FEATURED_REVIEWS |
| Time machine start year (Kaffa) | 2016 (9 Feb 2016) | RUNS/biz/kaffaroastery/dossier.json history[].as_of | HISTORY_FROM_YEAR |
| "on the site since 2017" (Kaffa tagline) | 2017 | RUNS/biz/kaffaroastery/deep/evidence.json d62, d10 | add |
| Concepts, judges | 5, 3 | length of RUNS/biz/kaiuku/director/concepts.json and judges in director/judges.json (check at build; change the voice line if not 5 and 3) | add PLAN_CONCEPTS, PLAN_JUDGES |
| Judges' scores | from file | RUNS/biz/kaiuku/director/judges.json | read at build |
| LTX shot time | 11.6 s median | RUNS/gpu/usage.jsonl | LTX_SHOT_S |
| Takes thrown out | 2 | RUNS/biz/kaiuku/MAKING.md (the two i2v takes that changed the bubbles and the frog) | add |
| Critics, rounds, scores | 2 critics; round count and scores not yet read | RUNS/review/films/kaiuku-r0, -r1 and RUNS/biz/kaiuku/studio/run.json; reachout.md says the final is round 4 | add FEATURED_CRITIC_ROUNDS, scores per round. The voice line says no number on purpose. |
| Farm | 164 cores, 6 machines | status/farm.md line 20 (200 cores, 6 left free per machine); this film's own renders 24 to 32 s each on 6 machines (MAKING.md line 47) | add FARM_CORES |
| Ad length | 17 s (17.0 s, 510 frames) | ffprobe RUNS/biz/kaiuku/studio/out/final.mp4 | add |
| Price | EUR 99, EUR 79.20 within 48 h | director note 13:40 EET; CREEM sandbox run charged EUR 79.20 with the launch code (status/creem.md line 33) | fixed |
| Paid to clean | 105 ms in the Kaffa capture; must be measured again in the Kaiuku capture | RUNS/demo/footage/phone.marks.json paid_at - back | WEBHOOK_MS |
| Backtest size | 346 businesses, as of 3 Dec 2025 | status/scout.md, RUNS/scout/backtest.json | add BACKTEST_N |
| Films today | 24 | numbers.json STUDIO_FILMS (RUNS/ledger.jsonl); 24 final.mp4 under RUNS/biz/*/studio/out at 11:42 UTC, 4 of them sponsor films. Decide at render whether the grid and the count include the sponsor films, and say the same number in both. | STUDIO_FILMS |
| Cost per ad | $6.35 | bun pipeline/gl.ts stats, cost_per_ad_real_usd_mean | COST_PER_AD |

Spoken numbers: one hundred and twenty-six, fifteen, 2016, five, three, two, ninety-nine, twenty-four. Each is in the table. If a value moves before render, the voice line is re-recorded for that sentence only.

## Voice-over, whole (188 words)

s1 (20): Nobody asked for this ad. Nobody made it by hand. The ceramics studio it is for has not seen it.

s2 (46): Our agents found the studio with Keenable. One hundred and twenty-six calls on this one business: its site, its shop, its fairs, Meta's Ad Library. Fifteen ads this year. All photos. Not one video. For a roastery, the same hunt read its site back to 2016.

s3 (49): Five strategists pitched the ad. Three judges picked one. A film agent wrote it as code. The kiln started as grey blocks in Blender and became a shot through LTX on Verda GPUs. The frogs are the studio's own photos, untouched. Two critics sent it back until it held.

s4 (33): This is the message our agent would send. Shown, not sent. Ninety-nine euros, one CREEM checkout, a sandbox payment today. The watermark comes off. The clean file and the licence key are hers.

s5 before the out point (19): Each payment is the reward. Keenable Monitors watch what the business does next. The next ad starts from that.

s5 after the out point (21): Twenty-four films today. Greenlight: our agents find a business, make its ad without being asked, and sell it to the owner.

## What has to exist before this can be cut (checked on disk at 11:44 UTC)

- Exists: kaiuku final.mp4 (17.0 s), DEEP.md, deep/evidence.json (63 items), deep/keenable_log.jsonl (126 lines), deep/raw pages, director/concepts.json and judges.json, reachout.md, studio/film/public/kiln.mp4 (the LTX take), contact sheets kaiuku-r0.jpg and kaiuku-r1 in RUNS/review/films, brain/lessons.json, RUNS/creem/events, Kaffa history 2016 to 2026.
- Missing or to confirm: the grey blockout video for the kiln (MAKING.md names prep kiln/kilnB-s42.mp4; find the Blender take next to it, or re-render the blockout on the farm); the two critics' verdict files for kaiuku (other slugs have studio/review/critic-1-A.md and -B.md; kaiuku's are not in that folder); a phone capture for /v/kaiuku (the one on disk is kaffaroastery); page captures as images for the Ad Library and kaiuku.fi (raw is markdown); a Keenable Monitor actually set on kaiuku (else the s5 line shows a business that has one); a finished presenter cut (optional tile).
- If the kiln blockout cannot be found: jaw drop 2 moves to a pair that is on disk (RUNS/demo/footage/blockout-1.mp4 and ltx-1.mp4, naritea s1; or kaffaroastery studio/shots s2), and the cold open should then be that business's ad only if it is a finished studio film. Kaiuku with a re-rendered blockout is better.

## Words kept out

Platform, tool, API product, dashboard, generate, agents buying: none on screen, none spoken. "Sandbox" is spoken at 1:21.5 and written at 1:21.5 and 1:52.5. No real person's face: the ads used have none (check the grid tiles one by one at render; ekberg shows a baker's hands and chest only).
