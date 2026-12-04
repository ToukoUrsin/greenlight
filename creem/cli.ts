#!/usr/bin/env bun
// Greenlight CREEM CLI. Run: bun creem/cli.ts <command> [...]. All commands default to the sandbox in RUNS/env/creem.json.
import * as C from "./index.ts";
import { writeFileSync, existsSync, readFileSync, mkdirSync, chmodSync } from "node:fs";

const [cmd, ...args] = process.argv.slice(2);
const flag = (name: string, def?: string) => { const i = args.indexOf("--" + name); return i >= 0 ? args[i + 1] : def; };
const has = (name: string) => args.includes("--" + name);
const out = (x: any) => console.log(typeof x === "string" ? x : JSON.stringify(x, null, 2));
const REC = C.RUNS + "/creem/events";
// every test payment uses a fresh sandbox customer, so no shared buyer accumulates credits or keys
const freshBuyer = () => "gl-test-buyer-" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6) + "@example.com"; // recorded raw webhook deliveries (body + headers) for offline verification

async function sandbox() {
  if (existsSync(C.CREEM_ENV_FILE) && !has("force")) { const c = JSON.parse(readFileSync(C.CREEM_ENV_FILE, "utf8")); return out({ reused: true, storeId: c.storeId, expiresAt: c.expiresAt }); }
  const r = await fetch("https://test-api.creem.io/v1/sandboxes", { method: "POST", headers: { "user-agent": "greenlight-arctichack/0.1" } });
  const j: any = await r.json();
  if (!r.ok) throw new Error(JSON.stringify(j));
  C.saveCreemFile({ ...j, baseUrl: "https://test-api.creem.io", createdAt: new Date().toISOString() });
  out({ created: true, storeId: j.storeId, expiresAt: j.expiresAt, note: "credentials in " + C.CREEM_ENV_FILE + " (600). Store NOT claimed." });
}

interface PayOpts { email?: string; card?: string; shot?: string; headed?: boolean; mobile?: boolean; record?: boolean; clickCta?: string; holdMs?: number }
/** Drive a CREEM hosted checkout to paid with the documented test card. url is the checkout URL, or (with clickCta) a page whose CTA leads to it.
 *  record: Playwright records the whole run as video (RUNS/review/creem/<tag>.webm; convert off the box, e.g. drun ffmpeg). */
