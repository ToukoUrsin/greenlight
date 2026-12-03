# demo lane

The 2:00 film about Greenlight, the capture script that records the real sale for it, a pitch draft, and the Verda process page. The film shows no dashboard (director, 13:10 EET): it shows the ads and what the agents do, drawn from the run data. Nothing here is shared with the ads Greenlight makes.

**`film/` is the submission film** (director, 14:10 EET: no new film; `demo/film2/` was started by the director's workflow and is not this lane's). This lane keeps it rendering and strict, with the learning scene drawn from the ads fine-tune (`RUNS/learn/ads-round1/`), plus `numbers.ts` (film2 reads `numbers.json`), `capture/` (the phone sale), `PITCH.md` and `VERDA.md`.

| File | What it is |
|---|---|
| `SCRIPT.md` | The film second by second: picture, words on screen, voice, sound. |
| `NUMBERS.md`, `numbers.ts`, `numbers.json` | Every number in the film and the pitch, measured from the run data, with its source. |
| `PITCH.md` | A pitch draft with measured numbers: 1:30, questions, 2:30, the Verda judge, the Boat judge. Henri owns the pitch; this is material for him. |
| `VERDA.src.md` → `VERDA.md` | The Verda process summary. Edit the .src.md; the .md is written from it with today's numbers. |
| `capture/` | Records the phone sale on the deployed site (Playwright, real Chrome). It can still record the console views, but the film no longer uses them. |
| `film/` | The HyperFrames project: one build script writes every scene from `film.json`. |

Binaries live in `/bulk3/runs/arctichack/demo/` (footage, vo, music, sfx) and reviews in `/bulk3/runs/arctichack/review/demo/`. `film/assets/{footage,vo,music,sfx}` are copies made by the build and are git-ignored.

## The whole thing, in order
Run from the repo root.

```bash
# 1. numbers (reads RUNS/ledger.jsonl through pipeline stats, dossiers, gpu/usage.jsonl, learn/summary.json)
bun demo/numbers.ts                 # writes demo/numbers.json, prints what is still unmeasured
bun demo/numbers.ts --fill demo/VERDA.src.md > demo/VERDA.md
bun demo/numbers.ts --fill demo/PITCH.md > /bulk3/runs/arctichack/review/demo/PITCH-filled.md

# 2. record the sale (deployed site from RUNS/env/web_url; the featured business is "slug" in capture/shots.json)
bun demo/capture/capture.ts phone   # resets the slug to unpaid (POST /api/admin/unpay/<slug> on the LIVE site), pays in the CREEM sandbox, marks paid_at
#   -> RUNS/demo/footage/phone.mp4 + phone.marks.json, contact sheet RUNS/review/demo/capture-phone.jpg
#   Never run it while the site is being shown to anyone: for about a minute the featured page is back to unpaid.

# 3. cut the ads and model outputs into their slots (ffmpeg runs niced inside prep.ts)
bun demo/film/prep.ts ad kaffaroastery cold-ad [--from 3.2]     # cold open (16:9 master of a 9:16 ad, sound kept)
bun demo/film/prep.ts ad creem sponsor-creem                    # likewise keenable, boat, verda
bun demo/film/prep.ts wipe naritea s1 1                         # blockout-1 + ltx-1 from RUNS/biz/SLUG
bun demo/film/prep.ts wipe kaffaroastery s2 2 --blockout RUNS/review/studio/kaffaroastery/s2_blockout.mp4 --real RUNS/review/studio/kaffaroastery/s2_ltx.mp4
bun demo/film/prep.ts wipe kaisancafe s3 3
bun demo/film/prep.ts frame crit-before RUNS/biz/kaffaroastery/final.fast.mp4 9.3   # the frame the critic sent back
bun demo/film/prep.ts put agent-sheet RUNS/review/studio/kaffaroastery/r2.jpg       # the film agent's own review sheet
bun demo/film/prep.ts frame crit-after RUNS/biz/kaffaroastery/final.mp4 10.5        # the same product in the cut that was kept
bun demo/film/prep.ts wall --studio                             # 4K grid of the studio finals (RUNS/biz/<slug>/studio/out/final.mp4); no sponsors, no hunter-flagged business, no film.json wall.exclude; ~1.5 min. Then rerun numbers.ts: WALL_TILES is its tile count
bun demo/film/prep.ts lora --v0 RUNS/learn/ads-round1/eval/v0/glasshousehelsinki-1_orbit.mp4 --v1 RUNS/learn/ads-round1/eval/p/glasshousehelsinki-1_orbit.mp4   # base model against the ads LoRA, same held-out input and seed
bun demo/film/prep.ts put SLOT FILE [--from S --to S]           # anything else
bun demo/film/prep.ts status                                    # which of the 20 slots are filled, and from what

# 4. build, look, render
bun demo/film/build.ts              # writes film/index.html, compositions/*.html, timeline.json; lists problems and (in brackets) optional slots left out
bun demo/film/build.ts --strict     # exits 1 while a required slot is missing, a stand-in is in, or a shown number is unmeasured (the lock)
npx --yes hyperframes@0.9.104 check demo/film
bash demo/film/snap.sh "3,9.5,16.5,27,36.5,41,48,50.4,56,64,80,96,103,109.5,112.6,118"   # stills -> demo/film/snaps/ (look at them)
bash demo/film/render.sh draft greenlight-demo-draftN           # ~4 min -> RUNS/review/demo/greenlight-demo-draftN.mp4
bash demo/film/render.sh delivery greenlight-demo               # runs build.ts --strict first and stops if it fails; final + a web copy, -15 LUFS
```

