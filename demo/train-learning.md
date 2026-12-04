# What goes with an owner opening the page

Written by `python3 demo/train-learning.py` (also run by `bun demo/numbers-train.ts`). Read 2026-12-04 14:34 UTC. Counts only: no business, slug or address is in this file. The findings are written by rule from the tables, so a later run drops a sentence the data stopped backing.

## In short

- 1127 businesses were really mailed (1165 mails sent by mailq; 179 more hand-offs of the same campaign were cancelled before sending and reached nobody).
- 106 first opens are on record. 25 of them are machines. **81 owners opened: 7.2 % of those mailed** (95 % interval 5.8 to 8.8 %).
- Payments: none, so nothing here is about what makes an owner buy. An open is a page load, not a play and not a click on Buy.

## The findings that hold

1. **25 of the 106 recorded first opens came within a minute of the mail leaving, and we count them as machines, not owners.** They came 0.2 to 0.8 min after the mail left; the next fastest open took 1.1 min. That gap is what a mail scanner following the link looks like; the open log has no user agent, so which scanner was not checked. The honest count of owners who opened is at most 81 of 1127 mailed (7.2 %, 95 % interval 5.8 to 8.8 %). Each machine open also got a 48-hour `expires_at` in opens.jsonl (the launch-price window), so 25 windows were opened by no owner; whether the page still uses that window was not checked.
2. **Mails that landed in the owner's working day were opened about 2.3 times as often as mails that landed in their evening or night.** Between 09 and 18 local time: 54 of 530 (10.2 %). Outside it: 27 of 597 (4.5 %). Fisher exact p = 0.000; on the settled mails 52 of 448 against 27 of 533, p = 0.000. The far ends: FI 06 to 11 (morning) 16 of 63 (25.4 %) against US 23 to 05 (night) 1 of 102 (1.0 %). What this cannot say: 141 of the 530 daytime mails went to AU, so the hour and the country are one and the same difference in this data. It may be the time of day, or it may be that market.

## One sentence each for the stage

- "81 owners opened their page out of 1127 we mailed; our log said 106, and we threw out the 25 that arrived within a minute of sending because those were mail scanners, not people."
- "Mails that reached an owner during their working day were opened 54 of 530 times, against 27 of 597 in the evening and night; nearly all our daytime mails went to Australia, so we do not yet know if it is the hour or the country."
- "The critic's score does not predict who opens, and it should not: the owner has not seen the film before the click, so opens grade our mail, and only plays and payments will grade the film."

## Looked at, and no difference we can state

With 81 owner opens in total, a difference between two groups has to be large to show. "No difference we can state" means the data cannot tell, not that there is none.

- Sender alias family: sender-B addresses 24 of 257 (9.3 %) against sender-A addresses 22 of 410 (5.4 %), p = 0.059. Not a difference we can state at this reading.
- Critic score of the film: 8.0 and over 23 of 267 (8.6 %) against 7.5 to 7.99 48 of 752 (6.4 %), p = 0.262. No difference we can state.
- Address type: role or not: other local part (a name or a brand word) 45 of 601 (7.5 %) against role address (info@, hello@ ...) 36 of 526 (6.8 %), p = 0.729. No difference we can state.
- Owner name known: owner name known in the dossier 58 of 771 (7.5 %) against no owner name found 23 of 356 (6.5 %), p = 0.620. No difference we can state.
- Segment (hunter): ecom-deadline 10 of 117 (8.5 %) against ecom-marketer 3 of 162 (1.9 %), p = 0.018. No difference we can state.
- Hours since the mail was sent (how long the owner has had): 3 to 6 h ago 36 of 298 (12.1 %) against under 1.5 h ago 2 of 138 (1.4 %), p = 0.000. No difference we can state.
- Channel: only e-mail has enough sends. Instagram, LinkedIn and X are under 30 each (table below).
- Meta ads running or not: the ad library was not checked for these shops, so not measured.
- Film length (storyboard): 15 to 20 s 69 of 914, under 15 s 6 of 113, 15 s 4 of 95, unknown 2 of 5. Too little spread to read, and an owner cannot know the length before opening.

## What was counted

