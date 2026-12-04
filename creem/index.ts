// Greenlight CREEM client. No SDK: plain fetch against the documented REST API (docs.creem.io, OpenAPI at test-api.creem.io/open-api/json).
// Import from the web lane: import { createCheckout, handleWebhook, ... } from "../creem/index.ts"
// Config: env vars first (CREEM_API_KEY, CREEM_BASE_URL, CREEM_WEBHOOK_SECRET, CREEM_PRODUCT_SINGLE/PACK5/MONTHLY), else RUNS/env/creem.json.
import { createHmac, createHash, timingSafeEqual } from "node:crypto";
import { readFileSync, writeFileSync, existsSync, chmodSync } from "node:fs";

export const RUNS = process.env.GL_RUNS ?? "/bulk3/runs/arctichack";
export const CREEM_ENV_FILE = process.env.CREEM_ENV_FILE ?? RUNS + "/env/creem.json";
const UA = "greenlight-arctichack/0.1 (+creem lane)";

// ---------- config ----------
export type Plan = "single" | "pack5" | "monthly";
export interface CreemConfig {
  apiKey: string;
  baseUrl: string;                 // https://test-api.creem.io (sandbox) or https://api.creem.io
  storeId?: string;
  webhookSecret?: string;          // secret of the http webhook endpoint (web lane URL)
  cliWebhookId?: string;           // cli-mode endpoint we pull pending events from (no public URL needed)
  cliWebhookSecret?: string;
  httpWebhookId?: string;
  httpWebhookUrl?: string;
  products: Partial<Record<Plan, string>>;  // plan -> prod_...
  webUrl?: string;                 // base URL of the web lane, used for success_url
  meterId?: string;                // usage meter "greenlight.video.ordered"
}

/** Accepts our CreemConfig, the web lane's {apiKey, base, webhookSecret, products:{single,pack,monthly}}, or nothing. */
export function toConfig(x?: any): CreemConfig {
  let base: CreemConfig | undefined;
  try { base = creemConfig(); } catch { base = undefined; }
  if (!x) { if (!base) throw new Error("CREEM: no config"); return base; }
  const products = { ...(base?.products ?? {}) } as any;
  for (const [k, v] of Object.entries(x.products ?? {})) if (v) products[normalizePlan(k)] = v;
  const apiKey = x.apiKey || base?.apiKey;
  if (!apiKey) throw new Error("CREEM: no api key");
  return { ...(base ?? {} as any), ...Object.fromEntries(Object.entries(x).filter(([, v]) => v)), apiKey, baseUrl: (x.baseUrl || x.base || base?.baseUrl || "https://test-api.creem.io").replace(/\/$/, ""), products };
}
/** 'pack' and 'pack5' are the same plan. */
export function normalizePlan(p?: string): Plan { return p === "pack" || p === "pack5" || p === "five" ? "pack5" : p === "monthly" || p === "sub" ? "monthly" : "single"; }

function readJson(path: string): any { try { return JSON.parse(readFileSync(path, "utf8")); } catch { return {}; } }

export function creemConfig(): CreemConfig {
  const f = readJson(CREEM_ENV_FILE);
  const e = process.env;
  let webUrl = e.GL_WEB_URL ?? e.WEB_URL;
  if (!webUrl && existsSync(RUNS + "/env/web_url")) webUrl = readFileSync(RUNS + "/env/web_url", "utf8").trim() || undefined;
  const cfg: CreemConfig = {
    apiKey: e.CREEM_API_KEY ?? f.apiKey,
    baseUrl: (e.CREEM_BASE_URL ?? e.CREEM_BASE ?? f.baseUrl ?? "https://test-api.creem.io").replace(/\/$/, ""),
    storeId: e.CREEM_STORE_ID ?? f.storeId,
    webhookSecret: e.CREEM_WEBHOOK_SECRET ?? f.webhookSecret,
    cliWebhookId: f.cliWebhookId, cliWebhookSecret: e.CREEM_WEBHOOK_SECRET_CLI ?? f.cliWebhookSecret,
    httpWebhookId: f.httpWebhookId, httpWebhookUrl: f.httpWebhookUrl,
    products: {
      single: e.CREEM_PRODUCT_SINGLE ?? f.products?.single,
      pack5: e.CREEM_PRODUCT_PACK5 ?? e.CREEM_PRODUCT_PACK ?? f.products?.pack5,
      monthly: e.CREEM_PRODUCT_MONTHLY ?? f.products?.monthly,
    },
    webUrl: webUrl?.replace(/\/$/, ""),
    meterId: e.CREEM_METER_ID ?? f.meterId,
  };
  if (!cfg.apiKey) throw new Error("CREEM: no api key (set CREEM_API_KEY or create " + CREEM_ENV_FILE + " with bun creem/cli.ts sandbox)");
  return cfg;
}

/** Merge fields into RUNS/env/creem.json (chmod 600). CLI/provisioning only, never from the web server. */
export function saveCreemFile(patch: Record<string, unknown>) {
  const cur = readJson(CREEM_ENV_FILE);
  const next = { ...cur, ...patch, products: { ...(cur.products ?? {}), ...((patch as any).products ?? {}) } };
  writeFileSync(CREEM_ENV_FILE, JSON.stringify(next, null, 2));
  chmodSync(CREEM_ENV_FILE, 0o600);
  return next;
}