async function testPay(url: string, opts: PayOpts = {}) {
  // live mode: never type a test card into a real checkout (CREEM reads that as card testing). Roll back first: creem/switch-mode.sh test
  if (!/test-api/.test(C.creemConfig().baseUrl)) throw new Error("live mode (" + C.creemConfig().baseUrl + "): test-card payments are off. creem/switch-mode.sh test brings the sandbox back.");
  const t0 = Date.now();
  const { chromium } = await import(process.env.PLAYWRIGHT_PATH ?? "/home/ubuntu/.local/lib/node_modules/playwright/index.mjs");
  const b = await chromium.launch({ headless: !opts.headed });
  const shotDir = C.RUNS + "/review/creem"; mkdirSync(shotDir, { recursive: true });
  const tag = opts.shot ?? "testpay_" + Date.now().toString(36);
  const vp = opts.mobile ? { width: 390, height: 844 } : { width: 1280, height: 1000 };
  const ctx = await b.newContext({
    viewport: vp, ...(opts.mobile ? { deviceScaleFactor: 3, isMobile: true, hasTouch: true } : {}),
    ...(opts.record ? { recordVideo: { dir: shotDir + "/rec_" + tag, size: vp } } : {}),
  });
  const p = await ctx.newPage();
  const shots: string[] = [];
  const snap = async (name: string) => { const f = shotDir + "/" + tag + "_" + name + ".png"; await p.screenshot({ path: f }); shots.push(f); };
  const T: Record<string, number> = {}; let lapAt = Date.now(); const lap = (k: string) => { T[k] = (Date.now() - lapAt) / 1000; lapAt = Date.now(); };
  let videoPath: string | undefined;
  try {
    await p.goto(url, { waitUntil: "networkidle", timeout: 60000 });
    if (opts.clickCta) {
      // the preview page: let the watermarked ad play a moment, then press the CTA like a buyer would
      await p.waitForTimeout(Number(process.env.GL_PREVIEW_MS ?? 2500));
      await snap("preview");
      await p.locator(opts.clickCta).locator("visible=true").first().click();
      await p.waitForURL(/creem\.io/, { timeout: 30000 });
      await p.waitForLoadState("networkidle").catch(() => {});
      lap("preview_to_checkout");
    }
    const details = async () => {
      if (!(await p.locator("#email").isVisible().catch(() => false))) return;
      if (await p.locator("#email").isEditable().catch(() => false) && !(await p.locator("#email").inputValue().catch(() => ""))) await p.fill("#email", opts.email ?? freshBuyer());
      if (await p.locator("#name").isEditable().catch(() => false) && !(await p.locator("#name").inputValue().catch(() => ""))) await p.fill("#name", "Test Buyer");
      await p.click("button[type=submit]");
    };
    await details();
    // payment step: type the documented success card 4111 1111 1111 1111 into the card iframe, key by key (no "Invalid card number" flash)
    const card = opts.card ?? "4111111111111111";
    let filled = false;
    for (let i = 0; i < 80 && !filled; i++) {
      await p.waitForTimeout(500);
      const f = p.frames().find((fr: any) => /card-form/.test(fr.url()));
      if (!f) { if (i % 10 === 9) await details().catch(() => {}); continue; }   // details step did not submit (slow page): try again
      try {
        await f.locator("input[name=number]").pressSequentially(card, { delay: 40, timeout: 3000 });
        await f.locator("input[name=expirationDate]").pressSequentially("1230", { delay: 40 });
        await f.locator("input[name=cvv]").pressSequentially("123", { delay: 40 });
        filled = true;
      } catch { try { await f.fill("input[name=number]", ""); } catch {} }
    }
    if (!filled) { await snap("nocard"); throw new Error("card iframe not found (see " + shotDir + "/" + tag + "_nocard.png)"); }
    const holder = p.locator("input[name=cardHolderName]");
    if (await holder.isVisible().catch(() => false)) await holder.pressSequentially("Test Buyer", { delay: 15 });
    await snap("card");
    lap("checkout_filled");
    const startUrl = p.url();
    T.pay_clicked_at = Date.now();
    await p.locator("button[type=submit]", { hasText: /Pay/ }).click();
    await p.waitForURL((u: URL) => u.toString() !== startUrl && !/creem\.io\/test\/checkout/.test(u.toString()), { timeout: 90000 }).catch(() => {});
    lap("pay_to_landed");
    // landed: bring the ad into view so the still/recording shows the watermark coming off
    await p.waitForLoadState("domcontentloaded").catch(() => {});
    const vid = p.locator("video").first();
    if (await vid.count().catch(() => 0)) await vid.scrollIntoViewIfNeeded({ timeout: 3000 }).catch(() => {});
    await p.waitForTimeout(800);
    await snap("landed");
    await p.waitForTimeout(Number(process.env.GL_LAND_WAIT_MS ?? opts.holdMs ?? 3500));
    // second still: the license key and download, if the page has them
    const lic = p.locator("#lic").first();
    if (await lic.count().catch(() => 0)) { await lic.evaluate((el: any) => el.scrollIntoView({ block: "center" })).catch(() => {}); await p.waitForTimeout(1200); }
    await snap("done");
    const finalUrl = p.url();
    const u = new URL(finalUrl);
    const redirect = Object.fromEntries(u.searchParams.entries());
    let sigOk: boolean | undefined;
    if (redirect.signature) sigOk = C.verifyRedirect(u).ok;
    const pageText = (await p.locator("body").innerText().catch(() => "")).slice(0, 4000);
    const licenseOnPage = /[A-Z0-9]{5}(?:-[A-Z0-9]{5}){4}/.exec(pageText)?.[0] ?? (/GL-[A-F0-9-]{20,}/.exec(pageText)?.[0]);
    return { paid: !!redirect.order_id || !!redirect.checkout_id, seconds: (Date.now() - t0) / 1000, laps: T, finalUrl, redirect, redirectSignatureValid: sigOk, licenseOnPage, screenshots: shots, get video() { return videoPath; } };
  } finally {
    const v = opts.record ? p.video() : null;
    await ctx.close(); await b.close();
    if (v) {
      const webm = shotDir + "/" + tag + ".webm";
      try { const { renameSync, rmSync } = await import("node:fs"); const src = await v.path(); renameSync(src, webm); rmSync(shotDir + "/rec_" + tag, { recursive: true, force: true }); videoPath = webm; } catch (e) { try { videoPath = await v.path(); } catch {} }
    }
  }
}

