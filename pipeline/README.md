# pipeline lane: the conveyor belt

`bun pipeline/gl.ts make URL_OR_SLUG` takes one business from a URL to a published ad. Since SPEC 13:10 the default is **studio**:

dossier (hunter) -> storyboard with look (director) -> music + cut grid (audio) -> shots per route on the Fleet (material for the film agent)
-> pick (director) -> **studio film** (a Fable 5.2 film agent writes the ad as code, `studio/cli.ts film`) -> critique (director)
-> `studio revise` with the critic's blockers and majors until the gate passes (max 2, best round kept) -> publish, **only if the gate passes**:
critique PASS, score >= 7.5, no legal flag, no pipeline stand-ins. Otherwise stage `failed`, error "quality gate: ...".

`--fast` is the live agent order: template edit (editor lane, Remotion on the farm), 4 shots, i2v from real photos instead of blockouts
when a photo exists, music scored from the dossier while the director boards, draft preview published first, final next (marked
`draft: true`), critique and a 1 fps review sheet after.

**Never touched:** the greenlight-films and studio slugs (`PROTECTED` in lib/make.ts, plus RUNS/pipeline/protected.txt), any bundle with
studio.bundle.json (unless `--studio`), a slug a studio film agent is working on, other lanes' test dirs (`_x`, `standin-x`).
make / publish / batch / worker exit 3 with "refused: ..." and write nothing.

## Commands
```
bun pipeline/gl.ts make https://example.fi            # studio film + critique rounds + gate (default)
bun pipeline/gl.ts make SLUG --minutes 25 --rounds 2  # film agent time cap, max revise rounds
bun pipeline/gl.ts make https://example.fi --fast     # live agent order: preview in about 3-4 min, published as a draft, critique after
bun pipeline/gl.ts worker [--concurrency 2]           # agent orders: poll GET /api/agent/orders, make --fast, POST making/done/failed with the slug
pipeline/worker.sh start|stop|restart|status|log      # the worker, detached; pid + log in RUNS/pipeline/worker.{pid,log}
bun pipeline/gl.ts make SLUG --force=shots            # redo shots and everything after; --force alone redoes all
bun pipeline/gl.ts make SLUG --real-only              # fail instead of falling back to a stand-in
bun pipeline/gl.ts stats [--json]                     # demo-safe: ads passing the gate, live minutes and cost, studio film minutes -> RUNS/pipeline/stats.json
bun pipeline/gl.ts status [SLUG]
bun pipeline/gl.ts publish SLUG                       # POST the bundle to web /api/ingest/:slug (refused on protected slugs)
bun pipeline/gl.ts review SLUG                        # 1 fps contact sheet + blackdetect -> RUNS/review/pipeline/<slug>.jpg, .review.json (exit 4 on black)
bun pipeline/gl.ts batch FILE --concurrency 2          # FILE: one URL or slug per line; protected slugs are skipped
```
`pipeline/conveyor.sh` (the template batch over every dossier) is retired by SPEC 13:10: do not start it.
Template edit runs on the farm (`editor render` with GL_FARM=1 GL_CHUNKS=12), box fallback; GL_FARM=0 = box only.
Resume: a critique newer than final.mp4 is kept; rounds already done (`fix_round_done` in status.json) are not re-run.

## What it writes
- `RUNS/biz/<slug>/status.json` (contract Status + `substage`, `stages`, `standins`, `mode`, `minutes`, `cost_total_usd`), POSTed to web `/api/status` on every change.
- `RUNS/biz/<slug>/logs/<stage>.log`: every subprocess command line and its output.
- `RUNS/biz/<slug>/shots/<id>.<route>.mp4` (every take), `shots/<id>.mp4` (kept take), `shots/candidates.json`; `storyboard.json` shots get `candidates` and `file` (director pick reads them).
- `RUNS/ledger.jsonl`: one line per stage per run: seconds, cost_usd, gpu_seconds, machine, keenable calls/usd, tokens, list-price usd, standin, skipped; plus a `total` line per run.
- `RUNS/pipeline/stats.json` (gl stats), `RUNS/pipeline/batches/*.json` (each batch's results).

## Routing rules
- Shot routes come from the storyboard: `type` + `engine` is the first take, `alt` the second take (normal mode; in `--fast` only a cheap `still` alt). mg/type shots are the editor's (Remotion).
- i2v on Wan is moved to LTX when the Wan queue is 2+ and an LTX B200 is free; `--fast` always uses LTX and no upscale.
- music and shots run side by side (both need only the storyboard).
- `--fast`: the editor's `--draft` render is published first (ledger stage `first_preview` = minutes from URL to a watchable page), then the final; critique runs after publish, without a fix round.
- Fix round (normal mode, once): critique blockers/majors with lane director -> new storyboard and everything after; with a shot id -> those shots re-rendered; editor -> re-edit; audio -> music again.

## Resumable
Each stage is skipped when its output exists (dossier.json, storyboard.json, audio/music.json+grid.json, shots/<id>.mp4 for every rendered shot, per-shot pick.json, final+preview+poster, critique.json with pass). `--force=STAGE` redoes that stage and every stage after it. A lock file stops two runs on one slug.

## Stand-ins (honest by construction)
When a lane CLI is missing or fails, the stage runs a pipeline stand-in and says so in `status.json.standins`, the stage note and the ledger (`standin: true`); an artifact kept from a stand-in run stays marked on later runs. Stand-ins: dossier = plain fetch of the homepage (its own title, description and photos with source URLs; no reviews, nothing invented); storyboard = their photos + their own words; shots = ffmpeg moving still (slow push) of the shot's photo; edit = ffmpeg concat + real type (Inter) + watermark; music = none (silent).

## Cost model
cost = GPU seconds x machine USD/h (RUNS/gpu/machines.json) + Keenable per-call cost reported by the API + Claude tokens at list price (lanes report `list_price_usd`; Claude gateway is flat, so this is the equivalent). Lane CLIs can also print `GL_USAGE {json}` lines. `pipeline/prices.json` holds the token prices.

## Fleet
`lib/fleet.ts`: `Fleet.run({id, cmd, inputs: {NAME: path}, outputs: {NAME: dest}})`; commands reference files as `{in:NAME}` / `{out:NAME}`. Backend `local` = N parallel processes on this box (`--slots N`, default 8, nice 10). Every shot take runs as a Fleet job, so a remote backend only has to implement `Fleet`.
