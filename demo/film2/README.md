# demo/film2: the Greenlight demo film (1920x1080, 30 fps, 3540 frames, 1:58.0)

Read in this order: SCRIPT.md (the film second by second), PLAN.json (the same in frames: beats, voice, sound, numbers, theme), this file.
One business from start to end: Kaffa Roastery (`kaffaroastery`). Out point: frame 3240 (1:48.0).

## Who edits what
| Who | Edits | Media masters |
|---|---|---|
| builder of s1 | src/scenes/s1/, public/s1/ | RUNS/demo2/s1/ |
| builder of s2 | src/scenes/s2/, public/s2/ | RUNS/demo2/s2/ |
| builder of s3 | src/scenes/s3/, public/s3/ | RUNS/demo2/s3/ |
| builder of s4 | src/scenes/s4/, public/s4/ | RUNS/demo2/s4/ |
| builder of s5 | src/scenes/s5/, public/s5/ | RUNS/demo2/s5/ |
| sound designer | public/audio/ (deliverable: public/audio/mix.wav, 48 kHz stereo, exactly 118.0 s) | RUNS/demo2/audio/ (voice lines, stems, cues.json) |
| director, assembler | PLAN.json, SCRIPT.md, README.md, src/plan.ts, src/theme.ts, src/Film.tsx, src/Root.tsx, src/index.ts, src/lib/, public/shared/, public/fonts/, tools/ | RUNS/demo2/shared/ |

Rules of the house:
- A scene builder edits only its own two folders. Shared files are read-only for builders. If a shared file is wrong or something is missing from it, write the request to RUNS/demo2/<id>/NEEDS.md and work around it inside your scene; do not patch the shared file.
- Each scene is `src/scenes/<id>/index.tsx` and exports `Scene` (no props). Frame 0 in it is the first frame of the scene. Its length is `scene('<id>').frames` from PLAN.json: do not change it and do not render outside it. Split your scene into as many files as you like inside your folder.
- Timing comes from PLAN.json: `at('<id>', 39.0)` in src/plan.ts turns film seconds into your local frame, `local('<id>', 1170)` does the same for an absolute frame. Cuts and landings sit on the 15-frame beat grid (120 bpm). The first and last frame of a scene must be full frames that cut hard against the neighbour (s1 ends on the frozen ad frame 60 (2.0 s, AD_MATCH_FRAME), and s2 starts on that same frame; s4 ends on the clean ad full height with file and key; s5 starts on black).
- Look: `C`, `type`, `SIZE`, `MARGIN`, `AD`, `DUR`, `EASE` from src/theme.ts and the helpers in src/lib/ (motion.ts, Type.tsx, Screen.tsx). No colours, fonts or sizes of your own, except the business's own (their yellow is `C.theirs`; their type face may be loaded inside your scene for their words only). Read PLAN.json theme: colour_rules, layout.rule and motion.rules are binding.
- No dashboard and nothing that looks like one: no panels, tables, tabs, meters, progress bars, charts, sidebars or card grids. One artefact at a time, large, as an object, with its source line under it (`type.source`: host · date · evidence id).
- Real only: every page, message, verdict and score on screen is the file's own content, verbatim. A page is a capture, never redrawn. If a file is missing, the beat shows less; it never shows a mock-up. A number that is `null` in PLAN.json numbers is not shown. Recount a number you show (the source is next to it) and report a change in NEEDS.md.
- Never on screen or spoken: platform, tool, API product, dashboard, generate, agents buying; a competitor's name; a real person's face. Where a payment is visible, the words "sandbox payment" are visible.
- Only finished studio films appear as ads (RUNS/biz/*/studio/out/final.mp4), never template ads. The ad is never re-cut, cropped or re-graded.
- Nothing is sent, posted or uploaded; no business is contacted; no git commits. Do not touch REPO/demo/film/ or other lanes' code.

## Media
- Masters go to RUNS/demo2/<id>/. What the film plays is COPIED into public/<id>/ (the farm copies the project folder as it sees it; a symlink that points outside the project may not travel). Reference it with `staticFile('<id>/name.mp4')`. public/<id>/ is git-ignored.
- Shared, read-only: `staticFile('shared/kaffa-ad.mp4')` (the Kaffa ad, 16.5 s, 1080x1920, frozen copy of RUNS/biz/kaffaroastery/studio/out/final.mp4 taken at 12:02 UTC: every scene uses this copy so all five show the same revision) and `staticFile('shared/kaffa-preview.mp4')` (the watermarked one). Fonts: public/fonts/, loaded by src/theme.ts.
- Video in a scene: `<OffthreadVideo>` with `muted` (all sound is in the mix; a scene carries no audio of its own). Video prepared with ffmpeg (reverse, crops, the wall of films, conform to 30 fps) is made on the farm: `bun REPO/factory/farm.ts ffmpeg -- -y -i IN ... OUT`.
- Captures of pages: `bun REPO/studio/capture.ts URL RUNS/demo2/<id>/<name> --pages 0` (reading a public page is not contacting the business).

## Stills and renders (all through the farm, never a render or a bundle on the box)
- Stills: `tools/stills.sh s3:120 s3:300` writes RUNS/review/demo2/s3-f120.png and s3-f300.png (frame is local to the scene). `tools/stills.sh Film:1680` takes an absolute frame of the whole film. `OUT=/bulk3/runs/arctichack/review/demo2/s3 tools/stills.sh s3:120:wipe` names the file. One call bundles once and takes all the stills you list (22 s for five, measured 12:02 UTC). Look at your stills; a scene is not done until its builder has looked at a still of every beat.
- One scene alone: `bun REPO/studio/tools/render.ts REPO/demo/film2 RUNS/review/demo2/s3.mp4 --comp s3 --frames 780 --audio none` (add `--draft` for half size). Frames per scene: s1 720, s2 660, s3 780, s4 720, s5 660.
- The whole film (assembler only): `bun REPO/studio/tools/render.ts REPO/demo/film2 RUNS/demo2/film.mp4 --audio REPO/demo/film2/public/audio/mix.wav`. Film.tsx also plays public/audio/mix.wav when the file is there; check the joined file for doubled audio once and, if it is doubled, render with the mix moved out of public/ and passed by `--audio`.
- The other four scenes are stubs or half built while you work: render your own composition, not Film.
- Another scene's broken code breaks the shared bundle. If your still fails on a file that is not yours, wait 30 s and try again; do not fix it.
- After PLAN.json changes (director or assembler): `touch src/plan.ts`, or the farm reuses the old bundle.

## Sound
PLAN.json: `music` (120 bpm, three drops at frames 1680, 2640, 3060, three silences), each scene's `vo` (id, at_frame, text) and `sfx`. The voice is one calm stock ElevenLabs voice (no cloned voice). 0:00 to 0:10 is the ad's own audio from shared/kaffa-ad.mp4, untouched; it returns filtered at 1:19 and opens at 1:28. If a voice line runs longer than its window, tell the scene builder through RUNS/demo2/audio/cues.json (id, start_frame, end_frame as recorded): builders read that file for word-synced type and do not move beats by ear.

## Review
Stills and scene renders go to RUNS/review/demo2/. The proof that the stubs render: RUNS/review/demo2/stub-s1.png to stub-s5.png.
