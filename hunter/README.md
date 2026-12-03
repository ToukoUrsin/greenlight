# hunter (lane: hunter)

Finds small businesses worth making an ad for, and reads everything public about them, with Keenable.

All commands run from the repo root. They re-exec themselves under the Claude gateway (`hsec exec --only CLAUDE_GATEWAY_KEY -- claude-gateway`) for the few Claude calls (photo judging, verbatim quote extraction, translation, Time Machine headline reading). Keenable key: `~/.keenable/config.json` (never printed).

```bash
bun hunter/cli.ts dossier https://kaffaroastery.fi --segment coffee-roastery [--city Helsinki] [--kind smb|tech] [--name N] [--slug S] [--fast] [--force]
bun hunter/cli.ts refresh SLUG[,SLUG] | --all [--no-geo] [--no-ads] [--no-llm] [--force]   # re-check in place; ids only appended
bun hunter/cli.ts ads --segment coffee-roastery[,bakery]   # per-segment pool of long-running competitor ads -> RUNS/hunter/ads/<segment>.json
bun hunter/cli.ts quotes SLUG[,SLUG]                     # dig deeper for real customer quotes (10 more searches), append + tag
bun hunter/cli.ts products SLUG[,SLUG] | --thin          # the shop's own catalogue (Shopify products.json / WooCommerce Store API), else Keenable fetch+schema with verbatim check; append
bun hunter/cli.ts photos SLUG [--pages URL,URL]          # crawl more internal pages for product photos, append photo-NN
bun hunter/cli.ts fonts SLUG | --all                     # download font files (Google TTF + the site's own @font-face files) -> assets/fonts/
bun hunter/cli.ts show SLUG | --all                      # makes-own / retailer / third-party IP / people-in-photo check -> signals.show
bun hunter/cli.ts batch FILE --concurrency 7            # FILE lines: "URL segment [kind] [city]"
bun hunter/cli.ts hunt --segment bakery --city Helsinki --n 6 [--dossiers 3]   # ranked candidates; no --segment = split by RUNS/learn/arms.json
bun hunter/cli.ts list [--json]                          # every dossier with score, reviews, photos, Keenable calls and cost
bun hunter/cli.ts table --segment coffee-roastery --city Helsinki   # one Keenable SELECT query: sourced table of businesses (2-3 min)
bun hunter/cli.ts monitor create [--webhook https://PUBLIC/hook] | pages | trigger | poll [--dossier] | backfill [--days 21] | serve [--port 8787] | list
```

## Rules the dossier keeps (for other lanes)
- **Append-only, stable ids.** A re-run reuses the old evidence id for the same source + quote/claim, appends new ids above the old max, carries old evidence over (`carried_over: true`) and never drops a verified quote. Removed items stay resolvable in `evidence[]` and are listed in `history_dropped`, `competitor_ads_dropped`, `signals.trigger_rejected`.
- **Frozen once boarded.** When `RUNS/biz/<slug>/storyboard.json` exists, `dossier` and `refresh` leave the dossier untouched unless `--force` is given. `fonts`, `show`, `quotes`, `photos` only add.
- **Writes are atomic** (tmp file + rename).
- `--fast`: fewer review queries/pages, no about/contact fetch, no competitor reads (the segment pool is used), no font download (every model call is Fable 5.2 at high effort since 14:16 EET, --fast too). Measured 75-85 s (box load 40-300), 16 Keenable calls, USD 0.06.