Rerunning any step is safe. A new capture or a new number only needs steps 4.

## The edit
`film/film.json` holds the cut: scene starts, every word on screen, the 20 footage slots (each with the command that fills it; `optional: true` slots are left out of the picture when missing, never drawn as a placeholder), the sound levels. Besides the slots, build.ts reads the run data directly: `RUNS/biz/*/dossier.json` (product photos, reviews, site history, competitor ads), the featured `storyboard.json` (`why[]`), `RUNS/demo/data/<featured>.critique.json`, `RUNS/learn/ads-round1` (through numbers.json), `RUNS/gpu/machines.json` and the featured business's `reachout.json` (the reach-out card; old and new shape of that file). `film/vo-lines.json` holds the voice. `film/build.ts` snaps scene starts to the measured beat grid, times on-screen facts to the spoken word they belong to (from the voice's word timestamps), puts the wall on the music's drop, and ties the watermark moment to the `paid_at` mark of the phone capture.

Change a spoken line: edit `film/vo-lines.json`, then
```bash
hsec exec --only ELEVENLABS_API_KEY -- bun demo/film/tools/el.ts tts v07        # one line; no id = all lines
hsec exec --only ELEVENLABS_API_KEY -- bun demo/film/tools/el.ts voices          # list voices
hsec exec --only ELEVENLABS_API_KEY -- bun demo/film/tools/el.ts music           # new bed from film/music-plan.json
hsec exec --only ELEVENLABS_API_KEY -- bun demo/film/tools/el.ts sfx             # effects from film/sfx.json
bun demo/film/tools/beats.ts                                                     # measure BPM, beat grid, drop, sfx peaks
```
After a new bed, make the 2:00 version (the generated bed is 111.6 s; this repeats three bars on a bar line):
```bash
cd /bulk3/runs/arctichack/demo/music && HEAVY_OK=1 nice -n 10 ffmpeg -y -i bed.mp3 -filter_complex "[0:a]atrim=0:90.035,asetpts=PTS-STARTPTS[a];[0:a]atrim=start=82.535,asetpts=PTS-STARTPTS[b];[a][b]acrossfade=d=0.03:c1=tri:c2=tri[o]" -map "[o]" -c:a libmp3lame -b:a 192k bed-film.mp3
```
(The two times are drop + 64 beats and that minus 12 beats; recompute them from `RUNS/demo/music/bed.json` if the bed changes.)

Gated line: v13 says "We fine-tuned our own video model on them, on Verda, today" (the ads LoRA P, trained 15 min; true since 12:07 UTC by `RUNS/learn/ads-round1/round.json`). `"vo_swap": {"v13": "v13b"}` in film.json swaps in "The fine-tune is running on Verda right now" if it is ever needed again.

## Lock checklist (16:45 EET)
1. `bun demo/numbers.ts`: nothing unmeasured that the film shows.
2. `bun demo/film/prep.ts wall --studio && bun demo/numbers.ts` so the wall holds the latest ads; phone capture redone if the buyer page changed; `phone.marks.json` has `paid_at`.
3. Cold open chosen by looking; sponsors, wipe pairs and LoRA pair in their slots (`prep.ts status`).
4. `bun demo/film/build.ts --strict` passes. `npx --yes hyperframes@0.9.104 check demo/film` shows no errors.
5. Stills looked at, then `bash demo/film/render.sh delivery greenlight-demo`. Watch it once with sound before upload.

## State at the end of stage 2
See `status/demo.md` (kept current). Latest render: `/bulk3/runs/arctichack/review/demo/greenlight-demo-draft11.mp4`. All required slots hold real footage, every number the film shows is measured, `build.ts --strict` passes.

## Limits to know
- Renders and captures run on the box (the files they need are in RUNS, which Fly cannot see). They are niced; a draft render is about 4 minutes with 6 workers when the box is busy. A bare `ffmpeg` command is stopped by the box's heavy-guard; prep.ts and render.sh run it niced, and a one-off on RUNS files needs the `HEAVY_OK=1` prefix the guard names.
- The capture is a CDP screencast: 25 to 58 real frames per second depending on the view and on box load, written out as constant 60 fps.
- Replay mode of the console (`replay=N`) starts at the first recorded event, which today is minutes before anything visible. The shots record the live views instead; add `&from=<ms>` to a replay URL once the feed has a stretch worth replaying.
- The wall is a snapshot of the finals at the time `prep.ts wall` ran. It copies each final before cutting its tile, so a pipeline run rewriting a final cannot stall it.
- Phone capture resets the featured page to unpaid on the live site for about 35 s (12:03:13 to 12:03:48 UTC on the last run). Write a line to web in status/INTEGRATION.md first (director, 14:00 EET). The previous capture is kept as `RUNS/demo/footage/phone.1050.bak.mp4`.
