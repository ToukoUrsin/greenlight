# web lane: the Greenlight site

Bun + Hono + bun:sqlite, server-rendered pages with small client scripts, no build step. One file is the server (`server.ts`), pages are in `src/pages.ts`, client code in `public/`. Brand tokens: `BRAND.md`.

The public site is the face of a small video studio (director 14:10 EET): the front page `/` is the studio's reel and `/v/<slug>` is the owner's page with the ad and the CREEM sale. Nothing public says how the films are made: no word of AI, agents, models, pipeline or any tool name, no evidence or sources (those stay in the console at `/ops`). Public pages use `public/site.css` and `src/pages.ts` `pubHead`; the console keeps `gl.css` + `console.css`.

Live: https://greenlight-arctic.fly.dev (Fly app `greenlight-arctic`, region arn, one machine, 10 GB volume at `/data`). URL is in `RUNS/env/web_url`, ingest key in `RUNS/env/web_key` (header `x-gl-key`).

## Run

```
cd web && bun install
DATA_DIR=/bulk3/runs/arctichack/web/data PORT=8841 bun server.ts     # local, http://localhost:8841
cd web && ./deploy.sh                                                # Fly deploy, about 1 min, keeps the volume. Check `curl https://greenlight-arctic.fly.dev/healthz` after it (see Deploy below)
bun web/tools/sync.ts --watch                                        # push RUNS/biz/<slug>/ and RUNS/learn to the site (daemon, running now); also final-16x9.mp4, poster-16x9.jpg and a watermarked preview-16x9.mp4 (editor/cli.ts watermark)
bun web/tools/shots-v2.ts --url https://greenlight-arctic.fly.dev --slug SLUG --tag NAME [--full] [--wide]   # public pages, phone + desktop -> RUNS/review/web/v2-*.png
bun web/tools/fleet-push.ts                                          # nvidia-smi on every machine in RUNS/gpu/machines.json every 5 s -> /api/fleet (daemon, running now)
bun web/tools/shots.ts --url https://greenlight-arctic.fly.dev --slug kaffaroastery --cslug kaffaroastery --tag prod   # review stills -> RUNS/review/web/ (console from /ops; the key goes only on that request)
bun web/tools/shots.ts --url https://greenlight-arctic.fly.dev --only front --tag live   # front page at 1920x1080 and 390x844; prints whether it is one screen and how many films play
bun web/tools/shots.ts --only unlock --slug standin-web              # the unlock moment, 4 frames (pays and unpays the slug as a test, local server)
bun web/tools/standin.ts --push http://localhost:8841                # stand-in bundle for a local server only; never on the deployed site
```

`bun build` is blocked on the box by the heavy-guard hook; nothing here needs it.

## Pages

| URL | What |
|---|---|
| `/` | The studio reel: wordmark, "We make the ad first. If you like it, it is yours.", EUR 99, the films (wide on a desktop when they exist, vertical on a phone; tap for sound). Real businesses only, V2 films first (done.jsonl `"round":"v2-..."`, by critic score), V2 only once six exist. `public/front.js`. |
| `/ops?key=<key>` | Operator console (Hunt, Factory, Wall, Learning; keys 1 to 4). The key is `RUNS/env/web_key`; `?key=` sets a cookie for 7 days and redirects to the same URL without it, the `x-gl-key` header works too. Without key or cookie: 404. |
| `/ops?view=factory&slug=kaffaroastery` | Open a view on one business. `view=hunt|factory|wall|learning`. |
| `/ops?replay=40` | Replays the recorded feed at 40x, labelled "replay of a real run, 40x". `&from=<id>&to=<id>` pick a slice of `/api/feed`. |
| `/ops?view=wall&fill=48` | Layout test: repeats the real tiles up to 48 and says so in the footer. |
| `/ops?view=wall&decoders=32` | Cap on videos decoding at once on the Wall (default 48); the rest show posters. |
| `/v/<slug>` | Works by slug and with the private link `/v/<slug>?t=TOKEN` (`GET /api/admin/link/<slug>`, key). What is paid for (clean films, licence key, order: `/api/unlock/<slug>`) is given only with the token or the console key; a paid slug opened bare shows the watermarked preview and "This ad has been bought". Only the tokened link starts the 48 h clock. Buyer page: name, one plain line, the watermarked film with a Vertical/Wide switch when `preview-16x9.mp4` exists, the price (launch code as before), one CREEM button. After payment the clean film(s), downloads (vertical; wide when the film lane's `final-16x9.mp4` exists) and the licence key. `public/preview.js`. |
| `/v/<slug>?paid=1` | Return from CREEM: "Confirming your payment", then the watermark wipes off the playing video, downloads, license key, receipt. |
| `/go/<slug>?plan=single|pack|monthly[&code=CODE]` | Creates the CREEM checkout (creem lane's `createCheckout`, `code` = discount code) and redirects. |
| `/llms.txt`, `/api/agent` | Plain text: the one sentence, then the HTTP order as a side door. Linked from one footer line only. |
| `/agents`, `/mcp` | Off the public site (404) since the 13:35 EET note. The code is still there behind `GL_AGENT_DOCS=1`. |

## API

Write routes need `x-gl-key`. Since 14:10 EET the read routes with internal data need it too (header, `?key=`, or the `gl_ops` cookie that `/ops` sets): `/api/state`, `/api/feed`, `/api/stats`, `GET /api/events`, `/api/stream` without `?slug=`, `/api/fleet`, `/api/learn`, `/api/biz/<slug>` (not `?lite=1`), `/api/agent*`, `/llms.txt`, and `/m/<slug>/*` except `preview.mp4`, `preview-16x9.mp4`, `poster.jpg`, `poster-16x9.jpg`, `poster-s.jpg`, `tile.mp4`.

- `POST /api/ingest/<slug>` multipart, field name = path inside the bundle (`dossier.json`, `storyboard.json`, `status.json`, `poster.jpg`, `preview.mp4`, `final.mp4`, `shots/s1.mp4`, `blockout/s1/blockout.mp4`, `audio/music.json`, `audio/grid.json`, `audio/mix.json`, `thumbs/*`). JSON body `{dossier, storyboard, status}` also works. `?standin=1` flags the bundle. The server makes `tile.mp4` (Wall), `poster-s.jpg` and `peaks.json` (waveform) with ffmpeg.
- `POST /api/status` one Status or an array (contracts/types.ts). Drives the Factory over SSE.
- `POST /api/events` `{slug,type,value?,session?,test?}` (no key; `paid` needs the key). `GET /api/events?since=<id>`.
- `GET /api/stats` funnel per segment, counts, average seconds and dollars per ad.
- `GET /api/state`, `GET /api/biz/<slug>`, `GET /api/feed?from=&to=`, `GET /api/stream` (SSE; `?slug=` for one buyer page).
- `POST /api/fleet` `{machines:[...]}` from fleet-push, or the pipeline's queue counters; both are kept.
- `GET/POST /api/learn` the learn lane's `summary.json` (`models[].rounds[]`) and `arms.json`. Round media goes up through sync.ts to `/m/_learn/<round>/<file>`.
- `POST /api/creem/webhook` verified with the creem lane's `handleWebhook`; marks paid, stores the license key, emits `paid`, renders 1:1 and 16:9.
- `POST /api/agent/credits`, `GET /api/agent/credits/<checkout_id>?claim=`, `POST /api/agent/orders` (`authorization: Bearer gla_...`; 402 without credits), `GET /api/agent/orders/<id>`, `GET /api/agent/orders` (key; the queue for the pipeline), `POST /api/agent/orders/<id>` (key; set `status`, `slug`), `DELETE /api/agent/orders/<id>` (key). An order is stored only when its payment state is `paid`; paid orders show in the Factory and raise a toast.
- `DELETE /api/biz/<slug>`, `POST /api/admin/paid/<slug>` (test payment), `POST /api/admin/unpay/<slug>`, `POST /api/admin/config` `{"creem":{...}}`, `{"hidden":["boat"]}`, `{"front":["slug",...]}` (pin the front page films and their order; `[]` goes back to automatic) or `{"keenable_secrets":["whsec_..."]}`.
- `POST /api/keenable/monitor` Keenable monitor webhooks for the hunter. Standard Webhooks check (same as `verifyStandardWebhook` in hunter/lib/monitor.ts) against the secrets from the config call or `KEENABLE_WEBHOOK_SECRET`; with no secret set a delivery is stored as `verified:false`; a bad signature answers 401. `GET /api/keenable/monitor?since=<id>` (key) hands the stored deliveries back: `{deliveries:[{id, at, verified, headers, body}], last}`.
- `GET /api/ads` the films the front page plays.

Media: `/m/<slug>/<path>` is public with Range support and answers 402 for `final*`. The clean file is only at `/dl/<slug>/<name>?e=&s=` (HMAC, expires, needs a payment); `/api/unlock/<slug>` hands the links out once paid.

## What the front page plays

`frontAds()` in server.ts. A film is shown when it has a preview, is not a draft, a stand-in or a hidden slug, the hunter has not flagged the business (`dossier.signals.show.ok === false`), and it is a studio film (`studio.bundle.json` in the bundle) or its gate passed (`status.gate.pass`) or its critics scored 7.5 or more (`critique.json`). Order: Kaffa first, then studio films for real businesses by critics' score (`RUNS/films/done.jsonl`, pushed by sync.ts to `/m/_films/done.jsonl`; newest first while there is no score), six of them, then tonight's sponsors, then the rest; twelve at most. A pinned list (`{"front":[...]}`) replaces the order. The films are the watermarked previews; they are not links.

## Deploy

`./deploy.sh` copies `web/`, `creem/*.ts` and `contracts/` into `web/.stage` and runs `fly deploy` there. The director's commit job stashes the working tree for a moment (11:25 UTC: a deploy staged in that window shipped half the files and the site crash-looped for 3 minutes). So before a deploy boot the server once on an empty data dir, and after it check the stage and the site:

```
DATA_DIR=/bulk3/runs/arctichack/web/boot-check PORT=8859 timeout 5 bun server.ts    # must print "greenlight web on :8859"
./deploy.sh && grep -c hp-wrap .stage/web/src/pages.ts && curl -s https://greenlight-arctic.fly.dev/healthz
```

## Rules the site keeps

- Slugs in the hidden list (default `boat`) are stored but never shown, streamed or counted.
- Stand-ins and test payments are flagged in small type wherever they show. sync.ts does not push stand-ins or `_name` test bundles to the deployed site.
- The Learning funnel and the bandit are computed from stored events; when the learn lane posts `arms.json` its numbers replace the in-page ones.
