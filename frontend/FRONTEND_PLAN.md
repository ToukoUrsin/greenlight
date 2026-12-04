# Greenlight frontend: the studio's letter

*Written 2026-12-03 15:22 EET (UTC+2). This replaces the Two-Worlds plan that stood in this file and the dark Screening Room plan in `ideas/frontend-redesign-plan.md`. Both are in git history. The autopsy and the measured facts in the redesign plan still hold; its look does not.*

*Since 15:50 the letter and the paper trail are being wired to the sheet (one typed page per business, with edits that come back as takes). That work and the current state of these pages are in [../STATE_AND_PLAN.md](../STATE_AND_PLAN.md).*

## The flow since 16:45: two doors into one room

*This section is current. The page-by-page sections further down describe the 15:22 plan; where they differ (the portfolio page, the reply slip kept in the browser, `/how/<slug>`), this section and the code are right.*

Every owner ends up on their own page, `/v/<slug>`, and that page is the whole product for them. There are two ways in:

- **We find them.** The private link in our message opens the page directly. The link is the key: no account, no password.
- **They come back, or find us.** The landing page `/` has one door in its header, "Log in" (`/login`), where the code from our message opens the same page. When this build is shown the code is filled in for a demo owner and the page says so (`src/data/demo.ts`). A browser that has opened an owner's page sees "Your page" in place of "Log in".

The owner's page says whose it is and has four sections in plain words:

| Section | What is there |
|---|---|
| Your ad | The letter, the film, then the price and the one green button; once bought, "It is yours" and the main download |
| Changes | Every version asked for, and the form to ask for another (the sheet's own options, one line, one note) |
| Files | Once bought: the clean films, the licence key, the receipt. Before: what will appear there |
| About you | Their sheet in sentences, each line with where it came from, each correctable. A line we could not find is a question to the owner. `src/pages/AboutYou.tsx` |

Also connected: "No thanks" is sent to the sheet service as a note; a bought page links another owner to the order form; a private link that leads nowhere has its own page; no public page links to our own side, which is reached by typing its address.

**Our own side, `/portal` (rebuilt 17:50).** It is an internal tool, written for us and not for a visitor: plain labels, numbers, a queue and links, with no headlines that argue a point and no explanation of our own model. Same paper, ink and typeface as the owner's pages; five words across the top; thin ink charts with direct labels; green only for bought or passed. The footer shows how fresh each data source is. An earlier dark console with tiles and uppercase labels is gone.

| Place | Answers | What is on it |
|---|---|---|
| Today | What is waiting for us, and the day's counts | The counts in one line (found, researched, films, passed two critics, messages written, sent, bought); key figures; the queue (requests with a reply link, changes not re-cut, failed films, messages to approve); the day's curve; activity in groups |
| Pipeline | Where do things get stuck and what does each stage cost | Research per city with the reasons businesses were dropped and the hunt step by step; cost and time per stage; every business as a row across the day (research, production, film); critic scores by dimension and the faults that became craft rules |
| Businesses | The list | A table, a board by stage, or a light map, in three cities; any business opens its file (why it qualified, the message written for it, the script and critic rounds, competitors' ads, every logged step, the facts kept) |
| Customers | What has each owner taught us | The trust ladder with how many businesses stand on each step; each owner's changes; which line owners change most; the six decisions the studio learns, each marked as resting on a measurement or a stand-in |
| Money | Does it pay | Payments, requests, cost per ad against the price, the machines |

**What is live in it, and what is a replay (since 18:00).**

- *Live, for real:* an owner's change shows in Today under "Now" the moment it is sent, step by step with a running clock (received, edit typed, re-cutting, take ready); a payment on an owner's page lands there too and the business turns to Bought everywhere. The sheet service reports this at `GET /sheets/live` and keeps payments (`POST /sheets/payments`, `DELETE /sheets/payments/<slug>`); the portal asks every second.
- *Payments:* the `W` key is still the test payment, and is now kept by the sheet service, so it survives a reload and shows in the portal. A real CREEM payment is heard as well: while an unpaid owner's page is open it asks the live site whether the business is paid, and for a business whose owner token this machine holds (`public/data/world/owner-tokens.json`, today only Stick With Me Sweets) it fetches the key and the clean films. Do not pay for Stick With Me Sweets before the pitch: it is the pitch's own payment.
- *Launch price:* the owner's page of Stick With Me Sweets shows the live offer (EUR 79.20 with its code) and its buy link carries the code and the token.
- *Replay:* the button at the bottom right replays the day's own log. The bar says "Replay of 3 Dec, not live". While it runs, Today's first three counts and the curve, the hunt log, the production rows, the map's pins and a business's log all show that moment. Nothing in it is invented; counts with no time series are blank.

Data: the snapshot, the sheet service, and the day's own records from `world/public/data`, `demo/numbers.json` and `brain/LOOP.md`, copied by `tools/sync_world.sh` into `public/data/world/` (git-ignored). Code: `src/pages/Portal.tsx`, `src/portal/*.tsx`, `src/components/PortalMap.tsx`, `src/data/portal.ts`, `src/data/world.ts`, `src/styles/portal.css`. The full file page at `/studio/<slug>` is unchanged.

Not built: an order from the landing form does not yet open a "being made" page (it needs the sheet service to create a page and the film pipeline to start from an order). The two demo owners and the landing page's example are real businesses that have not seen their ads, so this build is for the stage, not for anything public.

## The look and the business since 17:00: the same as the pitch screen

*Current. It replaces rule 1 (the paper colours), rule 2 (a green buy button) and rule 4 (Schibsted Grotesk and Plex Mono) further down.*

The site takes its look from the pitch screen's own tokens (`world/src/tokens.css`, the light look Touko set at 16:07), so the two cannot drift apart by taste: white ground `#FFFFFF`, second ground `#F6F6F7`, hairline `#E6E7EA`, ink `#0B0B0C`, grey `#5B5F67`; Inter Tight at 600 for headlines and big numbers, Inter for text, no monospace. The fonts are the same two files (`public/fonts/inter-var.woff2`, `inter-tight-var.woff2`). The buy button is one black pill. Green is the light itself: the line that crosses the film when an owner has paid and the dot beside a bought film, and nothing before that. The tokens are the `:root` block at the top of `src/styles/paper.css`; the third grey is a step darker than the screen's because here it also carries 14 px text.

The studio's name is Tomorrows Studio (Touko 3.12.2026 17:26 EET, spelled as in the logo in `brand/logo/`), on every page and in the preview watermark of the films on the site (`tomorrowstudio.fly.dev`). In English a price is written "EUR 99", in Finnish "99 €".

The business the live demo is about, Stick With Me Sweets (New York), is in the site's snapshot, added from the pitch screen's own data by `tools/add_from_world.py`, with its films mirrored and a checked sheet. It is the first demo owner at `/login` and the example on the landing page. The landing hero becomes that business once its clean film is on this machine; until then the hero is Kaffa, because giving the green light has to reveal a real clean film.

Still different from the demo: the wording still says "only for you" and "never published" where the live site made the reel public at 14:10 UTC; our own side (`/studio`) still counts the morning's Helsinki snapshot, not the pitch screen's day (`world/public/data/city/day.json`).

## The direction (Henri, 15:10)

No dark theme. Nothing that looks like a high-tech SaaS product. Remember who the customer is: the owner of a roastery, a bakery or a flower shop in Helsinki, opening a link on a phone behind the counter. Touko's rule from SPEC 14:10 says the same thing from the other side: the page "reads as a small video studio that made them an ad", with no word of AI, agents, pipeline, evidence or call counts on it.

## The one idea

Every version so far (the live `/v/` page and both rebuilds) is dark, English, and shaped like software: a stage, a deck, a HUD. The thing a shop owner trusts is the opposite of software. It is a letter from someone, with their film attached and a price at the bottom.

So the frontend stops being an app with views and becomes three sheets of paper from one small studio: **a letter** to one owner, **a portfolio** of today's work, and **a paper trail** that shows how one ad came to be. Light paper, black ink, one typeface, sentences. The films are the only colour, the buy button is the only green.

What that buys beyond looks: the paper trail is the honest home for Keenable and CREEM (20 of the 100 points), because a dated list of what was read and a receipt for what was paid is exactly what those two tools produce. They stop being badges on a dashboard and become the record.

## Rules for every page

1. **Light only.** Background `#F3F1EA` (BRAND.md's own light version), text `#0B0D0C`, secondary `#4A504B`, tertiary `#6B716B`, hairline `#D9D5C8`. No dark surface anywhere, the film frame aside.
2. **Green means bought or buy.** The buy button, the dot beside a bought film, the logo dot (with its ink ring on paper). Nothing else.
3. **Finnish first** where the business is Finnish (`language: fi`, 21 of the 38 films), English otherwise, with one text link to switch. Prices the Finnish way in Finnish: `99 €`, `79,20 €`.
4. **Sentences at reading size.** Schibsted Grotesk only. Body 17 to 18 px, headlines 28 to 64 px. IBM Plex Mono only for the licence key and for clock times in the paper trail.
5. **No interface furniture.** No panels, cards, chips, toggles, icons, keycaps, uppercase labels, counters or HUD. Sections are separated by space and at most one hairline. The stage keys still work (`1` portfolio, `2` paper trail, `3` letter, `W` test payment, `R` reset) but nothing on screen mentions them.
6. **Promise only what the live page promises today.** The live `/v/` page is the truth: vertical film 1080 × 1920 without watermark (and the wide film where a wide cut exists), yours to run anywhere, a licence key, one payment through CREEM, and "if you do not want it, do nothing: nobody is charged and the ad is never published". No 7-day deletion, no free tweaks, no cleared-music claim, no delete button: none of those has a server behind it. The owner's change request (below) is taken and shown back, and promises no re-cut and no time, for the same reason.
7. **Every number is in the data** (`public/data/snapshot.json`, `/api/stats`, `/api/unlock/<slug>`), and test payments are called test payments.

## Page 1: the letter (`/v/<slug>`), built for a phone

This is the page that matters. Top to bottom on a phone:

1. The wordmark and one link to switch language. No "private preview" label: the letter says it.
2. A date line ("Helsinki, 3.12.2026", the day the film was finished), then "Hei Kaffa Roastery," and three short paragraphs: what we saw, what we did, the offer. What we saw comes from the brief lane's `public/data/briefs.json` (`opening_fi` / `opening_en`, used only when the brief's confidence is `inferred`), else from the business's own fresh line when it reads as a sentence ("Joulukahvi on täällä!" does; a page title with the business name, a separator, or over 60 characters does not), else it is left out. Then: we made you an N second ad, nobody asked, it was our own idea. Then: if you like it, it is yours; this page is only for you.
3. The film, full width, in its true 9:16, sound on tap. Under it: the watermark comes off when you buy it. The wide cut is a text link when `preview-16x9.mp4` exists (15 of the 38 at 15:45); once bought, only when the clean wide file exists too.
4. The price as an offer: `99 €`, one payment, and the launch price line when the server has an offer. One green button, "Osta mainos, 99 €", to the real CREEM checkout at `/go/<slug>`, and one line under it: one payment, no subscription, CREEM handles it. On a phone a bar with the price and the button sits at the bottom of the screen, but only while the letter's own button is off screen, so there is never more than one green button.
5. "Mitä saatte" (what you get), as two or three plain sentences.
6. Two plain links. "Haluatteko muuttaa jotain?" opens the owner's reply slip (next paragraph). "Ei kiitos" shows the live page's sentence: do nothing, nobody is charged, nothing is published.
7. The sign-off: "Terveisin," then the name, with a contact line only when a real one is configured in `src/copy.ts`. Then the one line of fine print: not affiliated unless you buy.

**The reply slip** is the owner's edit loop from Henri's docs, kept inside the letter's genre: words to pick, not controls. Language (suomi, englanti); a customer's words to close on (up to three of their real reviews); a last line (their own headline, fresh line, street address, site); and one free note. One button sends them together. The page then shows the request back as a short list and "Kiitos. Muutostoiveenne on kirjattu." It is stored in the browser under `gl.direct.<slug>` as `{at, language, quoteIndex, endCard, note}` and the paper trail reads that key, so the request becomes part of the record. Nothing is sent anywhere else: the server has no endpoint for it, which is why the slip promises no re-cut and no time.

On a desktop the film stands on the left at about 86% of the window height and the letter runs down the right, 520 px wide. With the wide cut chosen, the letter sits above, the film runs across, and the offer follows below.

The page sets its own title ("Mainos teille: Kaffa Roastery"), `og:image` to the film's poster, and `noindex`.

**After payment** (a real CREEM `paid` event on `/api/stream`, or `W` as a labelled test payment): the green line crosses the film and the watermark is gone, because the clean film from `/api/unlock` has been playing underneath since the page opened. The letter's lower half becomes: "Se on teidän." (It is yours.), when it was paid, the download, the licence key, the receipt. The paper does not change colour; the only thing that moves is the line on the film.

## Page 2: the portfolio (`/`)

What SPEC 14:10 asks of the front page: one screen for an owner and a judge. The sentence (what Greenlight does, in SPEC's words), then the real films as a clean grid, each with the business name and neighbourhood set under it like a caption, playing silently. A bought film has a green dot and "Ostettu". Then three sentences for "found, made, yours for 99 €", and one line of today's real counts. A film opens its paper trail; from there a link opens the owner's letter.

## Page 3: the paper trail (`/how/<slug>`)

For judges, in English. The film at a modest size on the left; on the right "How the ad for Kaffa Roastery came to be" as a dated list, Helsinki time, straight from the data:

- **Found**: when, and the reasons it qualified (`signals.why`).
- **Read with Keenable**: how many lookups, what they cost, how long, then each thing that was read: time, method (fetch, search, time machine), host, the fact taken from it, a link.
- **What customers say**: the public quotes the film draws on, with their sources.
- **Film finished**: when, how long, and the idea in one paragraph (`storyboard.concept`).
- **Offered**: the private page and the price.
- **Bought through CREEM**: when, the licence key and order from `/api/unlock`, and "test payment" where it is one.

## Not in this plan

The map. A city map is the control-room genre this plan leaves, and 11 of the 55 pins are not in Helsinki anyway. If time is left it comes back small and light inside the portfolio ("where today's films are"), on the paper palette of `src/data/mapStyle.ts`.

## Files

| File | Job |
|---|---|
| `src/styles/paper.css` | The whole stylesheet: tokens, type, the letter, the grid, the trail, and the film-frame rules `Film.tsx` depends on. Replaces `index.css` |
| `src/copy.ts` | Every word an owner reads, Finnish and English side by side, plus the studio's sign-off and contact. One file so a Finn can proof it in five minutes |
| `src/data/facts.ts` | Pure helpers over a business: neighbourhood, trade, its fresh line, clock times |
| `src/pages/Offer.tsx` | The letter |
| `src/pages/Portfolio.tsx` | The portfolio |
| `src/pages/Trail.tsx` | The paper trail |
| `src/App.tsx` | Routes `/`, `/v/<slug>`, `/how/<slug>`, the stage keys, the paid event |
| Owned by session "front" | `src/components/Film.tsx`, `src/data/live.ts`, `src/data/localMedia.ts`, `vite.config.ts`, `tools/mirror_media.py`, `public/media/` |
| Owned by session "fable demo" from 15:40 | `src/pages/Trail.tsx` with its own `trail.css` |
| Owned by session "front3" from 15:40 | The brief lane and `public/data/briefs.json` |
| Removed | `ScreeningRoom`, `Canvas`, `Hud`, `Inspect`, `MapFace`, `WallFace`, `Palette`, `index.css` |

## Build order

1. `paper.css`, `copy.ts`, `facts.ts`, then the letter on a phone, then on a desktop. Done when the film and the buy bar are both in the first screen at a true 390 px and nothing scrolls sideways.
2. The paid state and the wipe on Kaffa (paid on the server, clean film mirrored). Done when `R` then `W` ends on a clean playing film, the real key, and no watermark.
3. The portfolio. Done when 38 films play from disk and the page has no element that is not a film, a caption or a sentence.
4. The paper trail. Done when every line can be pointed to in `snapshot.json` or `/api/unlock`.
5. Switch `App.tsx`, delete the old components, typecheck, screenshot all three at 1920 × 1080 and at a true 390 px.

## Acceptance checks, all yes or no

- No page has a dark background.
- Count the green things on the letter before payment: the logo dot and the button.
- The Finnish letter contains no English sentence; the letter in either language contains none of: AI, agent, Keenable, pipeline, verified, dashboard.
- Nothing on the letter is promised that the live `/v/` page does not promise.
- At a true 390 px (tested in an iframe, since headless Chrome clamps the window near 500 px) nothing scrolls sideways.
- Every number on the portfolio and the paper trail is a field in the snapshot or a live response.

## T·A per piece (T: chance it goes wrong, A: what it changes, triage by P = A − T)

| Piece | T | A | P | Note |
|---|---|---|---|---|
| The letter, light and Finnish | 15 | 90 | 75 | Mostly layout and words. The page a real owner sees |
| Wipe on paper with the real clean film | 20 | 80 | 60 | The mechanics already work in `Film.tsx`; this is the frame and the copy around it |
| Portfolio | 15 | 70 | 55 | 38 local tiles; decode load on the stage laptop is the only risk |
| Paper trail | 20 | 75 | 55 | All data exists; the risk is letting it grow back into a dashboard |
| Finnish wording | 35 | 70 | 35 | Written by a non-native. Needs a five-minute read by a Finn before any owner sees it |
| Launch price with its real code and expiry | 45 | 40 | −5 | The server only prints the offer into the live page's HTML; needs a small proxy helper |
| Small light map | 40 | 25 | −15 | Stretch |

## What Henri decides

1. **Who signs.** A real name and an email (and a Y-tunnus if there is one) go in `src/copy.ts`. Until then the page signs "Greenlight, Helsinki" and shows no contact line. Nothing is invented.
2. **The Finnish.** Read `src/copy.ts` once.
3. **The live page.** Customers get the web lane's `/v/` page, which is dark and English. If this lands well, the light palette and the Finnish letter are a stylesheet and a few strings to port there; that is Touko's and the web lane's call.