- Unit: a business whose first e-mail mailq really sent. Source: `mailq outbox --campaign tomorrows-studio-night --json`, status `sent`, joined to its slug through `RUNS/outreach/sent-night.jsonl` and `sendlist.json`. 1 sent mails could not be joined to a slug and are left out.
- Outcome ("owner open"): the first open of the owner page in `RUNS/outreach/opens.jsonl`, at least 1 min after the mail left. 6 rows marked `auto` (link previews) are left out. 0 opened pages belong to businesses outside this mail set.
- Not an experiment. Lists, countries and hours were not assigned at random; they moved together through the night.
- "Settled" columns: only mails sent at least 3 hours before this reading (981 businesses, 79 owner opens), because a mail sent minutes ago has had no chance yet.
- A group under 30 mailed businesses is shown and never concluded from. Tests are Fisher exact, two-sided. "Holds" needs p under 0.05 on all mails and on the settled mails, in the same direction. A dozen factors were looked at, so one p near 0.05 can be chance.
- Not checked: user agents of the opens, inbox or spam placement, how the sender assigns an alias to a mail.

## Charts

![Open rate by how long ago the mail was sent](train-charts/open-rate-by-hours-since-send.png)
![Open rate by country and local time of sending](train-charts/open-rate-by-country-and-local-time.png)
![Open rate by sender alias family](train-charts/open-rate-by-sender-alias.png)
![Minutes from the mail to the first open](train-charts/minutes-to-first-open.png)

## Tables

### Hours since the mail was sent (how long the owner has had)

Source: mailq outbox sent_at against the reading time.

| group | mailed | owner opens | rate | 95 % interval | machine opens (not counted) | settled: mailed | owner opens | rate | note |
|---|---|---|---|---|---|---|---|---|---|
| over 6 h ago | 683 | 43 | 6.3 % | 4.7 to 8.4 % | 18 | 683 | 43 | 6.3 % |  |
| 3 to 6 h ago | 298 | 36 | 12.1 % | 8.9 to 16.3 % | 7 | 298 | 36 | 12.1 % |  |
| under 1.5 h ago | 138 | 2 | 1.4 % | 0.4 to 5.1 % | 0 | 0 | 0 | no data |  |
| 1.5 to 3 h ago | 8 | 0 | 0.0 % | 0.0 to 32.4 % | 0 | 0 | 0 | no data | n too small to conclude |

Strongest contrast between groups of 30 or more: **3 to 6 h ago** 36 of 298 (12.1 %) against **under 1.5 h ago** 2 of 138 (1.4 %). Fisher exact p = 0.000 on all mails, the settled groups are under 30 so no second test. Verdict: no difference we can state.

### Critic score of the film

Source: RUNS/pipeline/night/state.json films[].score, else sendlist score.

| group | mailed | owner opens | rate | 95 % interval | machine opens (not counted) | settled: mailed | owner opens | rate | note |
|---|---|---|---|---|---|---|---|---|---|
| 7.5 to 7.99 | 752 | 48 | 6.4 % | 4.8 to 8.4 % | 17 | 659 | 47 | 7.1 % |  |
| 8.0 and over | 267 | 23 | 8.6 % | 5.8 to 12.6 % | 6 | 229 | 22 | 9.6 % |  |
| under 7.5 | 108 | 10 | 9.3 % | 5.1 to 16.2 % | 2 | 93 | 10 | 10.8 % |  |

Strongest contrast between groups of 30 or more: **8.0 and over** 23 of 267 (8.6 %) against **7.5 to 7.99** 48 of 752 (6.4 %). Fisher exact p = 0.262 on all mails, p = 0.252 on the settled mails. Verdict: no difference we can state.

### List the business came from

Source: state.json films[].list.