/** The buyer's page stays open on /v/<slug> (phone, recorded) while the payment happens elsewhere: CREEM's webhook -> web SSE -> the watermark wipes off on its own. */
async function watchUnlock(pageUrl: string, opts: { shot: string; until: Promise<unknown>; afterMs?: number; mobile?: boolean }) {
  const { chromium } = await import(process.env.PLAYWRIGHT_PATH ?? "/home/ubuntu/.local/lib/node_modules/playwright/index.mjs");
  const b = await chromium.launch({ headless: true });
  const shotDir = C.RUNS + "/review/creem"; mkdirSync(shotDir, { recursive: true });
  const vp = opts.mobile === false ? { width: 1280, height: 1000 } : { width: 390, height: 844 };
  const ctx = await b.newContext({ viewport: vp, ...(opts.mobile === false ? {} : { deviceScaleFactor: 3, isMobile: true, hasTouch: true }), recordVideo: { dir: shotDir + "/rec_" + opts.shot, size: vp } });
  const p = await ctx.newPage();
  const t0 = Date.now(); let paidAt: number | null = null; const shots: string[] = [];
  try {
    await p.goto(pageUrl, { waitUntil: "networkidle", timeout: 60000 });
    const f0 = shotDir + "/" + opts.shot + "_before.png"; await p.screenshot({ path: f0 }); shots.push(f0);
    let done = false; opts.until.finally(() => { done = true; });
    for (let i = 0; i < 1200 && !paidAt; i++) {   // up to ~3 min
      if (await p.evaluate(() => document.body.classList.contains("paid") || !document.body.classList.contains("waiting") && !!(document.querySelector("#lic") as any)?.textContent).catch(() => false)) paidAt = Date.now();
      else await p.waitForTimeout(150);
      if (done && !paidAt && i > 0 && Date.now() - t0 > 240000) break;
    }
    await p.waitForTimeout(400); const f1 = shotDir + "/" + opts.shot + "_wipe.png"; await p.screenshot({ path: f1 }); shots.push(f1);
    await p.waitForTimeout(opts.afterMs ?? 3000); const f2 = shotDir + "/" + opts.shot + "_after.png"; await p.screenshot({ path: f2 }); shots.push(f2);
  } finally {
    const v = p.video(); await ctx.close(); await b.close();
    let video: string | undefined;
    try { const { renameSync, rmSync } = await import("node:fs"); video = shotDir + "/" + opts.shot + ".webm"; renameSync(await v.path(), video); rmSync(shotDir + "/rec_" + opts.shot, { recursive: true, force: true }); } catch {}
    return { paidAt, video, screenshots: shots, recordingStartedAt: t0 };
  }
}

async function pullEvents(ack: boolean) {
  const cfg = C.creemConfig();
  const evs = await C.pendingEvents(undefined, cfg);
  mkdirSync(REC, { recursive: true });
  const rows = [];
  for (const e of evs) {
    const sig = e.headers["creem-signature"] ?? e.headers["Creem-Signature"];
    const v = C.handleWebhook(e.body, sig, [cfg.cliWebhookSecret!]);
    writeFileSync(REC + "/" + e.id + ".json", JSON.stringify(e)); chmodSync(REC + "/" + e.id + ".json", 0o600);
    rows.push({ id: e.id, type: e.event_type, at: e.created_at, signatureValid: v.ok, action: v.ok ? v.action : v.error });
    if (ack) await C.ackEvent(e.id, 200, undefined, cfg);
  }
  return rows;
}