// ---------- http ----------
export class CreemError extends Error {
  constructor(public status: number, public body: any, public path: string) {
    super("CREEM " + status + " " + path + ": " + (typeof body === "string" ? body : JSON.stringify(body)).slice(0, 500));
  }
}

export async function creem<T = any>(method: string, path: string, body?: unknown, query?: Record<string, string | number | undefined>, cfg = creemConfig(), extraHeaders: Record<string, string> = {}): Promise<T> {
  const u = new URL(cfg.baseUrl + path);
  for (const [k, v] of Object.entries(query ?? {})) if (v !== undefined) u.searchParams.set(k, String(v));
  const res = await fetch(u, {
    method,
    headers: { "x-api-key": cfg.apiKey, "content-type": "application/json", "user-agent": UA, accept: "application/json", ...extraHeaders },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  let data: any = text;
  try { data = text ? JSON.parse(text) : null; } catch {}
  if (!res.ok) throw new CreemError(res.status, data, method + " " + path);
  return data as T;
}

// ---------- catalog ----------
export const PLANS: Record<Plan, { external_id: string; name: string; description: string; price: number; billing: "onetime" | "recurring"; videos: number }> = {
  single:  { external_id: "gl-one-video",  name: "Tomorrows Studio: one video ad", description: "The finished ad we made for your business: clean 1080x1920 file without watermark, full commercial rights, and a license key that proves it.", price: 9900, billing: "onetime", videos: 1 },
  pack5:   { external_id: "gl-five-videos", name: "5 videos", description: "Five Tomorrows Studio video ads as credits. Spend one credit per ad, from the web or over the API. Credits never expire.", price: 34900, billing: "onetime", videos: 5 },
  monthly: { external_id: "gl-monthly-4",   name: "4 ads a month", description: "Four new video ads every month, each tuned on what sold for you last month. Cancel any time.", price: 29900, billing: "recurring", videos: 4 },
};
export const CREDIT_BUCKET = "videos";

export function productBody(plan: Plan, successUrl?: string) {
  const p = PLANS[plan];
  const features: any[] = [];
  features.push({ type: "licenseKey", external_id: plan + "-license", description: plan === "single" ? "License key for your ad (proof of full rights)" : "License key: proof of rights to your ads, and your key for ordering over the API", license_key: { activation_limit: null, expiry: null } });
  if (plan === "pack5" || plan === "monthly") features.push({ type: "customerCredits", external_id: plan + "-credits", description: p.videos + " video credits", customer_credits: { amount: String(p.videos), unit_label: "videos", bucket_name: CREDIT_BUCKET, ...(plan === "monthly" ? { resets_each_period: true } : {}) } });
  return {
    external_id: p.external_id, name: p.name, description: p.description, price: p.price, currency: "EUR",
    billing_type: p.billing, ...(p.billing === "recurring" ? { billing_period: "every-month" } : {}),
    tax_mode: "inclusive", tax_category: "digital-goods-service",
    ...(successUrl ? { default_success_url: successUrl } : {}),
    metadata: { app: "greenlight", plan },
    features,
  };
}

/** Idempotent: upserts the three products by external_id and stores their ids in creem.json. */
export async function provision(cfg = creemConfig()): Promise<Record<Plan, any>> {
  const out: any = {};
  for (const plan of Object.keys(PLANS) as Plan[]) {
    const body = productBody(plan, cfg.webUrl ? cfg.webUrl + "/" : undefined);
    out[plan] = await creem("POST", "/v1/products", body, undefined, cfg, { "Idempotency-Key": "gl-prov-" + plan + "-" + hash(JSON.stringify(body)).slice(0, 16) });
  }
  const meter = await ensureMeter(cfg);
  saveCreemFile({ products: Object.fromEntries(Object.entries(out).map(([k, v]: any) => [k, v.id])), meterId: meter.id });
  return out;
}

export const listProducts = (cfg = creemConfig()) => creem("GET", "/v1/products/search", undefined, { page_size: 50 }, cfg);

// ---------- checkout ----------
export interface CheckoutInput {
  slug: string;                     // business slug (RUNS/biz/<slug>)
  plan?: Plan | "pack";                      // default 'single'
  kind?: string;                    // free label stored in metadata.kind (default = plan)
  successUrl?: string;              // default <web_url>/v/<slug>/unlocked
  email?: string;                   // prefill
  name?: string;                    // prefill, only used with email
  discountCode?: string;            // e.g. from launchDiscount()
  requestId?: string;               // default gl_<slug>_<ts>
  metadata?: Record<string, string | number>;
}
export interface CheckoutSession { id: string; url: string; status: string; request_id: string; product_id: string; raw: any }

export async function createCheckout(inp: CheckoutInput, cfg = creemConfig()): Promise<CheckoutSession> {
  const plan = normalizePlan(inp.plan);
  const productId = cfg.products[plan];
  if (!productId) throw new Error("CREEM: product for plan " + plan + " not provisioned (bun creem/cli.ts provision)");
  const requestId = inp.requestId ?? "gl_" + inp.slug + "_" + Date.now().toString(36);
  const successUrl = inp.successUrl ?? (cfg.webUrl ?? "https://example.com") + "/v/" + encodeURIComponent(inp.slug) + "?paid=1";   // matches web lane's unlock page
  const body: any = {
    product_id: productId, request_id: requestId, success_url: successUrl,
    metadata: { slug: inp.slug, kind: inp.kind ?? plan, plan, app: "greenlight", ...(inp.metadata ?? {}) },
  };
  if (inp.email) body.customer = { email: inp.email, ...(inp.name ? { name: inp.name } : {}) };
  if (inp.discountCode) body.discount_code = inp.discountCode;
  const r = await creem("POST", "/v1/checkouts", body, undefined, cfg);
  return { id: r.id, url: r.checkout_url, status: r.status, request_id: requestId, product_id: productId, raw: r };
}

export const getCheckout = (id: string, cfg = creemConfig()) => creem("GET", "/v1/checkouts", undefined, { checkout_id: id }, cfg);

/** Verify the signature Creem adds to the success_url redirect (sha256 of "k=v|...|salt=<apiKey>", params in URL order, empty/null skipped). */
export function verifyRedirect(url: string | URL, cfg = creemConfig()): { ok: boolean; params: Record<string, string> } {
  const u = typeof url === "string" ? new URL(url) : url;
  const pairs = [...u.searchParams.entries()];
  const sig = u.searchParams.get("signature") ?? "";
  const params = Object.fromEntries(pairs.filter(([k]) => k !== "signature"));
  const KNOWN = new Set(["request_id", "checkout_id", "order_id", "customer_id", "subscription_id", "product_id"]);
  const tryWith = (filter: (k: string) => boolean) => {
    const data = pairs.filter(([k, v]) => k !== "signature" && filter(k) && v !== "" && v !== "null").map(([k, v]) => k + "=" + v).concat("salt=" + cfg.apiKey).join("|");
    return safeEq(createHash("sha256").update(data).digest("hex"), sig);
  };
  return { ok: !!sig && (tryWith(() => true) || tryWith((k) => KNOWN.has(k))), params };
}

// ---------- webhooks ----------
function safeEq(a: string, b: string) {
  const A = Buffer.from(a), B = Buffer.from(b ?? "");
  return A.length === B.length && timingSafeEqual(A, B);
}
function hash(s: string) { return createHash("sha256").update(s).digest("hex"); }

/** creem-signature = hex(HMAC-SHA256(secret, rawBody)). Pass the RAW body (string or bytes), not re-serialized JSON. */
export function verifyWebhook(rawBody: string | Uint8Array, signatureHeader: string | null | undefined, secret?: string): boolean {
  const s = secret ?? creemConfig().webhookSecret;
  if (!s || !signatureHeader) return false;
  const mac = createHmac("sha256", s).update(typeof rawBody === "string" ? rawBody : Buffer.from(rawBody)).digest("hex");
  return safeEq(mac, signatureHeader.trim());
}
export function signWebhook(rawBody: string, secret: string) { return createHmac("sha256", secret).update(rawBody).digest("hex"); }

export interface CreemLicense { id: string; key: string; status: string; product_id: string; activation: number; activation_limit: number | null; expires_at: string | null; instance?: any }
export interface CreemCheckoutObject {
  id: string; object: "checkout"; request_id?: string; status: string; mode?: string; units?: number;
  order?: { id: string; customer: string; product: string; amount: number; currency: string; amount_paid?: number; status: string; type: string; transaction?: string };
  product: { id: string; name: string; price: number; currency: string; billing_type: string } | string;
  customer?: { id: string; email: string; name?: string; country?: string } | string;
  subscription?: { id: string; status: string; current_period_end_date?: string } | string;
  license_keys?: CreemLicense[];
  metadata?: Record<string, any>;
  discount?: any;
}
export interface CreemSubscriptionObject { id: string; object: "subscription"; status: string; product: any; customer: any; metadata?: Record<string, any>; current_period_end_date?: string; canceled_at?: string | null }
export type CreemEvent =
  | { id: string; eventType: "checkout.completed"; created_at: number; object: CreemCheckoutObject }
  | { id: string; eventType: "subscription.active" | "subscription.paid" | "subscription.canceled" | "subscription.scheduled_cancel" | "subscription.past_due" | "subscription.unpaid" | "subscription.expired" | "subscription.update" | "subscription.trialing" | "subscription.paused"; created_at: number; object: CreemSubscriptionObject }
  | { id: string; eventType: "refund.created" | "dispute.created"; created_at: number; object: any }
  | { id: string; eventType: "credits.granted" | "credits.consumed" | "credits.reversed" | "credits.auto_recharged" | "customer_credits.exhausted"; created_at: number; object: any }
  | { id: string; eventType: "marketplace.grant.requested"; created_at: number; object: MarketplaceGrantAsk };
export interface MarketplaceGrantAsk { storeId: string; grantId: string; operationId: string; action: "provision" | "top_up" | "revoke" | "revoke_credit"; deadlineAt: string | null; listingId: string; productId: string; test?: boolean; reason?: string; order?: { id: string; status: string; amountMinor: number; currency: string; transactionId: string; paidAt: string } }

export function parseWebhook(rawBody: string | Uint8Array): CreemEvent {
  const ev = JSON.parse(typeof rawBody === "string" ? rawBody : new TextDecoder().decode(rawBody));
  if (!ev || typeof ev.eventType !== "string" || !ev.object) throw new Error("not a CREEM event");
  return ev as CreemEvent;
}

/** What the web lane should do with an event. */
export type GreenlightAction =
  | { type: "unlock"; slug: string; plan: Plan | string; kind?: string; checkoutId: string; orderId?: string; customerId?: string; email?: string; amount?: number; currency?: string; licenseKey?: string; licenseId?: string; agentCredential?: string; credits?: number; subscriptionId?: string; test: boolean }
  | { type: "subscription"; status: string; subscriptionId: string; customerId?: string; slug?: string; test: boolean }
  | { type: "refund"; orderId?: string; transactionId?: string; slug?: string; test: boolean }
  | { type: "credits"; event: string; customerId?: string; raw: any; test: boolean }
  | { type: "marketplace"; ask: MarketplaceGrantAsk }
  | { type: "ignore"; eventType: string };

const idOf = (x: any) => (typeof x === "string" ? x : x?.id);

export function actionFor(ev: CreemEvent): GreenlightAction {
  const o: any = ev.object;
  const test = o?.mode ? o.mode !== "live" && o.mode !== "prod" : true;
  switch (ev.eventType) {
    case "checkout.completed": {
      const md = o.metadata ?? {};
      const lk: CreemLicense | undefined = o.license_keys?.[0];
      const customerId = idOf(o.customer) ?? o.order?.customer;
      const plan = normalizePlan(md.plan ?? md.kind);
      return {
        type: "unlock", slug: md.slug, plan, kind: md.kind, checkoutId: o.id, orderId: o.order?.id, customerId,
        email: typeof o.customer === "object" ? o.customer?.email : undefined,
        amount: o.order?.amount_paid ?? o.order?.amount, currency: o.order?.currency,
        licenseKey: lk?.key, licenseId: lk?.id,
        agentCredential: lk && customerId && plan !== "single" ? agentCredential(customerId, lk.key) : undefined,
        credits: (PLANS as any)[plan]?.videos, subscriptionId: idOf(o.subscription), test,
      };
    }
    case "refund.created": return { type: "refund", orderId: idOf(o.order), transactionId: idOf(o.transaction), slug: o.checkout?.metadata?.slug ?? o.order?.metadata?.slug, test };
    case "marketplace.grant.requested": return { type: "marketplace", ask: o };
    default:
      if (ev.eventType.startsWith("subscription.")) return { type: "subscription", status: ev.eventType.slice(13), subscriptionId: o.id, customerId: idOf(o.customer), slug: o.metadata?.slug, test };
      if (ev.eventType.includes("credits")) return { type: "credits", event: ev.eventType, customerId: o.customer_id ?? idOf(o.customer), raw: o, test };
      return { type: "ignore", eventType: (ev as any).eventType };
  }
}

/** One call for the web route: verify + parse + map. secrets: try each (http endpoint secret, cli endpoint secret). */
export function handleWebhook(rawBody: string | Uint8Array, signatureHeader: string | null | undefined, secrets?: string[]): { ok: true; event: CreemEvent; action: GreenlightAction } | { ok: false; status: 401 | 400; error: string } {
  let ss = secrets;
  if (!ss) { const c = creemConfig(); ss = [c.webhookSecret, c.cliWebhookSecret].filter(Boolean) as string[]; }
  if (!ss.some((s) => verifyWebhook(rawBody, signatureHeader, s))) return { ok: false, status: 401, error: "bad creem-signature" };
  try { const event = parseWebhook(rawBody); return { ok: true, event, action: actionFor(event) }; }
  catch (e: any) { return { ok: false, status: 400, error: e.message }; }
}

// webhook endpoint management
export async function createWebhookEndpoint(opts: { url?: string; cli?: boolean; name: string; events?: string[] }, cfg = creemConfig()) {
  return creem("POST", "/v1/webhooks", { ...(opts.cli ? { delivery_mode: "cli" } : { url: opts.url, delivery_mode: "http" }), name: opts.name, events: opts.events ?? [] }, undefined, cfg);
}
export const listWebhookEndpoints = (cfg = creemConfig()) => creem("GET", "/v1/webhooks", undefined, undefined, cfg);
export const webhookSecret = async (id: string, cfg = creemConfig()) => (await creem("GET", "/v1/webhooks/" + id + "/secret", undefined, undefined, cfg)).secret as string;
export interface PendingEvent { id: string; event_type: string; created_at: string; body: string; headers: Record<string, string> }
export async function pendingEvents(webhookId?: string, cfg = creemConfig()): Promise<PendingEvent[]> {
  const id = webhookId ?? cfg.cliWebhookId; if (!id) throw new Error("no cli webhook endpoint (bun creem/cli.ts webhook-cli)");
  return (await creem("GET", "/v1/webhooks/" + id + "/events/pending", undefined, { limit: 100 }, cfg)).items;
}
export async function ackEvent(eventId: string, status = 200, webhookId?: string, cfg = creemConfig()) {
  return creem("POST", "/v1/webhooks/" + (webhookId ?? cfg.cliWebhookId) + "/events/" + eventId + "/ack", { status_code: status }, undefined, cfg);
}

// ---------- licenses ----------
export const validateLicense = (key: string, instanceId: string, cfg = creemConfig()) => creem<CreemLicense>("POST", "/v1/licenses/validate", { key, instance_id: instanceId }, undefined, cfg);
export const activateLicense = (key: string, instanceName: string, cfg = creemConfig()) => creem<CreemLicense>("POST", "/v1/licenses/activate", { key, instance_name: instanceName }, undefined, cfg);
export const deactivateLicense = (key: string, instanceId: string, cfg = creemConfig()) => creem<CreemLicense>("POST", "/v1/licenses/deactivate", { key, instance_id: instanceId }, undefined, cfg);
export const customerLicenses = (customerId: string, cfg = creemConfig()) => creem("GET", "/v1/customers/" + customerId + "/licenses", undefined, undefined, cfg);

// ---------- discounts ----------
/** A per-business launch price: percentage off the single video, valid for N hours, limited redemptions. Idempotent per slug (external_id). */
export async function launchDiscount(slug: string, opts: { percent?: number; hours?: number; maxRedemptions?: number; plans?: Plan[] } = {}, cfg = creemConfig()) {
  const percent = opts.percent ?? 20, hours = opts.hours ?? 48;
  const products = (opts.plans ?? ["single"]).map((p) => cfg.products[p]).filter(Boolean);
  const code = ("TS" + slug.replace(/[^a-z0-9]/gi, "").toUpperCase().slice(0, 8) + hash(slug).slice(0, 2).toUpperCase() + String(percent)).slice(0, 14); // CREEM: max 14 chars
  const expiry = new Date(Date.now() + hours * 3600e3).toISOString();
  // idempotent: an existing launch code for this business is returned as is (CREEM refuses edits of a Stripe-backed coupon)
  const existing = await creem("GET", "/v1/discounts", undefined, { discount_code: code }, cfg).catch(() => null);
  if (existing?.id) return { id: existing.id as string, code: existing.code as string, percent: existing.percentage ?? percent, expires_at: existing.expiry_date, reused: true, raw: existing };
  const d = await creem("POST", "/v1/discounts", {
    name: "Launch price " + slug + " (" + hours + " h)", code, type: "percentage", percentage: percent, duration: "once",
    expiry_date: expiry, max_redemptions: opts.maxRedemptions ?? 1, applies_to_products: products, external_id: "ts-launch-" + slug.replace(/[^a-zA-Z0-9_.:-]/g, "-"),
  }, undefined, cfg);
  return { id: d.id as string, code: d.code as string, percent, expires_at: d.expiry_date ?? expiry, raw: d };
}

/** For the preview page: the business's 48 h launch price, created once in CREEM and cached here.
 *  Show "EUR 79 for 48 h with code X" and link /go/<slug>?code=<code> (the /go route passes it as discountCode to createCheckout). */
const offerCache = new Map<string, { at: number; v: LaunchOffer }>();
export interface LaunchOffer { code: string; percent: number; price_eur: number; list_eur: number; expires_at: string; expired: boolean }
export async function launchOffer(slug: string, opts: { percent?: number; hours?: number } = {}, cfg = creemConfig()): Promise<LaunchOffer> {
  const hit = offerCache.get(slug);
  if (hit && Date.now() - hit.at < 10 * 60e3) return hit.v;
  const d = await launchDiscount(slug, opts, cfg);
  const list = PLANS.single.price / 100, percent = Number(d.percent);
  const v: LaunchOffer = { code: d.code, percent, list_eur: list, price_eur: Math.round(list * (100 - percent)) / 100, expires_at: d.expires_at, expired: !!d.expires_at && Date.parse(d.expires_at) < Date.now() };
  offerCache.set(slug, { at: Date.now(), v });
  return v;
}

// ---------- refunds ----------
export const refund = (transactionId: string, cfg = creemConfig()) => creem("POST", "/v1/refunds", { transaction_id: transactionId }, undefined, cfg);

// ---------- customer credits (agents) ----------
/** The credential an agent receives after buying the 5-pack: "<customerId>.<licenseKey>". The license key is the secret; the customer id locates the credit account. */
export function agentCredential(customerId: string, licenseKey: string) { return "gla_" + customerId + "." + licenseKey; }
export function parseAgentCredential(cred: string): { customerId: string; licenseKey: string } | null {
  const m = /^(?:Bearer\s+)?gla_(cust_[A-Za-z0-9]+)\.([A-Z0-9-]{10,})$/.exec(cred.trim());
  return m ? { customerId: m[1], licenseKey: m[2] } : null;
}

export async function creditAccounts(customerId: string, cfg = creemConfig()): Promise<any[]> {
  const r = await creem("GET", "/v1/customer-credits/accounts", undefined, { customer_id: customerId }, cfg);
  return r.items ?? r.data ?? (Array.isArray(r) ? r : []);
}
export async function videoAccount(customerId: string, create = true, cfg = creemConfig()) {
  const acc = (await creditAccounts(customerId, cfg)).find((a) => String(a.name).toLowerCase() === CREDIT_BUCKET);
  if (acc || !create) return acc;
  return creem("POST", "/v1/customer-credits/accounts", { customer_id: customerId, name: CREDIT_BUCKET, unit_label: "videos" }, undefined, cfg);
}
export async function videoBalance(customerId: string, cfg = creemConfig()): Promise<{ accountId?: string; balance: number }> {
  const acc = await videoAccount(customerId, false, cfg);
  if (!acc) return { balance: 0 };
  const b = await creem("GET", "/v1/customer-credits/accounts/" + acc.id + "/balance", undefined, undefined, cfg);
  return { accountId: acc.id, balance: Number(b.balance) };
}
export async function grantVideoCredits(customerId: string, amount: number, reference: string, cfg = creemConfig()) {
  const acc = await videoAccount(customerId, true, cfg);
  return creem("POST", "/v1/customer-credits/accounts/" + acc.id + "/credit", { amount: String(amount), reference, idempotency_key: "grant_" + reference }, undefined, cfg);
}

/** The customer's video-credit ledger in CREEM: every grant and debit, oldest first. */
export async function creditLedger(customerId: string, cfg = creemConfig()): Promise<{ accountId?: string; entries: { at: string; side: "credit" | "debit"; amount: number; transactionId: string }[] }> {
  const acc = await videoAccount(customerId, false, cfg);
  if (!acc) return { entries: [] };
  const r = await creem("GET", "/v1/customer-credits/accounts/" + acc.id + "/entries", undefined, undefined, cfg);
  const rows = (r.data ?? r.items ?? []).map((e: any) => ({ at: e.created_at, side: e.side, amount: Number(e.amount), transactionId: e.transaction_id }));
  rows.sort((a: any, b: any) => a.at.localeCompare(b.at));
  return { accountId: acc.id, entries: rows };
}

/** Check that the license key in the credential belongs to that customer and is not disabled/expired. */
export async function resolveAgent(credential: string, cfg = creemConfig()): Promise<{ ok: true; customerId: string; licenseKey: string; productId: string } | { ok: false; error: string }> {
  const c = parseAgentCredential(credential);
  if (!c) return { ok: false, error: "malformed credential (expected gla_<customer>.<license key>)" };
  let lic: any;
  try {
    const r = await customerLicenses(c.customerId, cfg);
    const items = r.items ?? r.data ?? r;
    lic = (Array.isArray(items) ? items : []).find((l: any) => l.key === c.licenseKey);
  } catch (e: any) { return { ok: false, error: "unknown customer" }; }
  if (!lic) return { ok: false, error: "license key does not belong to this customer" };
  // only the key of a credit pack is an agent credential (a single-video key or any other product's key is not)
  const agentProducts = [cfg.products.pack5, cfg.products.monthly].filter(Boolean);
  if (!agentProducts.includes(lic.product_id)) return { ok: false, error: "this license key is not an agent credential (buy the 5 videos credit pack or the monthly plan)" };
  if (lic.status === "disabled" || lic.status === "expired") return { ok: false, error: "license " + lic.status };
  return { ok: true, customerId: c.customerId, licenseKey: c.licenseKey, productId: lic.product_id };
}

/** Debit one video credit for an agent order. Idempotent per orderId. Throws CreemError (422-ish) when the balance is too low. */
export async function debitVideoCredit(customerId: string, orderId: string, amount = 1, cfg = creemConfig()) {
  const acc = await videoAccount(customerId, false, cfg);
  if (!acc) throw new Error("no video credits account for " + customerId);
  const tx = await creem("POST", "/v1/customer-credits/accounts/" + acc.id + "/debit", { amount: String(amount), reference: "gl_order_" + orderId, idempotency_key: "gl_order_" + orderId }, undefined, cfg);
  const b = await creem("GET", "/v1/customer-credits/accounts/" + acc.id + "/balance", undefined, undefined, cfg);
  return { transactionId: tx.id as string, accountId: acc.id as string, balance: Number(b.balance) };
}

/** Everything POST /api/agent/orders needs: auth, debit one credit, return the order. The web lane then queues the pipeline for url. */
export async function agentOrder(credential: string, input: { url: string; orderId?: string }, cfg = creemConfig()): Promise<
  { ok: true; orderId: string; customerId: string; creditsLeft: number; creditTransactionId: string } | { ok: false; status: 401 | 402 | 400 | 409; error: string; creditsLeft?: number }> {
  if (!input?.url || !/^https?:\/\//.test(input.url)) return { ok: false, status: 400, error: "body must be {url: 'https://...'}" };
  const who = await resolveAgent(credential, cfg);
  if (!who.ok) return { ok: false, status: 401, error: who.error };
  const orderId = input.orderId ?? "ag_" + hash(who.customerId + input.url + Date.now()).slice(0, 12);
  const bal = await videoBalance(who.customerId, cfg);
  if (bal.balance < 1) return { ok: false, status: 402, error: "no video credits left; buy the 5-pack", creditsLeft: bal.balance };
  try {
    const d = await debitVideoCredit(who.customerId, orderId, 1, cfg);
    // the debit is idempotent per order id: an unchanged balance means this order id was already charged, so this is a replay, not a new order
    if (d.balance >= bal.balance) return { ok: false, status: 409, error: "order id already used", creditsLeft: d.balance };
    return { ok: true, orderId, customerId: who.customerId, creditsLeft: d.balance, creditTransactionId: d.transactionId };
  } catch (e: any) {
    return { ok: false, status: 402, error: "debit refused: " + e.message, creditsLeft: bal.balance };
  }
}

/** Agentic Marketplace (seller_access listings only, invitation-only, needs a reviewed live store): tell the agent what is left. Not available on a sandbox store. */
export const reportMarketplaceUsage = (grantId: string, balance: number, cfg = creemConfig()) =>
  creem("POST", "/v1/marketplace/grants/" + grantId + "/usage", { balance, unit: "videos", resetsAt: null }, undefined, cfg);

/** CREEM prompt moderation (experimental endpoint, made for AI-generation sellers): screen a generation prompt or ad copy against CREEM's content policies before we render or sell it. */
export interface ScreenResult { id: string; decision: "allow" | "deny" | "flag"; prompt: string; external_id?: string; usage?: any }
export const screenPrompt = (prompt: string, externalId?: string, cfg = creemConfig()) =>
  creem<ScreenResult>("POST", "/v1/moderation/prompt", { prompt: prompt.slice(0, 4000), ...(externalId ? { external_id: externalId.slice(0, 100) } : {}) }, undefined, cfg);

/** Give an agent its credit back when we fail to deliver its video (reverses the debit; full history stays in CREEM). */
export const refundAgentCredit = (creditTransactionId: string, cfg = creemConfig()) =>
  creem("POST", "/v1/customer-credits/transactions/" + creditTransactionId + "/reverse", {}, undefined, cfg);

export const storeStats = (cfg = creemConfig()) => creem("GET", "/v1/stats/summary", undefined, undefined, cfg);
export const listTransactions = (cfg = creemConfig()) => creem("GET", "/v1/transactions/search", undefined, { page_size: 50 }, cfg);

// ---------- usage reporting (live in the sandbox): a CREEM meter counting videos ordered per customer ----------
export const USAGE_EVENT = "greenlight.video.ordered";
export async function ensureMeter(cfg = creemConfig()) {
  return creem("POST", "/v1/meters", { external_id: "gl-videos-ordered", name: "Tomorrows Studio videos ordered", event_name: USAGE_EVENT, aggregation: "count", unit_label: "ads" }, undefined, cfg);
}
/** Report one video ordered for a customer (idempotent per orderId). Shows in CREEM usage events / meter consumed. */
export async function reportUsage(customerId: string, orderId: string, properties: Record<string, string | number> = {}, cfg = creemConfig()) {
  return creem("POST", "/v1/events/ingest", { events: [{ name: USAGE_EVENT, customer_id: customerId, event_id: "gl_" + orderId, properties: { order_id: orderId, ...properties } }] }, undefined, cfg);
}
export async function usageConsumed(customerId: string, cfg = creemConfig()) {
  const id = cfg.meterId ?? (await ensureMeter(cfg)).id;
  return creem("GET", "/v1/meters/" + id + "/consumed", undefined, { customer_id: customerId }, cfg);
}

// ---------- names the web lane already calls (web/server.ts) ----------
/** Debit credits for a customer without auth (internal use only; agents go through chargeAgentOrder). */
export async function spendCredits(customerId: string, amount = 1, opts: { order_id: string; cfg?: any } = { order_id: "x" }) {
  const cfg = toConfig(opts.cfg);
  const d = await debitVideoCredit(customerId, opts.order_id, amount, cfg);
  reportUsage(customerId, opts.order_id, {}, cfg).catch(() => {});
  return { state: "paid", method: "creem-credits", price_credits: amount, credits_left: d.balance, customer_id: customerId, transaction_id: d.transactionId };
}
export interface AgentPayment { state: "paid" | "failed" | "unpaid"; method: "creem-credits"; price_credits: number; credits_left?: number; customer_id?: string; transaction_id?: string; usage_reported?: boolean; error?: string; http_status?: number; buy_url?: string }
/** POST /api/agent/orders: pass the agent's credential as credits_token / credential / authorization ("Bearer gla_..."). Debits 1 credit, reports usage. */
export async function chargeAgentOrder(input: { order_id: string; url?: string; credits_token?: string; credential?: string; authorization?: string; cfg?: any }): Promise<AgentPayment> {
  const cfg = toConfig(input.cfg);
  const cred = (input.credits_token || input.credential || input.authorization || "").replace(/^Bearer\s+/i, "");
  // relative when the server did not pass its origin (laneCfg(origin)); agents can also POST /api/agent/credits
  const buy_url = (cfg.webUrl ?? "") + "/go/agent-credits?plan=pack";
  if (!cred) return { state: "unpaid", method: "creem-credits", price_credits: 1, http_status: 402, error: "no credential: buy the 5 videos credit pack, then send Authorization: Bearer gla_...", buy_url };
  const r = await agentOrder(cred, { url: input.url ?? "https://unknown", orderId: input.order_id }, cfg);
  if (!r.ok) return { state: r.status === 401 || r.status === 409 ? "failed" : "unpaid", method: "creem-credits", price_credits: 1, http_status: r.status, error: r.error, credits_left: r.creditsLeft, buy_url };
  let usage_reported = false;
  try { await reportUsage(r.customerId, r.orderId, { url: (input.url ?? "").slice(0, 400) }, cfg); usage_reported = true; } catch {}
  return { state: "paid", method: "creem-credits", price_credits: 1, credits_left: r.creditsLeft, customer_id: r.customerId, transaction_id: r.creditTransactionId, usage_reported };
}

// ---------- stateless helpers for the success page and for agents buying credits ----------
export interface CheckoutResult { paid: boolean; status: string; checkoutId: string; slug?: string; plan: Plan; orderId?: string; customerId?: string; licenseKey?: string; agentCredential?: string; subscriptionId?: string; test: boolean }
/** Read a checkout back from CREEM (no webhook needed): paid?, slug, license key, agent credential. */
export async function checkoutResult(checkoutId: string, cfg = creemConfig()): Promise<CheckoutResult> {
  const r = await getCheckout(checkoutId, cfg);
  const plan = normalizePlan(r.metadata?.plan ?? r.metadata?.kind);
  const customerId = idOf(r.customer) ?? r.order?.customer;
  const lk = r.license_keys?.[0]?.key;
  return { paid: r.status === "completed", status: r.status, checkoutId, slug: r.metadata?.slug, plan, orderId: idOf(r.order), customerId, licenseKey: lk, agentCredential: lk && customerId && plan !== "single" ? agentCredential(customerId, lk) : undefined, subscriptionId: idOf(r.subscription), test: r.mode !== "live" && r.mode !== "prod" };
}
/** For the success_url page: verify Creem's redirect signature, then confirm with the API. Unlock instantly, before the webhook lands. */
export async function unlockFromRedirect(url: string | URL, cfg = creemConfig()): Promise<{ ok: false; error: string } | ({ ok: true } & CheckoutResult)> {
  const v = verifyRedirect(url, cfg);
  if (!v.ok) return { ok: false, error: "bad redirect signature" };
  const r = await checkoutResult(v.params.checkout_id, cfg);
  return r.paid ? { ok: true, ...r } : { ok: false, error: "checkout " + r.status };
}

/** Only the holder of the claim token (returned once to the agent that opened the checkout) can read the credential. HMAC keyed by our API key: stateless. */
export function claimToken(checkoutId: string, cfg = creemConfig()) { return createHmac("sha256", cfg.apiKey).update("gl-claim:" + checkoutId).digest("hex").slice(0, 32); }

/** An agent asks for a 5-video credit pack: returns the CREEM checkout URL its owner pays (Agentic Marketplace "human pays" model) and a claim token. */
export async function buyAgentCredits(input: { agent?: string; email?: string; successUrl?: string } = {}, cfg = creemConfig()) {
  const co = await createCheckout({ slug: "agent-credits", plan: "pack5", kind: "agent-credits", email: input.email, successUrl: input.successUrl ?? (cfg.webUrl ? cfg.webUrl + "/api/agent?paid=1" : undefined), metadata: { agent: (input.agent ?? "agent").slice(0, 100) } }, cfg);
  return { checkout_id: co.id, checkout_url: co.url, claim_token: claimToken(co.id, cfg), price: "EUR 349 for 5 videos", next: "GET /api/agent/credits/" + co.id + "?claim=<claim_token> until status=paid" };
}
/** The agent polls this after its owner paid: returns the credential (Bearer token for POST /api/agent/orders) and the balance. */
export async function claimAgentCredential(checkoutId: string, claim: string, cfg = creemConfig()) {
  if (!safeEq(claimToken(checkoutId, cfg), claim ?? "")) return { status: "forbidden" as const };
  const r = await checkoutResult(checkoutId, cfg);
  if (!r.paid || !r.agentCredential) return { status: "pending" as const, checkout_status: r.status };
  const bal = await videoBalance(r.customerId!, cfg);
  return { status: "paid" as const, credential: r.agentCredential, credits: bal.balance, customer_id: r.customerId, use: "POST /api/agent/orders {url} with Authorization: Bearer <credential>; 1 credit per video" };
}

/** Hosted CREEM customer portal link (invoices, cancel the monthly plan). */
export async function customerPortal(customerId: string, cfg = creemConfig()): Promise<string> {
  const r = await creem("POST", "/v1/customers/billing", { customer_id: customerId }, undefined, cfg);
  return r.customer_portal_link ?? r.url ?? r;
}