| group | mailed | owner opens | rate | 95 % interval | machine opens (not counted) | settled: mailed | owner opens | rate | note |
|---|---|---|---|---|---|---|---|---|---|
| ecom | 702 | 46 | 6.6 % | 4.9 to 8.6 % | 20 | 678 | 46 | 6.8 % |  |
| marketers | 162 | 3 | 1.9 % | 0.6 to 5.3 % | 4 | 61 | 1 | 1.6 % |  |
| finland | 129 | 19 | 14.7 % | 9.6 to 21.9 % | 0 | 122 | 19 | 15.6 % |  |
| farm-pulled | 63 | 6 | 9.5 % | 4.4 to 19.3 % | 0 | 63 | 6 | 9.5 % |  |
| not in the night run (Thursday film) | 18 | 6 | 33.3 % | 16.3 to 56.3 % | 1 | 18 | 6 | 33.3 % | n too small to conclude |
| ny | 15 | 0 | 0.0 % | 0.0 to 20.4 % | 0 | 7 | 0 | 0.0 % | n too small to conclude |
| au | 15 | 1 | 6.7 % | 1.2 to 29.8 % | 0 | 15 | 1 | 6.7 % | n too small to conclude |
| boston | 13 | 0 | 0.0 % | 0.0 to 22.8 % | 0 | 7 | 0 | 0.0 % | n too small to conclude |
| uswest | 7 | 0 | 0.0 % | 0.0 to 35.4 % | 0 | 7 | 0 | 0.0 % | n too small to conclude |
| helsinki | 3 | 0 | 0.0 % | 0.0 to 56.2 % | 0 | 3 | 0 | 0.0 % | n too small to conclude |

Strongest contrast between groups of 30 or more: **finland** 19 of 129 (14.7 %) against **marketers** 3 of 162 (1.9 %). Fisher exact p = 0.000 on all mails, p = 0.004 on the settled mails. Verdict: holds at this reading.

### Segment (hunter)

Source: RUNS/biz/SLUG/dossier.json segment.

| group | mailed | owner opens | rate | 95 % interval | machine opens (not counted) | settled: mailed | owner opens | rate | note |
|---|---|---|---|---|---|---|---|---|---|
| ecom-dtc-small | 423 | 26 | 6.1 % | 4.2 to 8.9 % | 16 | 415 | 26 | 6.3 % |  |
| ecom-marketer | 162 | 3 | 1.9 % | 0.6 to 5.3 % | 4 | 61 | 1 | 1.6 % |  |
| ecom-deadline | 117 | 10 | 8.5 % | 4.7 to 15.0 % | 1 | 109 | 10 | 9.2 % |  |
| ecom-ads-static | 80 | 5 | 6.2 % | 2.7 to 13.8 % | 1 | 77 | 5 | 6.5 % |  |
| ecom-cards | 39 | 1 | 2.6 % | 0.5 to 13.2 % | 2 | 36 | 1 | 2.8 % |  |
| ecom-social-pod | 34 | 4 | 11.8 % | 4.7 to 26.6 % | 0 | 32 | 4 | 12.5 % |  |
| bakery | 28 | 5 | 17.9 % | 7.9 to 35.6 % | 0 | 26 | 5 | 19.2 % | n too small to conclude |
| coffee-roastery | 27 | 2 | 7.4 % | 2.1 to 23.4 % | 0 | 27 | 2 | 7.4 % | n too small to conclude |
| skincare | 27 | 5 | 18.5 % | 8.2 to 36.7 % | 0 | 25 | 5 | 20.0 % | n too small to conclude |
| florist | 26 | 2 | 7.7 % | 2.1 to 24.1 % | 0 | 26 | 2 | 7.7 % | n too small to conclude |
| fashion | 25 | 4 | 16.0 % | 6.4 to 34.7 % | 0 | 24 | 4 | 16.7 % | n too small to conclude |
| chocolate | 18 | 2 | 11.1 % | 3.1 to 32.8 % | 0 | 15 | 2 | 13.3 % | n too small to conclude |
| jewellery | 15 | 0 | 0.0 % | 0.0 to 20.4 % | 0 | 14 | 0 | 0.0 % | n too small to conclude |
| food | 13 | 3 | 23.1 % | 8.2 to 50.3 % | 0 | 11 | 3 | 27.3 % | n too small to conclude |
| candles | 12 | 2 | 16.7 % | 4.7 to 44.8 % | 1 | 11 | 2 | 18.2 % | n too small to conclude |
| ceramics | 12 | 1 | 8.3 % | 1.5 to 35.4 % | 0 | 10 | 1 | 10.0 % | n too small to conclude |
| design | 9 | 0 | 0.0 % | 0.0 to 29.9 % | 0 | 8 | 0 | 0.0 % | n too small to conclude |
| ecom-amazon | 8 | 0 | 0.0 % | 0.0 to 32.4 % | 0 | 8 | 0 | 0.0 % | n too small to conclude |
| outdoor-gear | 7 | 1 | 14.3 % | 2.6 to 51.3 % | 0 | 7 | 1 | 14.3 % | n too small to conclude |
| craft-brewery | 6 | 0 | 0.0 % | 0.0 to 39.0 % | 0 | 6 | 0 | 0.0 % | n too small to conclude |
| icecream | 6 | 0 | 0.0 % | 0.0 to 39.0 % | 0 | 4 | 0 | 0.0 % | n too small to conclude |
| home-textiles | 5 | 1 | 20.0 % | 3.6 to 62.4 % | 0 | 5 | 1 | 20.0 % | n too small to conclude |
| sauna-products | 5 | 0 | 0.0 % | 0.0 to 43.4 % | 0 | 5 | 0 | 0.0 % | n too small to conclude |
| furniture | 5 | 1 | 20.0 % | 3.6 to 62.4 % | 0 | 4 | 1 | 25.0 % | n too small to conclude |
| tea | 4 | 0 | 0.0 % | 0.0 to 49.0 % | 0 | 2 | 0 | 0.0 % | n too small to conclude |
| toys | 3 | 0 | 0.0 % | 0.0 to 56.2 % | 0 | 3 | 0 | 0.0 % | n too small to conclude |
| kidswear | 3 | 0 | 0.0 % | 0.0 to 56.2 % | 0 | 3 | 0 | 0.0 % | n too small to conclude |
| gifts | 3 | 0 | 0.0 % | 0.0 to 56.2 % | 0 | 2 | 0 | 0.0 % | n too small to conclude |
| handmade-organic-facial-skincare--founder-made--finland- | 1 | 1 | 100.0 % | 20.7 to 100.0 % | 0 | 1 | 1 | 100.0 % | n too small to conclude |
| natural-deodorant--soap-and-body-care--own-products--finland- | 1 | 1 | 100.0 % | 20.7 to 100.0 % | 0 | 1 | 1 | 100.0 % | n too small to conclude |
| yarn-and-crafts | 1 | 1 | 100.0 % | 20.7 to 100.0 % | 0 | 1 | 1 | 100.0 % | n too small to conclude |
| stationery | 1 | 0 | 0.0 % | 0.0 to 79.3 % | 0 | 1 | 0 | 0.0 % | n too small to conclude |
| pet-products | 1 | 0 | 0.0 % | 0.0 to 79.3 % | 0 | 1 | 0 | 0.0 % | n too small to conclude |

