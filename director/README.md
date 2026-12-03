# director

Turns a dossier into a storyboard, keeps the best take of each shot, and is the quality gate on the finished film. Owner: director lane. Live state and numbers: `status/director.md`.

## Commands
```
bun director/cli.ts storyboard SLUG [--template smb-product|tech-launch] [--fast] [--shots N] [--out FILE] [--no-plan]
bun director/cli.ts all [--concurrency 7] [--fast] [--force] [--keep-stale]
bun director/cli.ts check SLUG | --all
bun director/cli.ts rescene SLUG | --all
bun director/cli.ts retime SLUG
bun director/cli.ts pick SLUG SHOT_ID
bun director/cli.ts critique SLUG [--file final.mp4] [--dry]
bun director/cli.ts hooktype SLUG | --all
bun director/cli.ts outcome SLUG [--write] [--side] [--board FILE]
bun director/cli.ts standin
```
- Reads `RUNS/biz/<slug>/dossier.json`, writes `RUNS/biz/<slug>/storyboard.json` (contracts/types.ts plus the additive fields listed in status/CONTRACT-CHANGES.md).
- Claude through the Claude gateway: the CLI wraps itself in `hsec exec --only CLAUDE_GATEWAY_KEY -- claude-gateway` when the environment is missing. Every call is Fable 5.2 at high effort (SPEC 14:16 EET): look, concepts, storyboard, judges, claim checks, repair, critique, pick, hooktype, --fast.
- Last stdout line of every model command: `GL_USAGE {tokens_in, tokens_out, model, list_price_usd, calls, stage, seconds}`.
- Exit codes: 0 ok or pass, 2 invalid storyboard, open retime problem or failed critique, 1 crash.
- Env: GL_RUNS (runs root), GL_SHOTS (shot count), GL_FAST_MODEL (model of the --fast call, default claude-fable-5-2), GL_3D=1|0 (force the 3d shot type on or off).
- Real inputs it reads: dossier.json; `deep/evidence.json` (ids d1.., merged read-only: an entry of kind review is a quotable review under its d-id, with ad_safe and about as the researcher marked them and a guessed language; an entry with a `file` under deep/assets, a line of `deep/photos.json`, or for a dossier with under 6 photos any picture in deep/assets, is a usable photo; a price it read off the menu or shop is a real price) and `DEEP.md` when the deep hunt has run; `plan/V2.md`, or `plan/PLAN.md` where there is no V2.md, when the plan stage has run (the board is then written from that plan; the photos it names are always in the image list and shown to the writer first: no concept round, `director.mode` is `plan`, departures from the plan are listed in `doubts`; the plan also decides the language on screen: `Storyboard.language`, each line with an English gloss in `overlay.translation`, and a line that is the business's own words to the letter keeps its punctuation; `--no-plan` ignores it); the blender presets; the render lanes' status files and PROMPTS.md; `RUNS/brain/creative.json` (hook priors); a failed critique.json; audio/grid.json in `retime`.
- `all` and nothing else rewrites boards in bulk; it skips a slug with a live .gl.lock, a studio/ folder, a claim in RUNS/films/claims or a line in RUNS/pipeline/protected.txt. For a slug being filmed write a second plan with `--out RUNS/biz/<slug>/director/storyboard.next.json`.

## storyboard: how it decides
1. Look (Fable) and three concepts (Fable, one per angle: customer quote as hook, product as hero, structure of the longest-running competitor ads) run in parallel. All four see the dossier, up to 12 of the business's own photos, the render capabilities, the blender presets and the live status of the render lanes plus director/PROMPTS.md.
2. Three judges (Fable 5.2, high effort), one lens each: thumb-stop in the first second; every claim backed by dossier evidence; can our pipeline really shoot it. Each also lists dossier evidence that must not be used (`doubts`).
3. The final storyboard (Fable) from the winning concept with the grafts and must-fixes, a why entry per decision pointing at evidence ids.
4. `validate.ts` (code, no model) and a claims check by a second model; up to two repair rounds. An invalid board never replaces a valid one (`director/storyboard.rejected.json`).
`--fast` is one Fable 5.2 call (high effort) that returns the look and a 4-shot storyboard (shot types i2v, mg, still, type only: what the live pipeline renders in minutes), then the same checks on the claims.

Lengths are in beats: `dur = beats x 60 / bpm`, the hero shot starts on a multiple of 4 beats and `music.drop_s` is its t0. `retime` replaces these with the audio lane's measured grid.

## What the validator enforces
- Film: 12 to 20 s, 4 to 7 shots, 9:16, 30 fps, bpm given; exactly one hero; the last shot is the end card and lasts 2.5 s or more.
- First second: shot 1 is never a type card and never an mg or still without a photo.
- Generated shots (blockout, i2v): 2 to 5.05 s; a prompt that never asks for text, logos, faces, people or hands and ends with look.prompt_style; source images exist in the dossier. A blockout that shows the product names a real photo (or says `product_visible: false`).
- Quotes: a verbatim cut of a dossier review (ellipsis trims only, no stacked dots), at most 14 words, with attribution and evidence id; never a review marked ad_safe false or about another business; English when the dossier has a usable English review; otherwise the original with `overlay.translation` (an error in --fast, which has no subtitle line).
- Other copy: English; titles at most 7 words; no superlatives, exclamation marks, dashes or emoji; no "fresh", "daily", "handmade", "since 2019" and the like unless the dossier says it.
- Proof: stars only with a rating in the dossier; a price only if the dossier (or a deep-research product entry) has that amount; a price or rating card lasts 1.5 s or more; any other worded shot 1.2 s or 4.5 words a second, whichever is longer (`readSeconds`).
- A capitalised word the dossier itself uses as a name (Töölö, Punavuori) is not counted as Finnish copy.
- End card URL is the dossier URL; every why points at an evidence id that exists (`img:<file>` for a photo).
- After the code: a second model reads every on-screen word (backed by the dossier, English, reads clean with no typo or double meaning) and checks that the product the hook names is in shot 1 or 2.
`retime` adopts the audio grid and then moves a cut to the neighbouring beat where the grid broke one of the timing rules (never the cut on the drop). What it could not fix is in `director.retime.problems`; `check` works the same list out again from the board as it is (`gridProblems`) and exits 2 on it.

## Blockout shots (seam to blender and LTX)
`blockout.ts` reads the blender lane's presets from `blender/blockout/presets.py` and gives them to the model. A blockout shot carries `scene = {preset, product, stands_for, blocks}`; `RUNS/biz/<slug>/blockout/<id>/scene.json` is the full scene in the blender lane's schema (their generator, the storyboard palette, 3 to 5 s), with the director's prompt and look under the key `director`. Render: `bun blender/cli.ts blockout --scene that.json --out DIR`, then `bun factory/shots.ts --engine ltx --mode control --control DIR/blockout.mp4 --depth DIR/depth.mp4 --prompt "<Shot.prompt>" [--image <Shot.source_image>]`.
`rescene` rewrites only the blockout shots that do not name a preset yet and moves 3d shots to i2v while the blender lane has no hero command.

## hook_type
Every new board names its hook in `Storyboard.hook_type`: quote, product, price, proof, craft, place, problem or occasion (what the first second really is). `hooktype --all` names it for boards written before the field existed (Fable 5.2 since 14:16 EET; Haiku measured 62 boards in 11 s) and adds only that field; a slug with a live pipeline lock is skipped. learn/bandit.ts and brain/collect.ts read it as the hook arm.

## outcome (the ads-train scorer picks the ending of a generated shot)
`outcome.ts`, no model: for each i2v shot the same scene sentences get up to 4 endings from a fixed list (the six of the ads-train test plus two locked-camera light rewrites; an ending PROMPTS.md forbids for that shot is dropped and listed with the reason), all scored in one `python3 gpu/train-ads/score_shots.py --jobs` call (2 s, CPU; a logistic regression on the words of 1,146 real ad clips labelled by how long the ad ran, right about 63 times in 100 on unseen brands). `storyboard` (and `rescene` for the shots it turns into i2v) stores `Shot.outcome = {p, chosen, versions: [{ending, p}], scorer, at, original_p, top, dropped}` and makes the top version the prompt only when it beats the original and the board still validates (`original_prompt` keeps the old one); without python, the pickle or the script, or after 20 s, the board is written unchanged. `outcome SLUG` prints the table and changes nothing; `--write` stores it on the board only when no film exists or is being made, else (or with `--side`) only in `RUNS/biz/SLUG/outcome.json` with no prompt changed; a studio film with no storyboard.json is scored on the LTX prompts in its agent transcripts. Env: GL_OUTCOME=pick|score|off. The score compares versions of one shot only: never sort, drop or rank shots or businesses by it.

## pick
Four frames of every take in `Shot.candidates`, labelled A, B, C so the judge does not know the route, next to the real photo. Scores: product intact 0.35, looks real 0.25, fits the look 0.15, would hold in a paid ad 0.25. Writes `candidates[].score/note/scores`, `Shot.file`, `Shot.engine`, `Shot.pick` and `director/picks/<shot>/pick.json`. `usable` is false when the best take scores under 6 or breaks the product: the caller should then use the alt route.

## critique
ffprobe checks (1080x1920, or 1920x1080 for the wide cut given with `--file out/final-16x9.mp4`; 30 fps, 12 to 20 s, audio present and not silent or clipping), contact sheets (first second, three frames per shot, large hero, quote and end card frames), Fable 5.2 vision (high effort) with the dossier and the plan. Scores hook, product, realism, type, cohesion, claims, end card; reads every on-screen word back; fix notes with shot id, time, severity and owning lane. Measured with ffmpeg and given to the judge as fact: stretches where the picture does not change (freezedetect) and black frames. A studio film (studio.bundle.json) is judged on eight even parts instead of the storyboard's shot clock. When plan/V2.md or plan/PLAN.md exists the judge gets it and holds the film to its hook, lines, language and end card.
Pass = all of: no tech issue (wrong size, fps or length, no audio, a picture shot frozen for 0.9 s or more, black for 0.25 s or more), no blocker, at most two major notes, every score at least 5, hook at least 6, realism at least 6, claims at least 9, mean at least 7, the judge would show it to the owner (`ship`), the hook's product is on screen within 4 s, at least half of the picture shots move. `fail_reasons[]` lists what failed; `wall` is true at 7.5 and above (the Wall bar). A hot audio peak is a minor note for the editor. `--dry` judges without replacing critique.json (result in director/critique-dry/). Writes `RUNS/biz/<slug>/critique.json` and sheets to `RUNS/review/director/`. The next `storyboard` run reads a failed critique and answers it.

## Files
`cli.ts` commands; `storyboard.ts` the flow; `outcome.ts` the ending choice by the ads-train scorer; `validate.ts` the rules; `blockout.ts` blender seam; `rescene.ts`; `retime.ts`; `pick.ts`; `critique.ts`; `vision.ts` ffmpeg sheets; `llm.ts` pool client and usage; `lib.ts` dossier brief, thumbnails, lane notes; `prompts/` system rules, capabilities, templates; `PROMPTS.md` the prompt guide for LTX and Wan shots, rewritten from frames we rendered; `standin.ts` a marked stand-in dossier for tests.
Per business in `RUNS/biz/<slug>/director/`: look.json, concepts.json, judges.json, run.json, thumbs/, storyboard.prev.json, picks/, critique/.