## Checks run by `refresh` (sticky: each runs once per item)
- Trigger: Haiku answers `same` (same business, not a namesake / directory / someone else's event) and `recent`; a deterministic guard rejects any trigger whose named years are all past or whose dd.mm.yyyy date is over 30 days old. Kept: `signals.trigger_en`, `trigger_evidence_id`.
- Time Machine: each snapshot checked to be the same business (another owner's earlier site is moved to `history_dropped`).
- Reviews: tagged `about` (product|place|service|price|other), `ad_safe`, `about_business`; SMB quotes are never dropped, only tagged; ad_safe first.
- Geo: address from site / Keenable search, Nominatim on "street number, postcode" first; `facts.geo_precision` street-number | street | postcode; city centroids removed.
- Competitor ads: from the segment pool (own domain excluded), top 6 by `days_running`, each with the real creative `assets/compad-<library_id>.jpg`.
- Brand: `feel` always 3 lowercase words, colour `roles`, fonts cleaned and mapped to Google Fonts (`font_hint` "Display / Text", `fonts_clean`), `font_files` with downloaded files.

## What a dossier does (about 60-100 s, about 16-25 Keenable calls, about USD 0.10)
1. **Site capture** (headless Chrome, playwright-core): desktop 1440x900 + full page, phone 390x844 @3x; computed fonts; colours weighted by painted area; every image (largest srcset); logo (SVG rendered to PNG).
   Tech kind also: pricing / product / docs pages at 1440 and phone.
2. **Keenable fetch + JSON schema** on homepage, about and contact pages: name, one-liner, address, founder-run, chain, products, tone, news.
3. **Reviews**: 5-6 Keenable searches (EN + FI, `--site` tripadvisor / reddit / news.ycombinator / x.com / producthunt), one Keenable fetch of up to 10 pages, Claude extracts quotes, and a quote is kept only if its text is found verbatim in the raw page. Non-English quotes keep the original plus `translation_en` (marked translated). Authors as first name + initial.
4. **Meta Ad Library** via Keenable fetch (raw page, parsed here): own ads (count, video or not, Library IDs) and competitor ads in the segment, including a `start_date[max]` query that surfaces ads running 150+ days; each ad links to its own Library page.
5. **Time Machine**: versions of the homepage (free), one snapshot per year read, headline extracted and checked verbatim against the archived text.
6. **Trigger**: Keenable search with `published_after` (120 days) for launches/news naming the business, else the news on their homepage.
7. **Photos**: shop/product/gallery pages crawled, Shopify `products.json` read when present, URLs upgraded to the largest size (Shopify, Squarespace, Wix, WordPress), downloaded, measured, de-duplicated, and a contact sheet judged by Claude vision: only real, clean product / place / people photos are kept (assets/photo-NN.*, sorted best first, w/h recorded). `assets/contact-kept.jpg` shows what was kept.
8. **Brand**: measured colours (CSS + screenshot + logo), fonts, feel (2-3 words), colour roles.
9. **lat/lon**: OpenStreetMap Nominatim from the street address only (precision recorded; no city centroids).
10. **Score** 0..100 with reasons; `keenable` block + `keenable_log.json` (every call, ms, cost).

## Hunt
Keenable search (5 queries per segment, EN + FI) plus listicle pages read with a schema to pull named businesses → one Keenable fetch with a qualification schema per 20 homepages (small independent, founder-run, chain, agency, visual consumer product, photo quality, city) → Meta Ad Library check for the top → ranked list in `RUNS/hunter/hunts/*.json` and `RUNS/hunter/candidates.jsonl`. Segments: `coffee-roastery bakery ceramics craft-brewery chocolate skincare florist design jewellery distillery candles fashion bike-shop icecream tea`.

## Table (Keenable SELECT)
One SQL query over live web search (`WEB_SEARCH` of 6 EN/FI queries, `SEM_MATCH` filter, `SEM_EXTRACT_ALL` with per-field evidence), then `SEM_NORM` groups spellings of the same business and counts distinct source URLs. Measured: Helsinki coffee roasteries 870 extracted rows -> 60 businesses in 139 s; ceramics 325 rows in 93 s. Output: `RUNS/hunter/select/<segment>-<city>.json` (SQL, rows with evidence, grouped table).

## Monitor (trigger: make the ad before they ask)
Page monitors (`monitor pages`): one Keenable page monitor per dossier homepage, hourly, `watch_for` "a new product, collection, seasonal item, menu, event or opening" (tech: product, feature, model, pricing or launch); `poll` reads their `/versions` (the first version is the baseline and is not a trigger) and appends each change to the dossier (`signals.monitor_changes[]` + a `keenable-monitor` evidence id; not promoted to `signals.trigger`, a note flags lists that look like rotation). Two narrow search monitors every 10 min with `include_domains`: `tracked-smb-launches` (every SMB dossier domain) and `sponsor-launches`. Also two broad Keenable topic monitors (every 30 min, typed output: business_name, website, city, what_is_new, segment): Helsinki-area small business launches, and Finnish founder-run brand launches. `monitor poll` appends new results to `RUNS/hunter/triggers.jsonl` (`--dossier` builds a dossier for each named website). `monitor serve` is a webhook receiver with Standard Webhooks signature checks; webhooks need a public https URL (web lane), then `monitor create --webhook URL` (state in RUNS/hunter/monitors.json, secrets in RUNS/env/). Monitors do not backfill, so `monitor backfill` runs the same topics as dated Keenable searches (last 21 days) plus one fetch+schema over 20 pages and appends launches marked `backfill: true` (measured: 7 calls, USD 0.10, 12 launches).

Open source used: playwright-core (Apache-2.0), ImageMagick, OpenStreetMap Nominatim (data ODbL).
