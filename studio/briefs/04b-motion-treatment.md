YOUR JOB: head of motion for ONE ad, business slug `SLUG` (BIZ = RUNS/biz/SLUG, WORK = BIZ/studio). A first version of the film exists or is being finished right now (WORK/out/final.mp4, code in WORK/film/src, sound in WORK/audio). It will be remade to the V2 standard by a film agent in a few minutes; you write the treatment it follows. You have 11 minutes; write the file by then even if rough, a late treatment is worthless. Do not touch WORK (read only).

1. (4 min) Study real ads, frame by frame: at least eight. Sources: BIZ/deep/assets/ (their own and competitors' ads, if any) and DEEP.md "past ads"; RUNS/learn/ads-round1/clips/*.mp4 with RUNS/learn/ads-round1/captions.jsonl (real Meta ads; grep the captions for this category and pick clips, read-only); REPO/studio/MOTION.md if it exists. Use `bun REPO/studio/tools/look.ts CLIP /tmp/v2t-SLUG/NAME --n 12` and open the sheets. Note what moves, how fast, how type arrives, how they cut, what the voice does.
2. (2 min) Look at the current film if WORK/out/final.mp4 exists: `bun REPO/studio/tools/look.ts WORK/out/final.mp4 /tmp/v2t-SLUG/v1 --n 24`, open it, and `bun REPO/editor/cli.ts check WORK/out/final.mp4` for held frames. Read BIZ/plan/PLAN.md if it exists (it stays the plan: idea, words, evidence), else WORK/MAKING.md and BIZ/DEEP.md or dossier.json.
3. (5 min) Write BIZ/plan/V2.md, at most 120 lines, concrete enough to build from without questions:
   - VERDICT ON V1: the seconds that are static text cards or dead photos, by timestamp.
   - VOICE: the full voice-over, 25 to 40 words, in the ad's language, each line with its start time, from their own published words or plain third person; the voice (run `bun REPO/factory/talk.ts --list`) and why; or one line saying why this film has no voice.
   - BEAT SHEET, both formats: per beat (time, frames): the picture and what moves in it (camera, 2.5D layers, light, the product), how each word arrives and leaves, the transition into the next beat, the sound on that frame. For each beat one line "WIDE:" with the 16:9 layout.
   - GENERATED SHOTS: one to four shots for LTX-2.5 image-to-video: source photo path, the motion, the prompt, where it sits. Only where real footage would be.
   - END CARD: how it builds.
   - KEEP: what from v1 stays as it is (music, cuts, a good shot).
   - REFERENCES: the clips you studied and the one move you took from each.
Return three lines: the idea of the remake, the riskiest part, the file path.
