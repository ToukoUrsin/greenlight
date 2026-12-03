# Agents can buy too: the Greenlight agent API on CREEM

An agent (a script, an assistant, another company's buying bot) can order a video ad over plain HTTP and pay for it with CREEM customer credits. Every step below runs on the deployed site against our CREEM sandbox store, with no human except the card payment, which Playwright makes with CREEM's test card in the demo.

Proof run (`bun creem/cli.ts agent-demo https://kaffaroastery.fi --web`, 3 Dec 10:50 UTC, only HTTP calls to https://greenlight-arctic.fly.dev): checkout opened 0.48 s, owner paid with the test card 48.6 s (box under load; 21 s when idle), credential claimed 0.50 s, order paid with a credit 0.88 s. Credits 5 -> 4, one unit on the CREEM meter, and an order without a credential was refused with 402 and not queued.

## The flow (live on the deployed site)
1. **The agent asks for credits.** `POST /api/agent/credits {"agent": "name", "email"?: "owner@..."}` -> 201 `{checkout_id, checkout_url, claim_token, price, next}`. We open a CREEM checkout for the one-time product "5 videos" (EUR 349 incl. VAT, 5 credits). Code: `buyAgentCredits()`.
2. **The owner pays.** The agent hands its owner the `checkout_url`; the owner pays in the normal CREEM hosted checkout (CREEM is merchant of record: VAT is computed and the receipt issued by CREEM). This is CREEM's "human pays" model.
3. **CREEM delivers.** The order issues (a) 5 credits into the buyer's CREEM customer-credit account (bucket `videos`), and CREEM sends `credits.granted`; we never mint credits ourselves; and (b) a CREEM license key.
4. **The agent claims its credential.** `GET /api/agent/credits/<checkout_id>?claim=<claim_token>` -> `{status: "pending"}` until paid, then `{status: "paid", credential: "gla_<customer>.<license key>", credits: 5}`. The claim token is an HMAC of the checkout id keyed by our API key, so only the agent that opened the checkout can read the credential, with no database. Code: `claimAgentCredential()`.
5. **The agent orders a video.** `POST /api/agent/orders {"url": "https://the-business.example"}` with `Authorization: Bearer gla_...`. We check with CREEM that the license key belongs to that customer, is not disabled or expired, and is a key of the "5 videos" or the "4 ads a month" product (a single-video key is refused; a monthly subscriber's agent spends the 4 monthly credits the same way, proven 10:56 UTC); then we check the balance, **debit 1 credit** (`/v1/customer-credits/accounts/{id}/debit`, idempotent per order id; a replayed order id is refused with 409), and **report usage** as one event on the CREEM meter `greenlight.video.ordered` (`/v1/events/ingest`). Out of credits or no credential: 402 with `buy_url`. Bad credential: 401. Code: `chargeAgentOrder()`.
6. **The pipeline makes the ad** and the agent polls `GET /api/agent/orders/<id>` for the preview and the download links. (Wiring the pipeline to paid agent orders is the pipeline lane's; see status/creem.md.)

## What is live in the sandbox and what is not (plainly)
| Piece | Status |
|---|---|
| Credit pack as a one-time product with the customerCredits feature; credits granted by CREEM on payment | **Live, proven** |
| Debit per video, balance, credits.consumed events | **Live, proven** |
| Usage reporting through a CREEM meter (`/v1/events/ingest`, `/v1/meters/{id}/consumed`) | **Live, proven** |
| License key as the agent's credential (only keys of the 5-pack product; checked through the CREEM license API) | **Live, proven** |
| The HTTP routes above on https://greenlight-arctic.fly.dev | **Live, proven** (10:50 UTC) |
| Listing in the CREEM Agentic Marketplace, where agents find us through the CREEM API/CLI | **Not live.** Invitation only, and the store must pass account review. A keyless sandbox store cannot be listed. |
| "Agent pays" on its own within the owner's limits | **Not live.** CREEM says it is rolling out; it needs a marketplace listing. Our agents use the "human pays" model. |
| `marketplace.grant.requested` (seller_access keys) and `POST /v1/marketplace/grants/{grantId}/usage` | **Not live on our store.** Both need a live listing: the sandbox answers 404 and no grant exists. The handler types (`MarketplaceGrantAsk`) and `reportMarketplaceUsage(grantId, balance)` are written for the day we are listed, and are untested. |

Marketplace delivery note: a product with a license key is delivered to the agent as `license_key` (the first match wins). That suits our design: the key the agent receives from the marketplace is the same key it uses as its credential, and the credits land on its CREEM credit account.