async function main() {
  switch (cmd) {
    case "sandbox": return sandbox();
    case "provision": { const r = await C.provision(); return out(Object.fromEntries(Object.entries(r).map(([k, v]: any) => [k, { id: v.id, name: v.name, price: v.price / 100 + " " + v.currency, billing: v.billing_type, features: v.features.map((f: any) => f.type), write: v.write_result?.result }]))); }
    case "products": { const r = await C.listProducts(); return out((r.items ?? r).map((p: any) => ({ id: p.id, name: p.name, price: p.price, billing: p.billing_type, status: p.status }))); }
    case "checkout": {
      const slug = args[0]; if (!slug) throw new Error("usage: checkout SLUG [--plan single|pack5|monthly] [--success URL] [--discount CODE] [--email E]");
      const r = await C.createCheckout({ slug, plan: (flag("plan") as any) ?? "single", successUrl: flag("success"), discountCode: flag("discount"), email: flag("email") });
      return out({ id: r.id, url: r.url, request_id: r.request_id, product_id: r.product_id });
    }
    case "test-pay": { const url = args[0]; if (!url) throw new Error("usage: test-pay CHECKOUT_URL [--card N] [--email E]"); return out(await testPay(url, { card: flag("card"), email: flag("email"), headed: has("headed"), mobile: has("mobile") })); }
    case "flow": {
      // whole loop without a human: checkout -> pay with test card -> verify redirect -> pull signed webhook -> verify + map -> license validate
      const slug = args[0] ?? "flow-test"; const plan = (flag("plan") as any) ?? "single";
      const t0 = Date.now();
      const co = await C.createCheckout({ slug, plan, successUrl: flag("success"), discountCode: flag("discount") });
      const pay = await testPay(co.url, { shot: "flow_" + slug + "_" + plan });
      let evs: any[] = [];
      for (let i = 0; i < 30; i++) { evs = evs.concat(await pullEvents(true)); if (evs.some((e) => e.type === "checkout.completed" && e.action?.checkoutId === co.id)) break; await Bun.sleep(1000); }
      const done = evs.find((e) => e.type === "checkout.completed" && e.action?.checkoutId === co.id);
      let license: any;
      if (done?.action?.licenseKey) {
        const act = await C.activateLicense(done.action.licenseKey, "greenlight-" + slug);
        license = { key: done.action.licenseKey, activated: act.status, instance: act.instance?.id, validated: (await C.validateLicense(done.action.licenseKey, act.instance.id)).status };
      }
      let credits: any;
      const expected = C.PLANS[C.normalizePlan(plan)].videos;
      if (done?.action?.customerId && plan !== "single") { const b = await C.videoBalance(done.action.customerId); credits = { balance: b.balance, expected, ok: b.balance === expected }; }
      // every run pays as a fresh sandbox customer, so the balance must be exactly the pack size
      const checks = { paid: !!pay.paid, redirectSignatureValid: !!pay.redirectSignatureValid, webhookVerified: !!done?.signatureValid, licenseValidated: license?.validated === "active", credits: plan === "single" ? true : !!credits?.ok };
      out({ ok: Object.values(checks).every(Boolean), checks, checkout: co.id, pay: { paid: pay.paid, seconds: pay.seconds, redirectSignatureValid: pay.redirectSignatureValid }, webhook: done ?? null, otherEvents: evs.filter((e) => e !== done).map((e) => e.type), license, credits, totalSeconds: (Date.now() - t0) / 1000 });
      if (!Object.values(checks).every(Boolean)) process.exitCode = 2;
      return;
    }
    case "events": return out(await pullEvents(!has("no-ack")));
    case "verify-recorded": {
      // offline proof of the signature scheme against every recorded real delivery
      const cfg = C.creemConfig(); const { readdirSync } = await import("node:fs");
      const files = existsSync(REC) ? readdirSync(REC) : [];
      const rows = files.map((f) => { const e = JSON.parse(readFileSync(REC + "/" + f, "utf8")); const sig = e.headers["creem-signature"]; return { id: e.id, type: e.event_type, valid: C.verifyWebhook(e.body, sig, cfg.cliWebhookSecret), tamperedRejected: !C.verifyWebhook(e.body.replace("paid", "pAid") + " ", sig, cfg.cliWebhookSecret) }; });
      return out({ count: rows.length, allValid: rows.every((r) => r.valid && r.tamperedRejected), rows });
    }
    case "webhook-cli": { const w = await C.createWebhookEndpoint({ cli: true, name: "greenlight-cli-pull" }); C.saveCreemFile({ cliWebhookId: w.id, cliWebhookSecret: w.secret ?? (await C.webhookSecret(w.id)) }); return out({ id: w.id }); }
    case "webhook-http": {
      const url = args[0] ?? (C.creemConfig().webUrl ? C.creemConfig().webUrl + "/api/creem/webhook" : undefined);
      if (!url) throw new Error("usage: webhook-http URL (or put the web base URL in RUNS/env/web_url)");
      const cfg = C.creemConfig();
      if (cfg.httpWebhookId && cfg.httpWebhookUrl === url && !has("force")) return out({ reused: cfg.httpWebhookId, url });
      const w = await C.createWebhookEndpoint({ url, name: "greenlight-web" });
      const secret = w.secret ?? (await C.webhookSecret(w.id));
      C.saveCreemFile({ httpWebhookId: w.id, httpWebhookUrl: url, webhookSecret: secret });
      return out({ id: w.id, url, note: "secret stored as webhookSecret in creem.json; set it on Fly as CREEM_WEBHOOK_SECRET (bun creem/cli.ts fly-env)" });
    }
    case "webhooks": return out(await C.listWebhookEndpoints());
    case "push-web-config": {
      // hands the deployed web lane its CREEM config through its own admin API (POST /api/admin/config, x-gl-key from RUNS/env/web_key)
      const c = C.creemConfig(); const key = readFileSync(C.RUNS + "/env/web_key", "utf8").trim();
      if (!c.webUrl) throw new Error("no RUNS/env/web_url");
      const r = await fetch(c.webUrl + "/api/admin/config", { method: "POST", headers: { "content-type": "application/json", "x-gl-key": key }, body: JSON.stringify({ creem: { apiKey: c.apiKey, base: c.baseUrl, webhookSecret: c.webhookSecret ?? c.cliWebhookSecret, products: { single: c.products.single, pack: c.products.pack5, pack5: c.products.pack5, monthly: c.products.monthly }, meterId: c.meterId, storeId: c.storeId } }) });
      return out({ status: r.status, body: await r.text().then((t) => t.slice(0, 400)) });
    }
    case "listen": {
      // like `creem listen --forward-to`: pull signed deliveries from our CLI-mode endpoint and POST them byte-for-byte (with creem-signature) to a URL
      const to = flag("forward-to") ?? (C.creemConfig().webUrl ? C.creemConfig().webUrl + "/api/creem/webhook" : undefined);
      if (!to) throw new Error("usage: listen --forward-to URL [--once]");
      console.error("forwarding CREEM events to " + to);
      do {
        for (const e of await C.pendingEvents()) {
          const r = await fetch(to, { method: "POST", headers: { "content-type": "application/json", "creem-signature": e.headers["creem-signature"] }, body: e.body }).catch((x) => ({ status: 599, text: async () => String(x) }) as any);
          console.log(JSON.stringify({ at: new Date().toISOString(), id: e.id, type: e.event_type, status: r.status }));
          await C.ackEvent(e.id, r.status);
        }
        if (!has("once")) await Bun.sleep(1000);
      } while (!has("once"));
      return;
    }
    case "fly-env": {
      // writes RUNS/env/creem.fly.env (600) with the env vars the deployed web app needs; prints names only
      const c = C.creemConfig();
      const env: Record<string, string | undefined> = { CREEM_API_KEY: c.apiKey, CREEM_BASE_URL: c.baseUrl, CREEM_STORE_ID: c.storeId, CREEM_WEBHOOK_SECRET: c.webhookSecret ?? c.cliWebhookSecret, CREEM_WEBHOOK_SECRET_CLI: c.cliWebhookSecret, CREEM_METER_ID: c.meterId, CREEM_PRODUCT_SINGLE: c.products.single, CREEM_PRODUCT_PACK5: c.products.pack5, CREEM_PRODUCT_MONTHLY: c.products.monthly };
      const file = C.RUNS + "/env/creem.fly.env";
      writeFileSync(file, Object.entries(env).filter(([, v]) => v).map(([k, v]) => k + "=" + v).join("\n") + "\n"); chmodSync(file, 0o600);
      return out({ file, vars: Object.keys(env).filter((k) => env[k]), use: "fly secrets import -a <app> < " + file });
    }
    case "license": {
      const [sub, key, x] = args;
      if (sub === "activate") return out(await C.activateLicense(key, x ?? "greenlight-cli"));
      if (sub === "validate") return out(await C.validateLicense(key, x));
      if (sub === "deactivate") return out(await C.deactivateLicense(key, x));
      if (sub === "list") return out(await C.customerLicenses(key));
      throw new Error("usage: license activate KEY [NAME] | validate KEY INSTANCE_ID | deactivate KEY INSTANCE_ID | list CUSTOMER_ID");
    }
    case "discount": { const slug = args[0]; if (!slug) throw new Error("usage: discount SLUG [--percent 20] [--hours 48]"); const d = await C.launchDiscount(slug, { percent: Number(flag("percent", "20")), hours: Number(flag("hours", "48")) }); return out({ id: d.id, code: d.code, percent: d.percent, expires_at: d.expires_at }); }
    case "balance": return out(await C.videoBalance(args[0]));
    case "portal": return out(await C.customerPortal(args[0]));
    case "agent-order": {
      const [cred, url] = args; if (!cred || !url) throw new Error("usage: agent-order CREDENTIAL URL");
      return out(await C.agentOrder(cred, { url }));
    }
    case "refund": return out(await C.refund(args[0]));
    case "credit-reverse": return out(await C.refundAgentCredit(args[0]));   // give an agent its credit back (cct_... from payment.transaction_id)
    case "screen": return out(await C.screenPrompt(args.join(" ")));          // CREEM prompt moderation (sandbox answers allow to everything)
    case "stats": return out(await C.storeStats());
    case "transactions": { const r = await C.listTransactions(); return out((r.items ?? r).map((t: any) => ({ id: t.id, amount: t.amount, amount_paid: t.amount_paid, currency: t.currency, status: t.status, order: t.order, created: t.created_at }))); }
    case "verify-redirect": return out(C.verifyRedirect(args[0]));
    case "checkout-result": return out(await C.checkoutResult(args[0]));
    case "sale": {
      // the demo's 1:05 moment on the deployed site, on a phone: /v/<slug> (watermarked ad) -> "Greenlight it, EUR 99" -> CREEM checkout -> test card
      // -> back on /v/<slug>?paid=1 with the watermark off. Recorded as video. --unpay resets the slug first (admin API), --direct skips the preview page.
      const slug = args[0]; const web = C.creemConfig().webUrl; if (!slug || !web) throw new Error("usage: sale SLUG [--plan single] [--unpay] [--code CODE] [--direct] [--desktop] [--no-record] (needs RUNS/env/web_url)");
      const key = existsSync(C.RUNS + "/env/web_key") ? readFileSync(C.RUNS + "/env/web_key", "utf8").trim() : "";
      const tq = "t=" + encodeURIComponent(String((await fetch(web + "/api/admin/link/" + encodeURIComponent(slug), { headers: { "x-gl-key": key } }).then((r) => r.json()).catch(() => ({}))).t ?? "")); // the buyer's private link token (web lane, 13:20 UTC)
      let unpaid: any;
      if (has("unpay")) { const r = await fetch(web + "/api/admin/unpay/" + encodeURIComponent(slug), { method: "POST", headers: { "x-gl-key": key } }); unpaid = { status: r.status, body: (await r.text()).slice(0, 200) }; }
      const before = await fetch(web + "/api/unlock/" + encodeURIComponent(slug) + "?" + tq).then((r) => r.json()).catch(() => null);
      const t0 = Date.now();
      const plan = flag("plan") ?? "single"; const code = flag("code");
      const direct = has("direct") || plan !== "single" || !!code;
      const goUrl = web + "/go/" + encodeURIComponent(slug) + "?" + tq + "&plan=" + plan + (code ? "&code=" + encodeURIComponent(code) : "");
      if (has("live")) {
        // two screens: the owner's phone stays on the preview; the payment happens in a second browser; the page unlocks by itself (webhook -> SSE)
        let release!: () => void; const paidP = new Promise<void>((r) => (release = r));
        const watcher = watchUnlock(web + "/v/" + encodeURIComponent(slug) + "?" + tq + "&r=0", { shot: "live_" + slug, until: paidP });
        await Bun.sleep(4000);
        const payL = await testPay(goUrl, { shot: "live_pay_" + slug, mobile: true }).finally(() => release());
        const w = await watcher;
        const clicked = payL.laps.pay_clicked_at as number;
        const ul: any = await fetch(web + "/api/unlock/" + encodeURIComponent(slug) + "?" + tq).then((r) => r.json()).catch(() => ({}));
        const checksL = { wasUnpaidBefore: before?.paid === false, paid: !!payL.paid, unlockedOnOpenPage: !!w.paidAt, licenseIsCreemKey: /^[A-Z0-9]{5}(-[A-Z0-9]{5}){4}$/.test(String(ul.license_key ?? "")) };
        out({ slug, mode: "live", ok: Object.values(checksL).every(Boolean), checks: checksL, unpaid, pay_click_to_wipe_s: w.paidAt ? (w.paidAt - clicked) / 1000 : null, video_offset_of_wipe_s: w.paidAt ? (w.paidAt - w.recordingStartedAt) / 1000 : null, license_key: ul.license_key, video: w.video, screenshots: [...w.screenshots, ...payL.screenshots] });
        if (!Object.values(checksL).every(Boolean)) process.exitCode = 2;
        return;
      }
      const pay = await testPay(direct ? goUrl : web + "/v/" + encodeURIComponent(slug) + "?" + tq, { mobile: !has("desktop"), shot: "sale_" + slug, record: !has("no-record"), clickCta: direct ? undefined : "a.btn.cta[data-plan=single]" });
      const unlockRes = await fetch(web + "/api/unlock/" + encodeURIComponent(slug) + "?" + tq).then(async (r) => ({ status: r.status, json: await r.json().catch(() => null) })).catch((e) => ({ status: 0, json: { error: String(e) } }));
      const u: any = unlockRes.json ?? {};
      const creemKey = /^[A-Z0-9]{5}(-[A-Z0-9]{5}){4}$/.test(String(u.license_key ?? ""));
      const checks = { wasUnpaidBefore: before?.paid === false, paid: !!pay.paid, redirectSignatureValid: !!pay.redirectSignatureValid, unlocked: u.paid === true, licenseIsCreemKey: creemKey, downloadLinks: !!(u.stream || u.download || u.files) };
      out({ slug, ok: Object.values(checks).every(Boolean), checks, unpaid, landed: pay.finalUrl, license_key: u.license_key, license_on_page: pay.licenseOnPage, unlock: { paid: u.paid, test: u.test, order_id: u.order_id, receipt_url: u.receipt_url }, seconds: (Date.now() - t0) / 1000, laps: pay.laps, screenshots: pay.screenshots, video: pay.video });
      if (!Object.values(checks).every(Boolean)) process.exitCode = 2;
      return;
    }
    case "webhook-proof": {
      // proves the deployed webhook path alone: the checkout returns to example.com (so the redirect cannot unlock), and the web must unlock from CREEM's signed webhook
      const slug = args[0]; const web = C.creemConfig().webUrl; if (!slug || !web) throw new Error("usage: webhook-proof SLUG (resets SLUG to unpaid first)");
      const key = readFileSync(C.RUNS + "/env/web_key", "utf8").trim();
      const tq = "t=" + encodeURIComponent(String((await fetch(web + "/api/admin/link/" + encodeURIComponent(slug), { headers: { "x-gl-key": key } }).then((r) => r.json()).catch(() => ({}))).t ?? "")); // the buyer's private link token (web lane, 13:20 UTC)
      await fetch(web + "/api/admin/unpay/" + encodeURIComponent(slug), { method: "POST", headers: { "x-gl-key": key } });
      const before = await fetch(web + "/api/unlock/" + encodeURIComponent(slug) + "?" + tq).then((r) => r.json());
      const co = await C.createCheckout({ slug, successUrl: "https://example.com/greenlight-webhook-proof" });
      const pay = await testPay(co.url, { shot: "webhookproof_" + slug });
      const tPaid = Date.now(); let u: any = null;
      for (let i = 0; i < 120; i++) { u = await fetch(web + "/api/unlock/" + encodeURIComponent(slug) + "?" + tq).then((r) => r.json()).catch(() => null); if (u?.paid) break; await Bun.sleep(250); }
      const res = await C.checkoutResult(co.id);
      const checks = { wasUnpaid: before?.paid === false, paid: res.paid, unlockedByWebhook: !!u?.paid, sameCreemKey: !!res.licenseKey && u?.license_key === res.licenseKey, orderMatches: u?.order_id === res.orderId || u?.order_id === res.checkoutId };
      out({ ok: Object.values(checks).every(Boolean), checks, checkout: co.id, webhook_to_unlock_s: u?.paid ? (Date.now() - tPaid) / 1000 : null, pay_seconds: pay.seconds, license_key: u?.license_key });
      if (!Object.values(checks).every(Boolean)) process.exitCode = 2;
      return;
    }
    case "agent-demo": {
      // An agent buys a credit pack, its owner pays (test card, Playwright), the agent claims its credential, orders a video, credit is debited and usage reported.
      // With --web every agent step is plain HTTP on the deployed site, and the exchange is written as a terminal transcript for the film:
      // RUNS/review/creem/agent_transcript.txt (+ .json). Secrets in it are shortened.
      const target = args.find((a) => /^https?:/.test(a)) ?? "https://example.com";
      const web = has("web") ? C.creemConfig().webUrl : undefined;
      const demoEmail = "agent-owner-" + Date.now().toString(36) + "@example.com"; // fresh test customer each run, so credits read 5 -> 4
      const T: Record<string, number> = {}; let t = Date.now(); const lap = (k: string) => { T[k] = (Date.now() - t) / 1000; t = Date.now(); };
      const tr: any[] = [];
      const short = (s: string) => s.replace(/(gla_cust_[A-Za-z0-9]{4})[A-Za-z0-9]+\.([A-Z0-9]{5})[A-Z0-9-]+/g, "$1….$2-•••••").replace(/("claim_token":\s*"[0-9a-f]{6})[0-9a-f]+/g, "$1…").replace(/(claim=[0-9a-f]{6})[0-9a-f]+/g, "$1…");
      const http = async (method: string, url: string, body?: any, headers: Record<string, string> = {}) => {
        const t0 = Date.now();
        const r = await fetch(url, { method, headers: { "content-type": "application/json", "user-agent": "greenlight-agent-demo/1", ...headers }, body: body ? JSON.stringify(body) : undefined });
        const text = await r.text(); let json: any = null; try { json = JSON.parse(text); } catch {}
        tr.push({ method, url, headers: Object.keys(headers).length ? headers : undefined, body, status: r.status, ms: Date.now() - t0, response: json ?? text.slice(0, 300) });
        return { status: r.status, json };
      };
      let buy: any; let buyVia = "local";
      if (web) { const r = await http("POST", web + "/api/agent/credits", { agent: "greenlight-agent-demo", email: flag("email") ?? demoEmail }).catch(() => null); if (r && r.status === 201) { buy = r.json; buyVia = "web"; } }
      if (!buy) { tr.length = 0; buy = await C.buyAgentCredits({ agent: "greenlight-agent-demo", email: flag("email") ?? demoEmail }); }
      lap("checkout_created");
      const pay = await testPay(buy.checkout_url, { shot: "agentdemo", email: flag("email") ?? demoEmail, record: has("record") }); lap("owner_paid_test_card");
      tr.push({ note: "the owner paid " + buy.price + " in the CREEM checkout (test card, " + T.owner_paid_test_card.toFixed(1) + " s)" });
      let claim: any;
      for (let i = 0; i < 20; i++) {
        if (buyVia === "web") { const r = await http("GET", web + "/api/agent/credits/" + buy.checkout_id + "?claim=" + buy.claim_token); claim = r.json; if (claim?.status !== "paid") tr.pop(); }
        else claim = await C.claimAgentCredential(buy.checkout_id, buy.claim_token);
        if (claim?.status === "paid") break; await Bun.sleep(1000);
      }
      lap("credential_claimed");
      let order: any;
      if (web) {
        const r = await http("POST", web + "/api/agent/orders", { url: target, agent: "greenlight-agent-demo" }, { authorization: "Bearer " + claim.credential });
        order = { http: r.status, body: r.json };
      } else order = await C.chargeAgentOrder({ order_id: "ag_demo_" + Date.now().toString(36), url: target, credits_token: claim.credential });
      lap("order_paid_with_credit");
      let poll: any;
      if (web && order?.body?.poll) poll = await http("GET", web + order.body.poll);
      // an order with no credential must be refused with 402 and not queued
      let negative: any;
      if (web && buyVia === "web") { const r = await http("POST", web + "/api/agent/orders", { url: "https://example.com/should-not-queue", agent: "greenlight-agent-demo-noauth" }); negative = { no_credential_http: r.status }; }
      const cust = claim.customer_id; const after = cust ? await C.videoBalance(cust) : null; const usage = cust ? await C.usageConsumed(cust) : null;
      if (web) {
        const lines: string[] = ["# Greenlight agent API, live run " + new Date().toISOString().slice(0, 16).replace("T", " ") + " UTC, CREEM sandbox (test mode)", ""];
        for (const x of tr) {
          if (x.note) { lines.push("# " + x.note, ""); continue; }
          lines.push("$ curl -X " + x.method + " " + x.url + (x.headers?.authorization ? " \\\n    -H 'Authorization: " + x.headers.authorization + "'" : "") + (x.body ? " \\\n    -d '" + JSON.stringify(x.body) + "'" : ""));
          lines.push("HTTP " + x.status + "  (" + x.ms + " ms)");
          lines.push(JSON.stringify(x.response, null, 2), "");
        }
        const led = cust ? await C.creditLedger(cust).catch(() => null) : null;
        lines.push("# CREEM ledger, customer-credit account " + (led?.accountId ?? "?") + " (read back from the CREEM API):");
        for (const e of led?.entries ?? []) lines.push("#   " + e.at.slice(11, 19) + " UTC  " + (e.side === "credit" ? "+" : "-") + e.amount + "  " + (e.side === "credit" ? "granted by CREEM for the paid order" : "one video, " + (e.transactionId === order?.body?.payment?.transaction_id ? order.body.id : e.transactionId)));
        lines.push("# balance " + after?.balance + " videos; usage meter greenlight.video.ordered: " + (usage?.units ?? "?") + " this period");
        const base = C.RUNS + "/review/creem/agent_transcript";
        writeFileSync(base + ".txt", short(lines.join("\n")) + "\n");
        writeFileSync(base + ".json", short(JSON.stringify({ at: new Date().toISOString(), seconds: T, exchange: tr }, null, 2)));
      }
      return out({ buy_via: buyVia, negative, landed: pay.finalUrl, checkout: buy.checkout_id, paid: pay.paid || claim?.status === "paid", credits_after_purchase: claim.credits, credential_prefix: String(claim.credential).slice(0, 12) + "...", order, poll: poll?.json, balance_now: after?.balance, usage_units_this_period: usage?.units, seconds: T, via: web ? "web " + web : "local functions", transcript: web ? C.RUNS + "/review/creem/agent_transcript.txt" : undefined });
    }
    default:
      out("bun creem/cli.ts sandbox | provision | products | checkout SLUG [--plan P] | test-pay URL | flow SLUG [--plan P] [--discount CODE] | sale SLUG [--unpay] [--live] [--code CODE] | webhook-proof SLUG | agent-demo URL --web | credit-reverse CCT | screen PROMPT | events [--no-ack] | verify-recorded | webhook-cli | webhook-http [URL] | webhooks | fly-env | license ... | discount SLUG | balance CUSTOMER | agent-order CRED URL | refund TRAN | stats | transactions | verify-redirect URL");
  }
}
main().catch((e) => { console.error(e.message ?? e); process.exit(1); });
