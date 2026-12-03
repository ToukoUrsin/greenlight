# creem/ (lane creem): CREEM payments for Greenlight

Typed CREEM client with no SDK dependency (plain `fetch`, Bun), plus a CLI. Everything below was run against our keyless CREEM sandbox store (`sto_4YtV9nCVJj4jV2iJF6EFyL`, test mode; **claimed 3 Dec 2026 16:20 EET** as store "Greenlight Ads" under [email redacted], category Generative AI, same store id and test key; not live: no account review yet).

Credentials: `RUNS/env/creem.json` (chmod 600): apiKey, storeId, product ids, webhook endpoint ids and secrets, meter id. Never in git.

## Why CREEM (what we tell judges)
- **Merchant of record.** CREEM is the seller of record. It charges EU VAT (the checkout shows Finnish 25.5 % VAT inside the EUR 99), issues the receipt and invoice, and handles refunds and chargebacks. So Greenlight can sell an ad to any small business in the EU with no invoice from us, no VAT registration in each country, and no call.
- **Checkout per business.** Every ad gets its own checkout session. It carries `metadata {slug, kind, plan}` and a success_url back to that business's unlock page. CREEM signs the redirect, so the watermark comes off the instant the buyer lands, before the webhook has arrived.
- **License keys.** Every product issues a license key (the 5-pack and monthly keys are also the agent's API credential). It is the buyer's proof of full rights to the clean file. We activate and validate it through the CREEM license API.
- **Customer credits.** The 5-pack (EUR 349) and the monthly plan (EUR 299, 4 ads, resets each period) grant video credits into a CREEM credit account (bucket `videos`). Each order debits one credit.
- **Usage reporting.** A CREEM meter `greenlight.video.ordered` counts the videos each customer orders (`/v1/events/ingest`).
- **Discount codes.** Each business gets its own launch price through the API: by default 20 % off the single video, valid 48 h, one use (`launchOffer(slug)` -> e.g. `GL[code]`, EUR 79.20). Proven paid: a checkout with the code charged EUR 79.20 (`amount: 7920` in the signed webhook).
- **Refunds** go through the API, and the `refund.created` webhook maps back to the business slug.
- **Agents as buyers.** See `AGENTS-API.md`.

## Commands (all proven against the sandbox, 3 Dec)
```
bun creem/cli.ts sandbox                      # create the keyless sandbox (reuses RUNS/env/creem.json if present)
bun creem/cli.ts provision                    # idempotent upsert of 3 products + usage meter (2nd run: "unchanged" x3)
bun creem/cli.ts checkout SLUG [--plan single|pack5|monthly] [--discount CODE] [--success URL]   # prints checkout URL
bun creem/cli.ts test-pay CHECKOUT_URL [--mobile] # Playwright pays with the test card 4111 1111 1111 1111 (~21 s); verifies the redirect signature
bun creem/cli.ts flow SLUG [--plan P] [--discount CODE]  # whole loop as a fresh sandbox buyer: checkout -> pay -> signed webhook pulled + verified -> license activate+validate -> balance == pack size; prints ok + checks, exit 2 on failure
bun creem/cli.ts events [--no-ack]            # pull real signed webhook deliveries (CLI-mode endpoint, no public URL), verify, map, record
bun creem/cli.ts verify-recorded              # re-verify every recorded delivery offline + tamper check
bun creem/cli.ts discount SLUG [--percent 20 --hours 48]
bun creem/cli.ts license activate KEY [NAME] | validate KEY INSTANCE | deactivate KEY INSTANCE | list CUSTOMER
bun creem/cli.ts agent-demo [URL] [--web] [--record]  # agent buys 5-pack (POST /api/agent/credits), owner pays, agent claims credential (GET /api/agent/credits/:id), orders a video (POST /api/agent/orders), credit debited, usage reported; also checks that no credential gets 402
bun creem/cli.ts agent-order CREDENTIAL URL   # debit one credit for a video order
bun creem/cli.ts credit-reverse CCT_ID | screen PROMPT | balance CUSTOMER | refund TRAN | transactions | stats | checkout-result CH_ID
bun creem/cli.ts listen --forward-to URL [--once]   # forward real signed deliveries from the CLI-mode endpoint to any server (local or Fly), like `creem listen`
bun creem/cli.ts sale SLUG [--unpay] [--code CODE] [--direct] [--desktop] [--no-record]   # demo 1:05 on the deployed site, phone viewport: /v/SLUG (watermarked) -> tap "Greenlight it, EUR 99" -> CREEM -> test card -> /v/SLUG?paid=1, watermark off; records RUNS/review/creem/sale_SLUG.webm + stills _preview/_card/_landed/_done; asserts unpaid before, unlocked after, CREEM license key on the page. --unpay resets the slug first.
bun creem/cli.ts sale SLUG --unpay --live            # the shock moment: the owner's phone stays open on /v/SLUG (recorded) while a second browser pays; the watermark wipes off by itself (webhook -> SSE). Prints pay_click_to_wipe_s and the wipe's offset in RUNS/review/creem/live_SLUG.webm
bun creem/cli.ts webhook-proof SLUG           # unpays SLUG, pays with success_url on example.com (so only the webhook can unlock), measures webhook -> unlocked, checks the key is CREEM's
bun creem/cli.ts push-web-config              # hand the deployed web its CREEM config through its /api/admin/config (x-gl-key)
bun creem/cli.ts portal CUSTOMER              # hosted CREEM customer portal link
drun -- bun test creem/                       # offline tests: signature scheme, event mapping, credential parsing, only 5-pack keys are agent credentials (4 pass)
bun creem/cli.ts webhook-http [URL]           # register the web lane's /api/creem/webhook (defaults to RUNS/env/web_url) and store its secret
bun creem/cli.ts fly-env                      # writes RUNS/env/creem.fly.env (600) for: fly secrets import -a <app> < file
```

## For the web lane: `import { ... } from "../creem/index.ts"` (stable signatures)
Config is read from env first, then from `RUNS/env/creem.json`. On Fly set: `CREEM_API_KEY, CREEM_BASE_URL (or CREEM_BASE), CREEM_WEBHOOK_SECRET, CREEM_PRODUCT_SINGLE, CREEM_PRODUCT_PACK5 (or CREEM_PRODUCT_PACK), CREEM_PRODUCT_MONTHLY, CREEM_METER_ID`. `bun creem/cli.ts fly-env` writes them all to one file. Every function takes an optional last `cfg`.

```ts
// checkout
createCheckout({ slug, plan?: 'single'|'pack5'|'pack'|'monthly', kind?, successUrl?, email?, discountCode?, metadata? })
  -> Promise<{ id, url, status, request_id, product_id, raw }>      // default success_url = <web_url>/v/<slug>?paid=1 (CREEM appends checkout_id, order_id, customer_id, product_id, signature)
unlockFromRedirect(successPageUrl) -> Promise<{ok:false,error} | {ok:true, paid, slug, plan, orderId, customerId, licenseKey, agentCredential?, test}>
                                                                    // verifies CREEM's redirect signature + reads the checkout: unlock instantly
checkoutResult(checkoutId) -> Promise<CheckoutResult>                // same without the signature check
verifyRedirect(url) -> { ok, params }

// webhook route (POST /api/creem/webhook): pass the RAW body text
verifyWebhook(rawBody: string|Uint8Array, signatureHeader: string|null, secret?) -> boolean   // hex HMAC-SHA256(secret, rawBody), header 'creem-signature'
handleWebhook(rawBody, signatureHeader, secrets?) -> {ok:true, event: CreemEvent, action: GreenlightAction} | {ok:false, status:401|400, error}
parseWebhook(rawBody) -> CreemEvent ; actionFor(event) -> GreenlightAction
// GreenlightAction:
//  {type:'unlock', slug, plan, kind, checkoutId, orderId, customerId, email, amount, currency, licenseKey?, licenseId?, agentCredential?, credits?, subscriptionId?, test}
//  {type:'subscription', status, subscriptionId, customerId, slug?, test} | {type:'refund', orderId, transactionId, slug, test}
//  {type:'credits', event, customerId, raw, test} | {type:'marketplace', ask} | {type:'ignore', eventType}

// licenses / discounts / refunds
activateLicense(key, instanceName) ; validateLicense(key, instanceId) ; deactivateLicense(key, instanceId)
launchDiscount(slug, { percent?: 20, hours?: 48, maxRedemptions?: 1 }) -> Promise<{ id, code, percent, expires_at }>   // idempotent per slug
launchOffer(slug, opts?, cfg?) -> Promise<{ code, percent, price_eur, list_eur, expires_at, expired }>   // cached 10 min; for the preview page: show the 48 h price, link /go/<slug>?code=<code>
refund(transactionId)

// agents (see AGENTS-API.md)
buyAgentCredits({ agent?, email?, successUrl? }) -> { checkout_id, checkout_url, claim_token, price, next }
claimAgentCredential(checkoutId, claim) -> {status:'pending'|'forbidden'} | {status:'paid', credential, credits, customer_id, use}
chargeAgentOrder({ order_id, url?, credits_token? | credential? | authorization?, cfg? }) -> Promise<AgentPayment>
   // http_status: 401 bad/not-a-pack key, 402 no credential or no credits (with buy_url), 409 order id already charged. Answer the agent with http_status whenever state !== 'paid'.
   // AgentPayment = { state:'paid'|'failed'|'unpaid', method:'creem-credits', price_credits:1, credits_left?, customer_id?, transaction_id?, usage_reported?, error?, http_status?, buy_url? }
refundAgentCredit(creditTransactionId)   // agent order failed: reverse the debit (payment.transaction_id, cct_...); proven 10:58: balance 2 -> 3
screenPrompt(prompt, externalId?) -> {decision:'allow'|'deny'|'flag'}   // CREEM moderation (experimental); the sandbox answers 'allow' even to a violent prompt, so it proves nothing yet
spendCredits(customerId, amount, { order_id }) ; videoBalance(customerId) -> {accountId?, balance} ; reportUsage(customerId, orderId, props?)
```

Web lane, two small changes would complete the wiring in `web/server.ts`:
1. `/api/agent/orders`: pass the header as well: `chargeAgentOrder({ order_id: id, url: b.url, ...b.payment, authorization: c.req.header('authorization'), cfg: creemCfg() })`. If `payment.http_status` is 401 or 402, answer with that status.
2. Webhook: `const r = handleWebhook(raw, sig)`. Then `r.action.type === 'unlock'` → `markPaid(r.action.slug, { order_id, plan, test, license_key: r.action.licenseKey })` (the real CREEM key, not a made-up one). On the unlock page, `unlockFromRedirect(c.req.url)` unlocks the page before the webhook arrives.
3. Optional: `POST /api/agent/credits` → `buyAgentCredits` and `GET /api/agent/credits/:id?claim=` → `claimAgentCredential`.

## Products (sandbox ids in creem.json)
| plan | external_id | price | type | CREEM features |
|---|---|---|---|---|
| single | gl-one-video | EUR 99 incl. VAT | one-time | license key (unlimited activations, no expiry) |
| pack5 | gl-five-videos | EUR 349 | one-time | 5 customer credits (bucket `videos`) + license key (= agent API credential) |
| monthly | gl-monthly-4 | EUR 299 / month | subscription | 4 credits per period, unused credits reset each renewal + license key (also an agent credential) |

Tax mode inclusive, tax category `digital-goods-service`.

## Wired to the deployed web (3 Dec, re-proven 10:43 to 10:50 UTC)
- `sale kakkugalleria --unpay` (phone): /v/kakkugalleria (watermarked) -> "Greenlight it, EUR 99" -> CREEM checkout (EUR 99 incl. 25.5 % VAT) -> test card -> /v/kakkugalleria?paid=1 (redirect signature valid) -> "Greenlit. It is yours.", watermark off, license key `OKRP1-...` on the page is CREEM's real key from this order (checked against /api/unlock). All 6 checks ok. Recording: RUNS/review/creem/sale_kakkugalleria.webm; stills sale_kakkugalleria_{preview,card,landed,done}.png.
- web/server.ts unlocks on the signed redirect (`unlockFromRedirect`, GET /v/:slug) and on the webhook (`handleWebhook` -> `action.licenseKey`), whichever arrives first; both carry the same CREEM key. Which one won on a given run is not measured.
- http webhook endpoint `wh_test_3jprjab3o97kMer0YuulPu` -> https://greenlight-arctic.fly.dev/api/creem/webhook. A CLI-mode pull endpoint `wh_test_5Mkbo8cKJKjxaEOj1CLuWU` is kept for offline proof.
- `agent-demo https://kaffaroastery.fi --web`: every agent step over HTTP on Fly (credits -> claim -> order -> poll), 201 paid, credits 5 -> 4, usage on the meter; no credential -> 402 and nothing queued. Writes a terminal transcript for the film: RUNS/review/creem/agent_transcript.txt (secrets shortened).
- `webhook-proof kakkugalleria` (10:51): with the redirect sent to example.com, the signed webhook alone unlocked the page; /api/unlock showed paid 0.28 s after the buyer was redirected, with CREEM's key for that order.
- `sale kakkugalleria --unpay --live` (10:52): preview page open on a phone, payment in a second browser; the watermark wiped off on the open page 6.2 s after the Pay click (CREEM processing included). RUNS/review/creem/live_kakkugalleria.webm (wipe at 24.1 s), stills live_kakkugalleria_{before,wipe,after}.png.

## Measured (sandbox, 3 Dec, 10:13 to 10:18 UTC)
- Hosted checkout paid by Playwright with the test card: 20.9 to 23.9 s (4 runs). Whole `flow` (checkout → paid → signed webhook pulled and verified → license activated and validated): 23 to 25 s.
- The webhook reached the pull feed within about 1 s of the redirect. Signatures valid on all recorded deliveries; a tampered body is rejected.
- Agent order: credential check + balance + debit + usage report about 1.0 to 1.3 s.

- 10:37 to 10:50 UTC with the box at load ~250: `flow --plan pack5` 27.7 s; `flow --discount` 34.1 s (EUR 79.20 charged); `sale --unpay` 77 s total (preview -> checkout 11.9 s, card typed 17.3 s, pay -> landed 17.2 s, plus the 2.5 s preview hold and 3.5 s landing hold). The film cuts the checkout.

Uses Playwright from the global install (`~/.local/lib/node_modules/playwright`, override with `PLAYWRIGHT_PATH`), only for `test-pay`.