Strongest contrast between groups of 30 or more: **ecom-deadline** 10 of 117 (8.5 %) against **ecom-marketer** 3 of 162 (1.9 %). Fisher exact p = 0.018 on all mails, p = 0.100 on the settled mails. Verdict: same direction in the settled mails, not firm.

### Country

Source: sendlist country, else dossier.

| group | mailed | owner opens | rate | 95 % interval | machine opens (not counted) | settled: mailed | owner opens | rate | note |
|---|---|---|---|---|---|---|---|---|---|
| US | 478 | 14 | 2.9 % | 1.8 to 4.9 % | 10 | 340 | 12 | 3.5 % |  |
| AU | 155 | 15 | 9.7 % | 6.0 to 15.4 % | 3 | 155 | 15 | 9.7 % |  |
| GB | 151 | 11 | 7.3 % | 4.1 to 12.6 % | 7 | 150 | 11 | 7.3 % |  |
| FI | 148 | 26 | 17.6 % | 12.3 to 24.5 % | 1 | 141 | 26 | 18.4 % |  |
| CA | 142 | 7 | 4.9 % | 2.4 to 9.8 % | 4 | 142 | 7 | 4.9 % |  |
| IE | 44 | 8 | 18.2 % | 9.5 to 32.0 % | 0 | 44 | 8 | 18.2 % |  |
| NZ | 8 | 0 | 0.0 % | 0.0 to 32.4 % | 0 | 8 | 0 | 0.0 % | n too small to conclude |
| SE | 1 | 0 | 0.0 % | 0.0 to 79.3 % | 0 | 1 | 0 | 0.0 % | n too small to conclude |

