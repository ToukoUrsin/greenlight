# Thursday's submission against now

Written by `bun demo/numbers-train.ts` on 2026-12-04 14:34 UTC (16:34 EET). Run it again to refresh every number; run it at 16:30 EET to freeze them for the submission. RUNS = `/bulk3/runs/arctichack`.

Thursday's column comes from Thursday's own files: `demo/numbers.json` (measured 2026-12-03 15:01 UTC) and the form text in `SUBMISSION.md`. Where Thursday left no source, the cell says "not measured". Nothing is typed in by hand.

| | Thursday 3.12. | Now |
|---|---|---|
| **Businesses found** | 415 | 6,086 |
| **Businesses researched (a dossier on disk)** | 125 | 6,072 |
| **Films that passed the critic** | 32 (the form said 35 finished ads) | 1,682 |
| **Films published on an owner page with a buy button** | 0 | 1,680 |
| **Messages written** | 37 | 1,173 |
| **Businesses mailed (the mail really left)** | 0 | 1,128 (1,165 mails sent) |
| **Owners who opened their page** | 0 | 81 (106 first opens on record, 25 of them under a minute after the mail left: machines) |
| **Payments and EUR** | 0 real (CREEM in test mode) | 1 payments, revenue 10,702 (CREEM live store), 2 transactions listed |
| **Films passed per hour** | 11.7 (32 films first passed over 2.7 h) | 107.3 over the whole run (15.7 h), 0 in the last 60 min |
| **Median minutes per film** | 24.2 | 26.9 from its last start to the verdict; 42.3 of stage time over all rounds |
| **GPU USD per film** | not measured per film ($183.14 of GPU job time over 1409 jobs of every kind) | 0.16 mean over 1887 finished films (sum 305) |
| **Films in flight at once** | not measured | 0 now (ceiling 180; the highest ceiling the run set itself was 280) |
| **Critic rejections by reason** | not measured | 205 of 1,887 ended films: 70 critic FAIL at 7 or more (a sub-score under its floor), 57 score 6 to 7, 40 score under 5, 23 score 5 to 6, 6 legal flag, 5 own name garbled, 2 priority film under its bar, 1 stand-in footage, 1 another brand's product |
| **Countries reached by mail** | 0 | 8: US 469, unknown 158, GB 147, AU 143, CA 142, IE 43, FI 17, NZ 8, SE 1 |
| **Bounce rate** | none (nothing was sent) | 4.3 % (50 bounces on 1,165 mails sent) |
| **Films held back before sending** | not measured | 524 held and 34 looked at and released (hold-reasons.tsv); 501 on hold.txt now; 33 send rows with a hard block; 514 passed films flagged hold by the film run |
| **Real money spent (USD)** | not measured | 21.58 of a 100 cap |

## Where each number comes from

