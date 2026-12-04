# High-production films: how ours were made, and how to make the best hotel and real-estate films

*Written 2026-12-04 14:55 EET (UTC+2) in Henri's session, after looking at the submitted demo film, the film2 workflow, the Stick With Me Sweets hero film, the studio, Blender, audio and editor lanes, Henri's quality synthesis of 3.12, and the real material of the three warm high-ticket prospects (Aurora Village, Hiiralankaari 24 with Snellman Sotheby's, Liisankatu 27 with Bo LKV). Sibling files: [LUXURY.md](LUXURY.md) is the brief the film agent follows for a luxury film, [FILM_AGENT.md](../FILM_AGENT.md) and [MOTION.md](../MOTION.md) are the brief and the motion kit for the social product ads, and [../sales/RENDER_AGENT.md](../../sales/RENDER_AGENT.md) is the runbook the build box executes.*

---

## 0. In short

Our best films did not come from more GPU time or longer agent runs. They came from four things, in this order of weight: the best real material the business has, one frame-accurate plan that every maker obeys, many cheap looks at stills and draft cuts before anything expensive is rendered, and a person who watches each round and says in plain words what is wrong. The AI is extraordinary at the parts people find tedious: making many variants in parallel, looking at every frame, putting a word on screen on the exact frame its spoken word starts, checking every line against its source. It is unreliable at taste (our critics did not even agree with each other) and dangerous when it invents material (a generated room in a listing is a false statement about a property). So a high-production film is built by aiming the AI at variety and precision, and keeping taste with a person and truth with the source.

The process for any high-production film, detailed in section 6:

1. Measure the reference: the client's own films and the best of the genre, in numbers.
2. Count the material: what real footage and photographs exist, and at what quality. This sets the ceiling, the route and the length.
3. Compete on ideas while ideas are cheap: three short treatments with key stills, judged from different seats and by Henri.
4. Write the plan in frames: every shot with its source, its move and its length on the music's grid, the music's shape, and binding look rules.
5. Sound first: compose to the plan's shape, measure the grid, then cut.
6. Make shots in parallel, two or more takes each down the material ladder, every generated take checked against its source.
7. Assemble as a timeline over cached shots, so a whole variant is one 20 to 35 second render.
8. Look before you show: stills of every beat, motion strips, both frames at every cut, fix the three worst things, again.
9. Human rounds: two variants per round, plain notes, at most six fixes, two or three rounds.
10. Masters: every format and length the client uses, 4K from the source, their brand bookends, loudness measured.

For hotels and real estate the same machine runs with the genre's own grammar (section 7), and the material ladder decides almost everything: their own footage first, their own photographs moved truthfully second, generated motion only where a side-by-side check shows nothing was added.

---

## 1. What was looked at

| What | Where | What it showed |
|---|---|---|
| The submitted demo film (1:59.6) | YouTube `P3LC1HuPmq8` (unlisted); master on the box at `/bulk3/runs/arctichack/demo/out/tomorrows-studio-submission.mp4`; project `demo/film/` | Explainer built from real files, measured numbers, voice and a beat-locked score (section 2.1) |
| film2, the Remotion demo film | `demo/film2/` (README, SCRIPT.md, PLAN.json, `script/` with four drafts and three judges) | The multi-agent workflow: drafts, judges, director's cut, parallel scene builders, sound designer, assembler (section 2.2) |
| The studio films (about 900 last night, about 30 on 3.12) | `studio/README.md`, `studio/FILM_AGENT.md`, `studio/MOTION.md`, `status/studio.md`, `status/pipeline.md`, `pipeline/README.md` | One film agent writing the film as code, a critic, revise rounds (section 2.3) |
| The hero film, Stick With Me Sweets | `https://tomorrowsstudio.com/media/swmsweets/final.mp4` (1080x1920, 20.0 s), wide preview on `greenlight-arctic.fly.dev/m/swmsweets/preview-16x9.mp4`; notes in `status/INTEGRATION.md` (14:37 UTC on 3.12) and `SPEC.md` (16:45 and 16:57 EET notes) | Rounds run by a producer with Touko's notes (section 2.4) |
| The all-3D Blender film | `/bulk3/runs/bonkers/` on the box (not reachable from here; the pitch screen no longer serves it) | Described in `demo/PITCH.md` and `status/world-finale.md` (section 2.5) |
| The tool lanes | `blender/README.md`, `status/blender.md`, `audio/README.md`, `status/audio.md`, `editor/README.md`, `status/ltx-serve.md`, `status/farm.md` | What each tool does and what it costs (section 3) |
| Henri's quality synthesis | `ideas/pre-video-pipeline/strategy-and-film-evidence.md`, `quality-and-robustness.md` | The measured findings (section 4) |
| Snellman Sotheby's films | Their YouTube channel `UCUDafZp-yXwW6d-amvxoebQ`: the Hiiralankaari 24 film `OpiBtrHXlNU` (1:00, 26.9.2025) and the Loviisa villa cut `DFXYyYgbBYI` (15 s) | Their house style, in numbers (section 7.2) |
| Bo LKV listing Liisankatu 27 | `https://bo.fi/kohde/bo20255930/` | About forty photographs at 6720x4480, no video (section 8.3) |
| Aurora Village | `https://www.youtube.com/@AuroraVillageIvalo` (21 films), `https://mediabank.auroravillage.fi` (403 to a plain request) | Their own 4K winter film and real northern-lights footage (section 8.1) |

---

## 2. How our best films were actually made

### 2.1 The submitted demo film (HyperFrames, data-driven)

What it shows, from a frame sheet at one frame every two seconds: a finished ad (Rye Chocolates, "SHARP rhubarb") plays first with nothing around it; a hard cut to black and three lines, "Nobody asked for this ad. No human made it. The business hasn't seen it yet."; the Tomorrows Studio name; the wall of films; Kaffa Roastery's research as real pages (their site across the years, the reviews); grey Blender blockouts wiping into the real shots they became; the sponsor films; a wall of 35 films; the phone sale with the watermark coming off; the measured numbers (2,844 ads studied, 507, 417, 90; "Made today. Measured. 35, 415, 1,409, EUR 99"); the Verda machines and the fine-tune; the end card. Ink ground, paper type, a green accent only for "live" and "paid".

How it was built (`demo/README.md`):
- **One file holds the cut.** `demo/film/film.json` has the scene starts, every word on screen, 20 footage slots (each slot names the command that fills it), and the sound levels. `vo-lines.json` holds the voice.
- **Slots are filled from the run data, never drawn.** `bun demo/film/prep.ts ad SLUG SLOT`, `prep.ts wipe SLUG s2 2` (blockout and real take side by side), `prep.ts frame`, `prep.ts wall --studio` (a 4K grid of the studio finals), `prep.ts lora` (base model against the fine-tune, same input and seed). An optional slot that is missing is left out of the layout, never shown as a placeholder.
- **Numbers are measured, not typed.** `bun demo/numbers.ts` reads the ledger, the dossiers, the GPU usage and the learning summary into `numbers.json`; the build prints any number the film shows that is still unmeasured.
- **The build ties everything to sound.** `build.ts` snaps scene starts to the measured beat grid, times every on-screen fact to the spoken word it belongs to (from the voice's word timestamps), puts the wall on the music's drop, and ties the watermark moment to the `paid_at` mark of the phone capture.
- **The build refuses to lie.** `bun demo/film/build.ts --strict` exits 1 while a required slot is missing, a stand-in is in, or a shown number is unmeasured; `render.sh delivery` runs it first and stops.
- **Voice, music and effects** come from ElevenLabs through `demo/film/tools/el.ts` (`tts`, `music` from `music-plan.json`, `sfx` from `sfx.json`), measured by `tools/beats.ts` (BPM, grid, drop, effect peaks). A generated bed shorter than the film is extended by repeating bars on a bar line.
- **Render:** `npx hyperframes@0.9.104 check demo/film`, stills with `snap.sh`, `render.sh draft` (about 4 minutes), `render.sh delivery` (final plus a web copy at -15 LUFS).

What made it good: everything on screen is a real artefact, and the build enforces it; sound decides timing; one file is the single source of truth, so a change of a number or a slot is one rebuild.

### 2.2 film2 (Remotion, a multi-agent workflow)

The director's workflow `greenlight-demo-film` (3.12, 11:45 UTC) made a second film from zero, and its process is the best model we have of how agents should make one high-production film together:

1. **Four script drafts**, each from a different angle (`demo/film2/script/draft-1.md` to `draft-4.md`).
2. **Three judges from three seats**: the viewer (a stranger on YouTube, sound on, no context), the maker, and a hackathon judge (`judge-viewer.md`, `judge-maker.md`, `judge-judge.md`). Each ranked all four drafts with a score and one line, read none of the other judges, and checked the drafts' claims against the files on disk. The viewer's verdict is typical of what a good judge gives: "Draft 1 is the only draft where each scene answers the question the last one left in my head", with four named grafts from the other drafts.
3. **A director's cut** (`SCRIPT.md`): draft 1's spine with the best single idea of each other draft grafted on, and every problem the judges named listed with what the script does about it (a false number cut, a missing file swapped for one that exists).
4. **One plan in frames** (`PLAN.json`, which wins over SCRIPT.md): 1920x1080, 30 fps, 3,540 frames; five scenes with beats in frames, each beat with its picture, its words and its source file; the music's shape (120 bpm, three drops at named frames, three silences); the voice lines with their frames; and a theme whose rules are binding: colour rules ("ground is ink everywhere; our words are paper"; green only for live, paid or go), a layout rule ("one artefact on screen at a time, large, as an object; nothing in a panel, tab, table, card grid or meter"), and motion rules (every cut and landing on the 15-frame beat grid, type whole or by masked line, between artefacts hard cuts or one camera move, inside an artefact the camera never fully stops).
5. **Five scene builders in parallel**, each owning only `src/scenes/<id>/` and `public/<id>/`; shared files read-only; a builder who needs a shared change writes `RUNS/demo2/<id>/NEEDS.md` and works around it. A **sound designer** delivers one `mix.wav` of exactly the film's length. An **assembler** joins.
6. **Looking is mandatory**: `tools/stills.sh s3:120 s3:300` takes stills of any frames in one farm bundle (22 s for five); "a scene is not done until its builder has looked at a still of every beat". Renders only on the farm.

What made it good: competition at the cheapest stage (scripts), judges from different seats instead of one score, one binding plan, strict ownership so parallel work does not collide, and looking at stills before rendering.

### 2.3 The studio films (one film agent per film)

`bun studio/cli.ts film SLUG --minutes N --note "..."` starts a headless agent (Fable 5.2 by default in the docs; the code fell back to Opus 5.5 on 4.12 at 00:40 UTC when the Fable seats ran out, `studio/cli.ts` `MODEL_DEFAULT`) that writes the film as a Remotion project in `RUNS/biz/SLUG/studio/film`, renders it on the farm, looks at its own frames and fixes them inside a time cap. Its brief, `FILM_AGENT.md`, is the craft: one look taken from the business's own site (their colours by painted area, their fonts, their button radius), sound first (music composed with a drop, beats measured, cuts on beats, every effect's peak on its cut frame), a structure per kind of ad, five routes per shot (Remotion type and captures, a finished Blender shot, a Blender blockout turned real by LTX control, image-to-video from their photo, a moving still), and a look loop (`look.ts` sheets, cut pairs, motion strips). `MOTION.md` is the motion kit for social ads, distilled by four scouts from 48 real ads that ran 30 days or more. A critic (`director/cli.ts critique`) scores, and `gl make` runs revise rounds on the critic's notes until the pass score or the round limit.

Last night this line made about 900 films at a median of 20 minutes each, passed at a critic score of 7 or more. They are good social product ads. They are the wrong genre for a lodge or a villa (section 7), and that is not a matter of more minutes.

### 2.4 The hero films (a producer, rounds, a person's notes)

Stick With Me Sweets (swmsweets), Driftaway Coffee and Phillips Chocolates were made as hero films for the pitch: a hero producer agent per film, a long composed music track, critics each round, and Touko watching each round. Producer reports put round 1 at an honest 8.0 where earlier critics had scored 6.4 to 7.2.

What the swmsweets film is (20.0 s, sheet at one frame a second): a macro of a painted bonbon dome with their script logo writing itself on; "We make artisanal chocolates" over it; rows of bonbons, "in small batches, entirely by hand." with the accent words in their yellow; a product shot of their boxes on teal, "Handcrafted luxury"; a hand placing a bonbon into a yellow box, "bonbons, edible works of art"; their tree gift box on green, "Unforgettable gifts."; a customer's quote on white over a row of cut bonbons; boxes from above, "Shipping nationwide, with daily local delivery"; the end card over moving bonbons with the script logo, "Artisanal Chocolates", the address and the site. Eight shots: four LTX-2.5 full takes made from their own product photographs, four motion design. The words follow the voice-over word by word in a warm serif.

The notes that moved it (SPEC.md, 3.12): 16:45 EET, "the END CARD is the last frame before the payment and it is the weakest frame: make it the strongest; the opening logo cannot be read; type on the wide film at least 150 px"; 16:57 EET, after Touko said "a bit like zoomed in somehow and not perfect": "wider framing, air around the product, whole boxes inside the frame, no take scaled above 1.0, at most one macro shot, at least one establishing shot".

What made it good: every scene is a moving picture of their real product, and the person's notes, which were about framing and the end card, not about rules, did what the critics' scores did not.

### 2.5 The all-3D film

A separate thread made a 36-second all-Blender film for Stick With Me Sweets: Earth from orbit, a dive to Mott Street, ending on the bonbon box (`/bulk3/runs/bonkers/final/film.mp4`, a 16.5 s cut `film-short.mp4`, effects stem `edit/audio/stem_sfx.wav`). It closed the pitch with "we told the pipeline to go all out and here is the video it made". Its code and notes are on the box, not in the repository. It shows that a fully authored 3D film is within reach when one film deserves it; it is not the route for a property, where the real place is the point.

### 2.6 The trace: where each film's history lives

Everything an agent did is on the box, per film:
- `RUNS/biz/SLUG/studio/`: `prompt.md` (the exact brief the agent got), `agent.*.jsonl` (the full transcript: every tool call and every look), `progress.json` (the shot plan as it changed), `MAKING.md` (the agent's own account: the look, the idea, a table of every second with its source and evidence, the music prompt and cut list, what failed, timings), `film/` (the Remotion source), `audio/` (music, beats, `cuts.json`, mix), `blender/`, `review/` (its own stills), `out/`, `result.json` (the ledger line).
- `RUNS/review/studio/SLUG/r1.jpg, r2.jpg ...`: the contact sheet of each round, and the blockout and LTX pairs.
- `RUNS/biz/SLUG/critique.json` and `director/`: the critic's verdicts.
- `RUNS/biz/swmsweets/hero/`, `RUNS/biz/store-driftaway/hero/`: the hero rounds, the long music, the stage cuts.
- `RUNS/demo2/` and `RUNS/review/demo2/`: film2's masters and stills; `RUNS/demo/` the submission film's footage, voice, music and effects.
- `RUNS/ledger.jsonl`: one line per stage per run, with seconds, GPU seconds, tokens and list price.

A producer starting a new high-production film should read the trace of the hero films first: their `MAKING.md`, the round sheets, and the notes that changed them.

---

## 3. The toolbox

| Tool | What it is for | How it is called | Measured |
|---|---|---|---|
| Remotion + the kit | Writing the film as code: type, captures, assembly, transitions, the timeline | Project from `studio/scaffold`; kit in `studio/scaffold/src/kit` (MaskReveal, Captions, Plate, Parallax, LightSweep, PushTo, Whip, MatchCut, EndCard, SplitStack, `picture/cutout.py`); render `bun studio/tools/render.ts WORK/film OUT.mp4 [--comp FilmWide] [--draft]` | A 16 to 20 s film renders on the farm in about 16 to 35 s (12 chunks on 6 machines, PSNR 54.6 dB against a box render) |
| HyperFrames | Data-driven films from HTML compositions; the right tool for a templated series | `npx hyperframes@0.9.104 check|render`; see `demo/film/` | Draft render about 4 min for 2:00 |
| Blender: blockout | Layout and camera as grey blocks, plus depth and edges, to steer LTX control | `bun blender/cli.ts blockout --preset P --product cup --palette ... --out DIR` (15 presets) | About 11 s a blockout |
| Blender: hero shot, logo sting, label-true composite | Finished Cycles shots where the real product must stay pixel-exact; a 3D logo | `bun factory/farm.ts blender --gpu --out DIR/ -- -b -P scene.py ...` on the RTX PRO 6000 (arctic-cycles) | 3.9 s a 1080x1920 frame at 48 spp; about 2 s a frame aggregate with 6 jobs |
| LTX-2.5 full (22B dev, two stages, 30 steps, native 1080p) | Moving pictures from a real photograph (i2v) or from words (t2v) | `bun factory/shots.ts --engine ltx25 --mode i2v --image P --prompt "..." --seconds 4 --aspect 9:16|16:9 --out F [--seed N] [--priority high]` | Warm 4 s shot: B200 60 to 62 s, H200 80 to 110 s; USD 0.09 spot, 0.18 on demand |
| LTX-2.3 control | A real-looking shot that follows a blockout's camera and depth | `--engine ltx --mode control --control blockout.mp4 --depth depth.mp4 [--image PACKSHOT]` | 15 s of GPU for a 1080p 4 s shot |
| ElevenLabs through the audio lane | Music composed to a shape, effects, voice | `bun audio/cli.ts score|grid|sfx|mix|verify`; voice `bun factory/talk.ts --text "..." --voice-only --out F.wav [--lang fi]` | `verify` puts every effect peak within one frame of its cut (worst measured 3.4 ms) |
| All-In-One | Beats, downbeats, drops of a track | inside `audio/cli.ts score` and `analyze` | |
| look.ts | Seeing the film: sheets, exact frames, cut pairs, motion strips | `bun studio/tools/look.ts VIDEO OUT [--n 24 | --at t1,t2 | --cuts cuts.json | --motion cuts.json]` | Seconds |
| editor check | Holds, near-black frames, technical faults | `bun editor/cli.ts check FILE` | Seconds |
| upscale4k | 4K copies with Real-ESRGAN on an NVENC GPU | `bun factory/upscale4k.ts --slugs S --machine NAME` | Needs an RTX PRO 6000 (H200 and B200 have no NVENC) |
| capture.ts | A site as sharp screenshots, its colours, fonts and words | `bun studio/capture.ts URL OUT --pages N` | |
| The farm | Every heavy CPU job off the box | `bun factory/farm.ts exec|ffmpeg|remotion|blender ...` | Only exists while the GPU machines are up |

---

## 4. What we know, and how sure we are

- **The source material sets the ceiling.** Kakkugalleria and Kukka Garden went through the same pipeline; one had art-directed studio photography and one had phone snapshots, and the films differ by exactly that much. Seen in twelve films and two more in the robustness file. *T15 A60, cold.*
- **Our critics are not a reliable judge of taste.** The four passes of 3.12 all name judge validity as the bottleneck; independent judges agreed on 0 of 8 films. Every selection machine (tournaments, ratchets, kill bars) is exactly as good as its selector. A person releases films. *T20 A75.*
- **Judge the cheapest artifact that can already fail.** In order: the brief, the script or treatment, the opening, the draft cut on the real music, and only then the finished film. film2 did this with scripts and it worked. *T20 A55.*
- **A person's plain notes per round move a film more than critic scores.** The hero films went from 6.4 to 7.2 to about 8.0 over rounds whose decisive notes were Touko's ("too zoomed in", "the end card is the weakest frame"). *T25 A60.*
- **Real footage of the business is the ceiling route.** *T40 A75 in Henri's synthesis; for the three high-ticket films the footage exists (Aurora, Hiiralankaari) or the photographs are exceptional (Liisankatu), so for them it is warmer.*
- **Best-of-N pays only after the per-attempt hit rate is up.** The studio route hit 1 in 14 over the 7.5 bar on 3.12 (31 attempts for 90 % certainty); the template route 9 in 17. Filter material before running tournaments. *T20 A50.*
- **A generated take can invent.** Invented product was the fault in 19 films on 3.12; labels hold while they stay the size they have in the photo and garble when the camera moves close. Every generated take is compared with its source at the first, middle and last frame. *T10 A50, cold.*
- **Not yet known:** whether LTX-2.5 keeps architecture true over a slow 4-second move: the window count, the ceiling plaster, the art on the walls. Every test so far was a product on a table. *T40; the first test is in section 10.*

---

## 5. The generator: what makes a film high-production

Looking across the four films that worked, the same structure shows up each time:

1. **The best real material, chosen by looking.** The hero film is their real bonbons moving; the demo film is real pages and real shots; the weakest films are the ones built from weak photos.
2. **One plan everyone obeys, in frames.** `film.json` for the demo film, `PLAN.json` for film2, `cuts.json` and `plan.ts` for a studio film. The plan carries the music's grid and the voice's word times, so the cut is decided by sound and every word lands on purpose.
3. **Cheap looks before expensive renders.** Stills of every beat, then a draft, then the full render. A whole variant is a 20 to 35 second render once the shots are cached, so variants are nearly free.
4. **Competition where it is cheap, and judges from different seats.** Four drafts and three judges at the script stage; never one absolute score as the gate.
5. **A person's eye on each round**, with notes in plain words, turned into a short numbered list of fixes.
6. **Truth enforced in code.** The strict build, the evidence for every word in `MAKING.md`, the hard blocks of the critic.

What the AI does best in this: making many variants at once, looking at every frame without tiring, exact sync, verbatim checks, and keeping a 3,540-frame plan consistent across five builders. What it does worst: deciding what is beautiful, and resisting the urge to fill a gap with something invented. The process puts each where it is strong.

---

## 6. The process for any high-production film

Times are for one 15 to 20 second film with a producer agent and the eight LTX GPUs.

### Step 1. Measure the reference (10 minutes)
Find the client's own recent films and two or three of the best in the genre. For each, measure: length, number of shots and median shot length (`ffmpeg -vf "select='gt(scene,0.25)',showinfo"` finds hard cuts; none found means dissolves, so count shots from a one-frame-a-second sheet), transitions, where text and logos appear and how big, whether there is voice, the music's tempo and character, the colour (bright and neutral or graded). Write it as a table. This is the house style the film must sit inside. Section 7.2 is this step done for Sotheby's.

### Step 2. Count the material (10 minutes)
List every real source: their footage (site hero video, YouTube, Vimeo, media bank), their photographs (count, resolution, portrait or landscape, consistent set or mixed), drone shots, logos and fonts. Make one sheet per source and look. Write a material score: is there enough to carry the planned length with real pictures? If not, the film gets shorter, or the gap is named before any generation. The source sets the ceiling; this is where the ceiling is read.

### Step 3. Compete on ideas while they are cheap (15 to 20 minutes)
Three treatments from three angles, each one paragraph plus six key frames taken from their real material (no generation yet), with the order of shots and the music in words. Judge them from three seats: the buyer (would this make me want to be there?), the brand owner (would I publish this under my name today?), and a stranger scrolling (does the first second stop me?). Henri picks or grafts. A bad idea dies here for the cost of a paragraph.

### Step 4. The plan in frames (10 minutes)
One file the makers obey: total frames; every shot with its source file, in and out point or photograph, the camera move in words and numbers (direction, travel in percent, ease), its length on the music's grid, its transition; the music's shape (tempo, where it swells, where it resolves, the exact end); any words, with their frames and size; the look rules (grade, type, safe area, logo placement). For a series, this file is the template and only the slots change.

### Step 5. Sound first (10 minutes, in parallel with step 6)
Compose the music to the plan's shape with the audio lane (`bun audio/cli.ts score` with the brief in words, or `studio/tools/audio.ts music` for a free prompt), measure the grid, and move the plan's cut points to the music's phrases. For a calm film the cut sits on phrase starts, not on every beat. Effects and room tone go on what is seen, each a few frames before its picture.

### Step 6. Shots in parallel, down the material ladder (20 to 40 minutes)
For every shot, take the highest rung that works:
1. Their own footage, the best seconds of it.
2. Their photograph moved by the video model: image-to-video with one slow camera move and one physical motion, two seeds, `--priority high` for a live film.
3. Their photograph with real depth parallax: depth map, the photograph projected onto it, a small camera move (section 10, door 1).
4. Their photograph with a slow push or drift on the full-resolution file.

Every generated take is checked against its source before it is kept: first, middle and last frame next to the photograph; nothing added, nothing removed, no warped lines, no changed text. A take that fails drops to the next rung. Never a generated room, view, building or product that is not in their own picture.

### Step 7. Assemble over cached shots (10 minutes)
The timeline is code over finished shot files (Remotion, or HyperFrames for a templated series). Variants are then cheap: a different order, length or opening is one 20 to 35 second render. Make two cuts for the first round on purpose (for example calm 2.5 s shots against a brisker 1.8 s cut, or two openings).

### Step 8. Look before you show (10 minutes)
`look.ts --n 24` on both cuts, the first ten frames, the frames either side of every cut, the motion strips, `editor check`, the sound numbers. Write the three worst things, fix them, look again. Copy each round's sheet to the review folder.

### Step 9. Human rounds (10 to 15 minutes each, two or three rounds)
Put both cuts where Henri can watch them on a phone. He answers in plain words. The producer turns his words into at most six fixes, in his order, revises, looks, and shows the next round. A note is never argued away; if the material cannot do it, name the missing shot and offer the nearest thing.

### Step 10. Masters (10 minutes)
Every format and length the client uses (for Sotheby's: 16:9 and 9:16, 15 s and 60 s), 4K from the source where the source is 4K or a 30 MP photograph (render at 3840x2160 directly instead of upscaling), their brand bookends exactly as their own films carry them, loudness measured. Approved films are published to the private screening link.

---

## 7. The hotel and real-estate genre

### 7.1 What the film is for
The listing page and the booking page carry the facts. The film's job is to make the viewer feel they are already walking through the place, and to look like the brokerage's or the hotel's own work, ready to publish as it is. For a broker it is also a test of us: can this studio deliver in our house style, for every listing, faster than our current videographer? So the film is judged on presence, truth and fit, in that order.

### 7.2 Snellman Sotheby's house style, measured
Their channel's last thirty uploads: twenty-seven films of 1:00 to 1:03, one of 1:39, and two short cuts of 16 and 18 seconds. The short Loviisa villa cut has 9,200 views; a typical 60-second film has about 300.

| | The Hiiralankaari 24 film (`OpiBtrHXlNU`) | The Loviisa short (`DFXYyYgbBYI`) |
|---|---|---|
| Length | 60.0 s, 25 fps | 15.0 s, 25 fps, 640x360 on YouTube |
| Source | Filmed: drone and gimbal, summer 2025 | Looks like the listing's photographs with slow pushes (a reading of the frames, not certain) |
| Shots | About 25 to 28, about 2.2 s each | About 8, 1.5 to 2 s each |
| Transitions | Dissolves; no hard cut found | Dissolves |
| Order | Aerial over the sea and Westend, drone descends to the house, gate, courtyard, living room, fireplace detail, kitchen and dining, overhead of the living room, glass staircase and gallery, bedrooms, bathroom, terraces and view, facade from the garden, terrace dining, aerial pull-back | Exterior with garden, sunroom, dining room twice, living room, kitchen twice, bedrooms, garden, exterior |
| Text | Only their wordmark "Snellman \| Sotheby's International Realty", white, over the first and last two seconds | The same wordmark over the first and last two seconds |
| Voice, people | None | None |
| Light | Bright summer daylight, neutral whites | Bright daylight |

Soile wrote on 4.12 (13:44 EET) that their films never carry text, speech or people under the international brand rules. Their own films do carry their wordmark at the start and the end; read that way, the rule means no captions, copy or titles, with their mark as part of the template. Henri decides (section 12).

### 7.3 The grammar of a good property film
- **Order is a walk.** Approach (aerial or street), arrival (gate, door, stair), the main living space, the signature features, the private rooms, the view or the garden, the close (the house in its setting). A viewer should be able to draw the floor plan afterwards.
- **One move per shot, chosen for the composition.** A push toward the light in a room with a window; a lateral slide past a foreground object (a chair, a plant, a door frame) where depth is the point; a rise or a tilt to reveal a ceiling, a stair or a double height; a pull-back to give scale. Speed slow and constant, ending on a composed frame. Verticals stay vertical; no roll, no handheld shake.
- **Motion continuity across the dissolve.** A shot that glides left dissolves into one that keeps gliding left, or into a still beat; alternating directions every shot reads as nervous.
- **Shot length** about 2 seconds at 60 seconds and 1.5 to 2 seconds at 15 seconds, with the signature shot held longest.
- **Light and grade** follow their photographer: bright, neutral whites, wood warm, glass clean. No teal-and-orange, no crushed blacks, no sky replacement unless the client asks.
- **Sound**: an elegant score with space (piano, strings, a soft pad), 60 to 90 bpm, no drop, no drums; a little room tone and the outside (sea, wind in pines, a tram for a city flat) under it. No voice.
- **What reads cheap**: a flat zoom on a photograph with no depth; a generated take that bends a window or adds a lamp; a speed ramp, a whip, a light leak, a glitch; text plates and badges; stock music with a drop; cuts against the music; the same move in every shot; a crop that cuts a window or a door in half.

### 7.4 Hotels and lodges
The same grammar with three differences. The film sells an experience, so the order follows a stay (arrival, the room, the ritual moments: sauna, fire, dinner, the outside at night) rather than a floor plan. Activity is allowed where it is small in a wide frame and nobody can be recognised (a sled crossing a lake, a figure in the snow, hands by a fire). And there is an offer: one line on the end card with the package and the reason to book now, exactly as their packages page states it. [LUXURY.md](LUXURY.md) holds the full brief.

### 7.5 The material ladder for a film from photographs
A listing usually has twenty to forty professional photographs and no footage. The ladder in step 6 applies with these specifics:
- **Video model on a photograph**: prompt the photograph exactly as it is (the room, its materials, the light and its direction), one camera move in plain words ("slow dolly forward toward the windows", "slow slide to the left, camera height constant"), nothing else moving except light, "no people, no new objects, architectural interior film, 24 mm lens, straight verticals". Four seconds, two seeds. Check the take against the photograph at the first, middle and last frame: window count, doorways, the art on the walls, the ceiling ornament, the floor pattern. Any change and the take drops a rung.
- **Depth parallax**: a monocular depth map of the photograph, the photograph projected onto it in Blender, a camera move of five to ten percent of the room's depth. Truthful by construction; its limit is the empty space that opens behind foreground objects, so the move stays small.
- **Slow push**: the floor, and with a 6720x4480 original a slow push to 1.1x on a 3840x2160 master is still sharp. This is what Sotheby's own short cut does.
- **Portrait photographs** (corridors, enfilades, stairwells, tall windows) are natural vertical shots; build the 9:16 cut around them instead of cropping landscape photographs.
- **The photographer's watermark** (Bo marks a corner of each photograph) is framed out or cropped.

### 7.6 Formats and delivery
Sotheby's needs 15 s and 60 s per listing, 16:9, with 9:16 for social. Hotels need 16:9 for the site and the lobby screen, 9:16 for social, and language versions. The 16:9 cut is the master for both. 4K straight from the source: 30 MP photographs and 4K footage give native 3840x2160. The approved film is sent as the private screening link `https://tomorrowsstudio.com/s/<slug>`, which shows no public price and no clock (note in section 12 on the watermark there).

---

## 8. The three warm films

### 8.1 Aurora Village (Juha Tuunanen, CEO and owner)
Material: their YouTube channel has 21 films, among them "Winter at Aurora Village (Ivalo Lapland) 4K VIDEO" (`CQNctZcNTXY`, 3:05, 64,000 views), "Autumn at Aurora Village 4K VIDEO" (`kpN4nIdTnXc`, 485,000 views, not the season), "7 minutes of real northern lights" (`lFwjIiPCazI`), "Amazing aurora dance" (`8VhS0NBKYzI`), "Sauna & Jacuzzi" (`SUbZPi3oS5s`), "POV Experience" (`4cuQLf_4fz4`, 99,000 views). The media bank needs Juha's access.

The film: 20 seconds, wide master, cut from their winter 4K film and the real aurora footage. A sketch: the village under snow at blue hour from above, already moving (0 to 3 s); a sled or a figure small on the white (3 to 6 s); inside, warm against the cold: the glass roof of a cabin, a fire, steam from the jacuzzi (6 to 13 s); the aurora through the glass roof, the longest hold (13 to 16 s); the end card over the last shot: their name, the 7-night Deluxe Aurora package with its figures exactly as their packages page states them, the address (16 to 20 s). Score: slow strings and piano, the wind and the snow under it. No voice. English.

### 8.2 Hiiralankaari 24, Westend (Soile Goodall, Snellman Sotheby's)
Material: their own 60-second film of this villa (`OpiBtrHXlNU`, September 2025) and over a hundred photographs on the listing page. The 60-second film exists; the 15-second film does not. That 15-second film is the deliverable, and the best source for it is their own footage.

Two films to show, side by side:
1. **The 15-second cut from their own film**, in their house style: aerial over the sea with their wordmark (0 to 2 s), the drone descending to the house (2 to 4), the courtyard (4 to 6), the living room glide (6 to 8), the glass staircase (8 to 10), the terrace and the view (10 to 12), the facade from the garden (12 to 13.5), the aerial pull-back with their wordmark (13.5 to 15). Dissolves, their light, a calm piano and cello. This proves "every listing that has a shoot gets its 15-second film the same day".
2. **A 15-second film from the photographs alone**, by the ladder in 7.5. This proves "every listing without a shoot gets both films from the photographs".

The YouTube copy is a compressed delivery file; for the final, ask Soile for the masters. 15.0 seconds exactly; no captions, no voice, no people; their wordmark as Henri decides.

### 8.3 Liisankatu 27, Kruununhaka (Matias von Schantz, Bo LKV)
Material: about forty photographs, 6720x4480 originals (30 MP), many portrait; no video. The apartment's character: the long run of rooms seen through open double doors, painted ceiling friezes and plaster, tall windows with white light, herringbone parquet, the stairwell with its ornate railing, the arched gateway from the street, Liisankatu itself with its tram line.

The film: 15 seconds, vertical first because the subjects are vertical. A sketch in walk order: the street and the facade (0 to 2 s); the arched gateway passage, a slow push through it (2 to 4); the stairwell, a rise along the railing (4 to 6); the double doors and the enfilade, a slow push down the line of rooms, the signature shot, held longest (6 to 9.5); the salon with the painted ceiling, a tilt up from the windows to the frieze (9.5 to 11.5); window light across the parquet (11.5 to 13); the end on the enfilade or the window (13 to 15), with at most the address in one small line in the listing's own words, or nothing. Score: a slow piano; the tram far away under it. No voice, no people.

---

## 9. The listing-film factory

The submitted demo film's architecture is exactly the shape of a product for brokers. A `listing.json` per listing names the photograph slots in walk order (approach, arrival, living, signature, private, view, close), each slot with its source file, its move and its rung on the ladder. The broker's house style is a saved template (lengths, transitions, wordmark placement, music character, grade). A strict build refuses to render while a slot is empty or a generated take has not passed its check against the source. One render makes 15 s and 60 s, 16:9 and 9:16, at 4K. A person approves.

With that, the second film for a broker costs a fraction of the first: the template and the music style are kept, and only the slots change. Bo's photographs are served from Ovi, the broker system behind Etuovi (`oviproprodstaticimages.s3.amazonaws.com`), and Sotheby's from Linear (`images.linear.fi`), so a new listing's photographs are reachable the moment it is published.

---

## 10. Doors: what is now reachable, with the first step

1. **Depth parallax from a photograph.** Truthful 2.5D motion that never invents, between a flat zoom and the video model. First step: depth maps for four Liisankatu photographs (a monocular depth model on one GPU), a Blender scene that projects each photograph onto its depth mesh, a 5 % dolly, rendered on arctic-cycles. About two hours. *A60 T25.*
2. **A glide between two real photographs.** The LTX-2.5 server anchors a clip on one image at frame 0 (`gpu/ltx/server25.py`, `ImageConditioningInput.replace(img, 0, strength)`); the pipeline accepts images at any frame. Adding a last-frame image is about five lines. Given two photographs of the same room from different points, the model fills a camera move between two real viewpoints; through a doorway, room to room, it becomes a walk-through made only from the listing's photographs, which is what a videographer's gimbal sells. First step: the change on one GPU's service (not during production), and four test pairs from Liisankatu. *A80 T45.*
3. **The architecture truth test.** Four LTX-2.5 i2v takes from four Liisankatu photographs (a salon, the enfilade, the stairwell, a window), two seeds each, every take compared with its photograph at three frames. This settles the open question in section 4 before any client film leans on the rung. *A55 T40.*
4. **A saved house style per client**, Sotheby's first, so every later film is a fill-in. *A65 T15.*
5. **Two cuts per round as the default** for every human round. *A40 T10.*
6. **Films before the broker asks.** Every new listing above EUR 1M on Ovi or Linear gets its 15-second film within the hour, sent to the broker with the screening link before they have ordered anything: the Tomorrows Studio model applied to brokers, truthful by construction because it uses only their photographs. *A85 T35.*

---

## 11. The ceiling

- **The version that wins the room:** Soile receives two 15-second films the same afternoon, one cut from her own footage and one made from the photographs alone, both in Sotheby's house style, and forwards them to her colleagues as "this is what we get for every listing". The missing piece is a decision on the wordmark and a screening link without a watermark across the picture.
- **The version that changes the category:** every listing gets its film on the day it is photographed, with no shoot, in the broker's own style, at 4K. The missing piece is door 1 or door 2 working on interiors, proven by door 3.
- **The version that creates a category:** a walk-through film generated from the listing's photographs for every high-end listing in the country, made before anyone orders it. The missing pieces are doors 2 and 6.

The located mystery: whether a video model can glide through a real interior from photographs without changing it. Everything above it is reachable with what is built today; that one question decides how far the photographs-only film can go.

---

## 12. Open decisions for Henri

1. **The wordmark under Soile's rule.** Her films carry their Snellman Sotheby's wordmark at the start and the end. Include it (the film then looks like theirs, ready to publish), or leave every mark out (the strictest reading of her words).
2. **The watermark in the screening room.** `/s/<slug>` plays the watermarked preview, so "TOMORROWS STUDIO PREVIEW" lies across the picture. The owner's page already plays the clean film before purchase through `/api/watch/<slug>`. For a broker whose rule is no text on screen, the screening room should do the same; that is a change for whoever owns the page.
3. **Their footage.** The 15-second Sotheby's film from the YouTube copy is a spec for Soile only; for anything published, ask for the masters and for a yes to use them. The same for Aurora Village's media bank.
4. **Which of the two Hiiralankaari films leads** when Henri sends the link: the cut from their footage (safest, proves speed) or the photographs-only film (proves the bigger service).