Strongest contrast between groups of 30 or more: **FI** 26 of 148 (17.6 %) against **US** 14 of 478 (2.9 %). Fisher exact p = 0.000 on all mails, p = 0.000 on the settled mails. Verdict: holds at this reading.

### Owner's local hour when the mail left

Source: mailq sent_at in the time zone of the sendlist row or dossier, else one zone per country (US = New York, CA = Toronto, AU = Sydney).

| group | mailed | owner opens | rate | 95 % interval | machine opens (not counted) | settled: mailed | owner opens | rate | note |
|---|---|---|---|---|---|---|---|---|---|
| 06 to 11 (morning) | 398 | 37 | 9.3 % | 6.8 to 12.6 % | 7 | 259 | 35 | 13.5 % |  |
| 18 to 22 (evening) | 365 | 16 | 4.4 % | 2.7 to 7.0 % | 11 | 365 | 16 | 4.4 % |  |
| 12 to 17 (afternoon) | 214 | 20 | 9.3 % | 6.1 to 14.0 % | 3 | 207 | 20 | 9.7 % |  |
| 23 to 05 (night) | 150 | 8 | 5.3 % | 2.7 to 10.2 % | 4 | 150 | 8 | 5.3 % |  |

Strongest contrast between groups of 30 or more: **06 to 11 (morning)** 37 of 398 (9.3 %) against **18 to 22 (evening)** 16 of 365 (4.4 %). Fisher exact p = 0.010 on all mails, p = 0.000 on the settled mails. Verdict: holds at this reading.

### Address type: role or not

Source: the ROLE rule of pipeline/ph-sync.ts on the local part.

| group | mailed | owner opens | rate | 95 % interval | machine opens (not counted) | settled: mailed | owner opens | rate | note |
|---|---|---|---|---|---|---|---|---|---|
| other local part (a name or a brand word) | 601 | 45 | 7.5 % | 5.6 to 9.9 % | 15 | 478 | 43 | 9.0 % |  |
| role address (info@, hello@ ...) | 526 | 36 | 6.8 % | 5.0 to 9.3 % | 10 | 503 | 36 | 7.2 % |  |

Strongest contrast between groups of 30 or more: **other local part (a name or a brand word)** 45 of 601 (7.5 %) against **role address (info@, hello@ ...)** 36 of 526 (6.8 %). Fisher exact p = 0.729 on all mails, p = 0.294 on the settled mails. Verdict: no difference we can state.

### Address type: own domain or free webmail

Source: the FREE rule of pipeline/ph-sync.ts.

| group | mailed | owner opens | rate | 95 % interval | machine opens (not counted) | settled: mailed | owner opens | rate | note |
|---|---|---|---|---|---|---|---|---|---|
| own domain | 1087 | 78 | 7.2 % | 5.8 to 8.9 % | 24 | 947 | 76 | 8.0 % |  |
| free webmail (gmail, outlook ...) | 40 | 3 | 7.5 % | 2.6 to 19.9 % | 1 | 34 | 3 | 8.8 % |  |

Strongest contrast between groups of 30 or more: **free webmail (gmail, outlook ...)** 3 of 40 (7.5 %) against **own domain** 78 of 1087 (7.2 %). Fisher exact p = 0.761 on all mails, p = 0.750 on the settled mails. Verdict: no difference we can state.

### Owner name known

Source: dossier contact.owner_name.

| group | mailed | owner opens | rate | 95 % interval | machine opens (not counted) | settled: mailed | owner opens | rate | note |
|---|---|---|---|---|---|---|---|---|---|
| owner name known in the dossier | 771 | 58 | 7.5 % | 5.9 to 9.6 % | 21 | 646 | 56 | 8.7 % |  |
| no owner name found | 356 | 23 | 6.5 % | 4.3 to 9.5 % | 4 | 335 | 23 | 6.9 % |  |

Strongest contrast between groups of 30 or more: **owner name known in the dossier** 58 of 771 (7.5 %) against **no owner name found** 23 of 356 (6.5 %). Fisher exact p = 0.620 on all mails, p = 0.387 on the settled mails. Verdict: no difference we can state.

### Film length (storyboard)

Source: RUNS/biz/SLUG/storyboard.json duration_s (the planned length, not a probe of the file).