| row | source now | source last written (UTC) | read at (UTC) | Thursday's source | note |
|---|---|---|---|---|---|
| Businesses found | count of RUNS/biz/* folders (one per business a hunter wrote a record for), test and stand-in folders left out | 2026-12-04 14:26 | 14:34:39 | SUBMISSION.md of 3.12., line "Today: ..." (~/work/arctichack-publish/SUBMISSION.md); same count in demo/numbers.json HUNT_BUSINESSES (measured 2026-12-03 15:01 UTC) | 5,509 are in the night run's lists (RUNS/pipeline/night/state.json); the hunt file Thursday counted (RUNS/hunter/candidates.jsonl) now holds 1,291 distinct sites. Most of the new ones are online sellers from the ecom crawl (hunter/ecom-*). |
| Businesses researched (a dossier on disk) | count of RUNS/biz/*/dossier.json, stand-ins left out (Thursday's rule) | 2026-12-04 14:26 | 14:34:39 | SUBMISSION.md of 3.12., line "Today: ..." (~/work/arctichack-publish/SUBMISSION.md); demo/numbers.json DOSSIERS (measured 2026-12-03 15:01 UTC) | Finished film folders are moved off this disk when it fills, so the count now is a floor. |
| Films that passed the critic | RUNS/pipeline/night/state.json films with state passed (STATUS.md says 1682 at its last write) | 2026-12-04 14:34 | 14:34:39 | demo/numbers.json FILMS_PASSED (measured 2026-12-03 15:01 UTC); SUBMISSION.md of 3.12., line "Today: ..." (~/work/arctichack-publish/SUBMISSION.md) | Bar the night ran at: the critic's PASS, score 7 or more, every on-screen text backed, no hard block. Mean score of the passed: 7.78. |
| Films published on an owner page with a buy button | RUNS/pipeline/night/state.json passed films with publish.state ok | 2026-12-04 14:34 | 14:34:39 | RUNS/watch/real-money.jsonl: tomorrowsstudio.com was bought 2026-12-03 22:49 UTC, after the submission | The pages themselves were not fetched by this script: a fetch counts as an owner's open. |
| Messages written | RUNS/pipeline/night/state.json passed films with reachout.state ok | 2026-12-04 14:34 | 14:34:39 | demo/numbers.json REACHOUTS (measured 2026-12-03 15:01 UTC); SUBMISSION.md of 3.12., line "Today: ..." (~/work/arctichack-publish/SUBMISSION.md) |  |
| Businesses mailed (the mail really left) | mailq outbox --campaign tomorrows-studio-night, status sent, joined to businesses through RUNS/outreach/sent-night.jsonl | 2026-12-04 14:17 | 14:34:39 | SUBMISSION.md of 3.12., line "Today: ..." (~/work/arctichack-publish/SUBMISSION.md) ("none sent") | 1,280 businesses were handed to the mail queue (sent-night.jsonl); 179 of those mails were cancelled before sending and 3 are in another state (3 queued). Other channels, rows not marked failed: 21 linkedin_message, 20 instagram, 12 linkedin_connect, 1 linkedin, 1 x. |
| Owners who opened their page | RUNS/outreach/opens.jsonl, rows marked auto left out, against mailq sent_at | 2026-12-04 14:28 | 14:34:39 | SUBMISSION.md of 3.12., line "Today: ..." (~/work/arctichack-publish/SUBMISSION.md) (nothing was sent, so nothing could be opened) | An open is a page load, not a play or a click on Buy. Detail: demo/train-learning.md. |
| Payments and EUR | bun creem/cli.ts stats and transactions against https://api.creem.io (RUNS/env/creem.json) | 2026-12-03 22:32 | 14:34:39 | SUBMISSION.md of 3.12., line "Today: ..." (~/work/arctichack-publish/SUBMISSION.md) | CREEM gives revenue in the smallest currency unit; it is 0 either way while there is no payment. |
| Films passed per hour | RUNS/pipeline/night/state.json: passed films over the time since started_at; ended_at in the last hour | 2026-12-04 14:34 | 14:34:39 | RUNS/films/done.jsonl, rows up to the submission at 15:18 UTC: distinct films over the time from the first to the last | Thursday's figure is our own division from Thursday's rows; nobody reported it on Thursday. |
| Median minutes per film | RUNS/pipeline/night/state.json passed films minutes; sum of t (stage seconds) over 1887 finished films | 2026-12-04 14:34 | 14:34:39 | demo/numbers.json MIN_PER_AD (measured 2026-12-03 15:01 UTC) | Not the same clock on both days: Thursday is the ledger's median per ad, one film at a time by hand; now 180 run at once. |
| GPU USD per film | RUNS/pipeline/night/state.json gpu_usd of passed and failed films (the shots stage, as gl make counts it) | 2026-12-04 14:34 | 14:34:39 | demo/numbers.json GPU_COST (measured 2026-12-03 15:01 UTC) | Job time on the LTX machines, not rented time. Rented: USD/EUR 1451 spent since the watch started, across 4 Verda accounts (RUNS/watch/status.json, mixed currencies added as they are). |
| Films in flight at once | RUNS/pipeline/night/state.json films with state running, and conc; RUNS/pipeline/night/metrics.jsonl max conc | 2026-12-04 14:34 | 14:34:39 | no source: Thursday's films were started one at a time | LTX 2.5 machines answering now: 12; render farm cores: 518 (metrics.jsonl, last row). |
| Critic rejections by reason | RUNS/pipeline/night/state.json failed films, why and score read as failKind() in pipeline/night.ts does | 2026-12-04 14:34 | 14:34:39 | no source: Thursday kept no tally of rejected films | Infrastructure fails: none. Not started at all: 566 (515 hunter, 28 no e-mail address found, 11 gate, 9 shop closed or sold out, seen before the, 2 test dir, 1 shop takes a stand against AI or machine). |
| Countries reached by mail | mailq outbox (sent) joined to RUNS/outreach/sendlist.json country | 2026-12-04 13:31 | 14:34:39 | SUBMISSION.md of 3.12., line "Today: ..." (~/work/arctichack-publish/SUBMISSION.md) (nothing was sent) |  |
| Bounce rate | mailq replies tomorrows-studio-night --all, category bounce, over mailq outbox status sent | live call | 14:34:39 | SUBMISSION.md of 3.12., line "Today: ..." (~/work/arctichack-publish/SUBMISSION.md) | All inbound on the campaign: 50 bounce, 24 auto, 8 reply, 3 ooo, 1 referral, 1 not_interested, 1 optout. |
| Films held back before sending | RUNS/outreach/hold-reasons.tsv, hold.txt, sendlist.json hard_blocker; RUNS/pipeline/night/state.json hold | 2026-12-04 14:27 | 14:34:39 | no source: Thursday had no send step, so no check before it | The four counts overlap; they are not added up. |
| Real money spent (USD) | RUNS/watch/real-money.jsonl, sum of usd | 2026-12-04 09:06 | 14:34:39 | no source in Thursday's files | Credits (Verda, Keenable, seats) are not in this row. |

## What the night taught us (detail and charts: [train-learning.md](train-learning.md))

1. **25 of the 106 recorded first opens came within a minute of the mail leaving, and we count them as machines, not owners.** They came 0.2 to 0.8 min after the mail left; the next fastest open took 1.1 min. That gap is what a mail scanner following the link looks like; the open log has no user agent, so which scanner was not checked. The honest count of owners who opened is at most 81 of 1127 mailed (7.2 %, 95 % interval 5.8 to 8.8 %). Each machine open also got a 48-hour `expires_at` in opens.jsonl (the launch-price window), so 25 windows were opened by no owner; whether the page still uses that window was not checked.
2. **Mails that landed in the owner's working day were opened about 2.3 times as often as mails that landed in their evening or night.** Between 09 and 18 local time: 54 of 530 (10.2 %). Outside it: 27 of 597 (4.5 %). Fisher exact p = 0.000; on the settled mails 52 of 448 against 27 of 533, p = 0.000. The far ends: FI 06 to 11 (morning) 16 of 63 (25.4 %) against US 23 to 05 (night) 1 of 102 (1.0 %). What this cannot say: 141 of the 530 daytime mails went to AU, so the hour and the country are one and the same difference in this data. It may be the time of day, or it may be that market.

For the stage:

- "81 owners opened their page out of 1127 we mailed; our log said 106, and we threw out the 25 that arrived within a minute of sending because those were mail scanners, not people."
- "Mails that reached an owner during their working day were opened 54 of 530 times, against 27 of 597 in the evening and night; nearly all our daytime mails went to Australia, so we do not yet know if it is the hour or the country."
- "The critic's score does not predict who opens, and it should not: the owner has not seen the film before the click, so opens grade our mail, and only plays and payments will grade the film."

## What this does not show

- Plays of the film and clicks on Buy: not read here. The pages began reporting them to PostHog on 4.12. (`pipeline/ph-sync.ts`, `frontend/src/analytics.ts`); this script does not query PostHog.
- Whether a mail reached the inbox or the spam folder: not measured.
- The owner pages were not opened by this script, on purpose.
