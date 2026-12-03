// bun test creem/  (offline: recorded real CREEM sandbox delivery + the documented signature scheme)
import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { resolveAgent, verifyWebhook, signWebhook, parseWebhook, actionFor, handleWebhook, parseAgentCredential, agentCredential, normalizePlan } from "./index.ts";

const body = readFileSync(import.meta.dir + "/fixtures/checkout.completed.json", "utf8");
const secret = "whsec_test_fixture";   // the fixture is re-signed with a dummy secret; real deliveries are checked by "bun creem/cli.ts verify-recorded"

test("creem-signature = hex HMAC-SHA256(secret, raw body)", () => {
  const sig = signWebhook(body, secret);
  expect(verifyWebhook(body, sig, secret)).toBe(true);
  expect(verifyWebhook(new TextEncoder().encode(body), sig, secret)).toBe(true);
  expect(verifyWebhook(body + " ", sig, secret)).toBe(false);
  expect(verifyWebhook(body, sig, "other")).toBe(false);
  expect(verifyWebhook(body, null, secret)).toBe(false);
});

test("checkout.completed maps to unlock with slug, plan and the real license key", () => {
  const a: any = actionFor(parseWebhook(body));
  expect(a.type).toBe("unlock");
  expect(a.slug).toBeTruthy();
  expect(a.plan).toBe("single");
  expect(a.licenseKey).toMatch(/^[A-Z0-9]{5}(-[A-Z0-9]{5}){4}$/);
  expect(a.amount).toBe(9900);
  expect(a.test).toBe(true);
  const r = handleWebhook(body, signWebhook(body, secret), [secret]);
  expect(r.ok).toBe(true);
  expect(handleWebhook(body, "00", [secret]).ok).toBe(false);
});

test("agent credential round trip", () => {
  const c = agentCredential("cust_ABC123", "CCIEZ-YYGHK-LHROA-7EYZ1-H491S");
  expect(parseAgentCredential("Bearer " + c)).toEqual({ customerId: "cust_ABC123", licenseKey: "CCIEZ-YYGHK-LHROA-7EYZ1-H491S" });
  expect(parseAgentCredential("nope")).toBe(null);
  expect(normalizePlan("pack")).toBe("pack5");
});

test("only a credit-pack license key is an agent credential", async () => {
  const cfg: any = { apiKey: "creem_test_dummy", baseUrl: "https://test-api.creem.io", products: { single: "prod_SINGLE", pack5: "prod_PACK" } };
  const real = globalThis.fetch;
  globalThis.fetch = (async () => new Response(JSON.stringify({ items: [
    { key: "SINGL-EKEY0-00000-00000-00000", product_id: "prod_SINGLE", status: "inactive" },
    { key: "PACKK-EYKEY-00000-00000-00000", product_id: "prod_PACK", status: "active" },
    { key: "DISAB-LEDKY-00000-00000-00000", product_id: "prod_PACK", status: "disabled" },
  ] }), { status: 200 })) as any;
  try {
    expect((await resolveAgent("gla_cust_X1.SINGL-EKEY0-00000-00000-00000", cfg)).ok).toBe(false);
    expect((await resolveAgent("gla_cust_X1.PACKK-EYKEY-00000-00000-00000", cfg)).ok).toBe(true);
    expect((await resolveAgent("gla_cust_X1.DISAB-LEDKY-00000-00000-00000", cfg)).ok).toBe(false);
    expect((await resolveAgent("gla_cust_X1.NOTIN-THELI-ST000-00000-00000", cfg)).ok).toBe(false);
  } finally { globalThis.fetch = real; }
});