| group | mailed | owner opens | rate | 95 % interval | machine opens (not counted) | settled: mailed | owner opens | rate | note |
|---|---|---|---|---|---|---|---|---|---|
| 15 to 20 s | 914 | 69 | 7.5 % | 6.0 to 9.4 % | 20 | 806 | 68 | 8.4 % |  |
| under 15 s | 113 | 6 | 5.3 % | 2.5 to 11.1 % | 3 | 93 | 5 | 5.4 % |  |
| 15 s | 95 | 4 | 4.2 % | 1.6 to 10.3 % | 2 | 77 | 4 | 5.2 % |  |
| unknown | 5 | 2 | 40.0 % | 11.8 to 76.9 % | 0 | 5 | 2 | 40.0 % | n too small to conclude |

Strongest contrast between groups of 30 or more: **15 to 20 s** 69 of 914 (7.5 %) against **15 s** 4 of 95 (4.2 %). Fisher exact p = 0.300 on all mails, p = 0.390 on the settled mails. Verdict: no difference we can state.

### Sender address family

Source: mailq outbox from_addr: the domain name without get/try/use/join and hq.

| group | mailed | owner opens | rate | 95 % interval | machine opens (not counted) | settled: mailed | owner opens | rate | note |
|---|---|---|---|---|---|---|---|---|---|
| sender-A addresses | 410 | 22 | 5.4 % | 3.6 to 8.0 % | 11 | 410 | 22 | 5.4 % |  |
| sender-D addresses | 396 | 34 | 8.6 % | 6.2 to 11.8 % | 7 | 319 | 34 | 10.7 % |  |
| sender-B addresses | 257 | 24 | 9.3 % | 6.4 to 13.5 % | 6 | 188 | 22 | 11.7 % |  |
| sender-C addresses | 39 | 0 | 0.0 % | 0.0 to 9.0 % | 0 | 39 | 0 | 0.0 % |  |
| gmail addresses | 25 | 1 | 4.0 % | 0.7 to 19.5 % | 1 | 25 | 1 | 4.0 % | n too small to conclude |

Strongest contrast between groups of 30 or more: **sender-B addresses** 24 of 257 (9.3 %) against **sender-C addresses** 0 of 39 (0.0 %). Fisher exact p = 0.054 on all mails, p = 0.017 on the settled mails. Verdict: no difference we can state.

### Meta ads

Source: dossier ads_active / ads.active.

| group | mailed | owner opens | rate | 95 % interval | machine opens (not counted) | settled: mailed | owner opens | rate | note |
|---|---|---|---|---|---|---|---|---|---|
| ad library not checked | 1127 | 81 | 7.2 % | 5.8 to 8.8 % | 25 | 981 | 79 | 8.1 % |  |

Fewer than two groups reach 30 mailed businesses: nothing to compare.

### Minutes from the mail to the first open

25 of the 106 first opens came 0.2 to 0.8 min after the mail left; the next fastest took 1.1 min. Nobody reads a mail and clicks in under a minute 25 times, so these are counted as machines (mail scanners that follow links) and kept out of every rate here. Which scanner: not checked (the open log has no user agent).

Over the 81 owner opens: median 45 min, a quarter within 12 min, three quarters within 135 min, slowest 718 min. Within 10 min: 19. Within 60 min: 48. Within 180 min: 65.
The slow tail is cut off by the reading time: the oldest mail is 15.5 hours old and half of them are under 8.7 hours old, so the true median is longer than this.

### Channel

E-mail is the only channel with enough sends to read. The others, from `sent-night.jsonl` rows not marked failed (a business can be in several rows, and LinkedIn connects went mostly to owners who had already opened, so there the open came first):

| channel | businesses | of them with an opened page | note |
|---|---|---|---|
| e-mail | 1127 | 81 | the tables above; 25 more were machine opens |
| linkedin_message | 21 | 0 | n too small to conclude |
| instagram | 20 | 4 | n too small to conclude |
| linkedin_connect | 12 | 0 | n too small to conclude |
| linkedin | 1 | 0 | n too small to conclude |
| x | 1 | 0 | n too small to conclude |

### Bounces

48 of the 1127 mailed businesses have a bounce in mailq that names their address (4.3 %); 1 of those have an owner open, 0 a machine open.

