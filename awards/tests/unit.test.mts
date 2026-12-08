import { test } from "node:test";
import assert from "node:assert/strict";

process.env.PHONE_PEPPER = "test-pepper";

const { normalizePhone, maskPhone, hashPhone } = await import("../netlify/functions/_lib/phone.mts");
const { simulator } = await import("../netlify/functions/_lib/payments/simulator.mts");
const { esc } = await import("../netlify/functions/_lib/layout.mts");
const { rulesBody, faqBody, privacyBody, termsBody } = await import("../netlify/functions/_lib/content.mts");

test("phone normalisation", () => {
  assert.equal(normalizePhone("0712 345 678"), "254712345678");
  assert.equal(normalizePhone("+254712345678"), "254712345678");
  assert.equal(normalizePhone("0112345678"), "254112345678");
  assert.equal(normalizePhone("0812345678"), null);
  assert.equal(normalizePhone("07123"), null);
  assert.equal(normalizePhone(undefined), null);
});

test("phone masking and hashing", () => {
  assert.equal(maskPhone("254712345678"), "0712 *** 678");
  assert.equal(hashPhone("254712345678"), hashPhone("254712345678"));
  assert.notEqual(hashPhone("254712345678"), hashPhone("254712345679"));
  assert.equal(hashPhone("254712345678").length, 64);
});

test("simulator: completes, fails, underpays, ties back to order", async () => {
  const id = "11111111-2222-3333-4444-555555555555";
  const ok = await simulator.requestPayment({ orderId: id, amount: 100, phone: "254712345678", narrative: "" });
  assert.equal((await simulator.checkStatus(ok.invoiceId)).state, "PROCESSING");
  const old = ok.invoiceId.replace(/-(\d{13})-/, `-${Date.now() - 9000}-`);
  const s = await simulator.checkStatus(old);
  assert.equal(s.state, "COMPLETE"); assert.equal(s.value, 100); assert.equal(s.apiRef, id);
  const f = await simulator.requestPayment({ orderId: id, amount: 100, phone: "254712345000", narrative: "" });
  assert.equal((await simulator.checkStatus(f.invoiceId.replace(/-(\d{13})-/, `-${Date.now() - 9000}-`))).state, "FAILED");
  const u = await simulator.requestPayment({ orderId: id, amount: 100, phone: "254712345111", narrative: "" });
  assert.equal((await simulator.checkStatus(u.invoiceId.replace(/-(\d{13})-/, `-${Date.now() - 9000}-`))).value, 50);
});

test("html escaping", () => {
  assert.equal(esc(`<img src=x onerror="a">`), "&lt;img src=x onerror=&quot;a&quot;&gt;");
});

test("copy rules: no em dashes, price from argument", () => {
  const all = rulesBody(37) + faqBody(37) + privacyBody(null) + termsBody(37);
  assert.ok(!all.includes("—"), "em dash found");
  assert.ok(rulesBody(37).includes("KES 37"));
  assert.ok(!/\bofficial\b/i.test(all));
});

const { intentToStatus, toPayState, verifyPaySignature, sautifypay, linkApiKey, linkWebhookSecret } = await import("../netlify/functions/_lib/payments/sautifypay.mts");
const { createHmac } = await import("node:crypto");

test("sautify pay: intent states map onto settle_invoice states", () => {
  assert.equal(toPayState({ state: "PROMPTED" }), "PROCESSING");
  assert.equal(toPayState({ state: "PAID" }), "COMPLETE");
  assert.equal(toPayState({ state: "PARTIAL" }), "COMPLETE");
  assert.equal(toPayState({ state: "FAILED" }), "FAILED");
  assert.equal(toPayState({ state: "EXPIRED" }), "CANCELED");
  assert.equal(toPayState({ state: "weird" }), "PENDING");
  const live = { id: "i", state: "PARTIAL", paid_amount: 50, currency: "KES", receipt: "TLA1", external_ref: "order-1", livemode: true };
  const s = intentToStatus(live, "i", false);
  assert.equal(s.state, "COMPLETE"); assert.equal(s.value, 50); assert.equal(s.apiRef, "order-1"); assert.equal(s.mpesaRef, "TLA1");
  // DB then counts least(3, floor(50/20)) = 2 votes.
  assert.equal(intentToStatus({ ...live, state: "PROMPTED" }, "i", false).value, null);
});

test("sautify pay: sandbox payments only count on a test site", () => {
  const sandbox = { id: "i", state: "PAID", paid_amount: 60, livemode: false, external_ref: "o" };
  assert.equal(intentToStatus(sandbox, "i", false).state, "FAILED");
  assert.equal(intentToStatus(sandbox, "i", true).state, "COMPLETE");
});

test("sautify pay: webhook signature and replay window", () => {
  const raw = '{"data":{"id":"11111111-2222-3333-4444-555555555555"}}';
  const now = Date.parse("2026-12-07T09:00:00Z");
  const t = Math.floor(now / 1000);
  const sig = (secret: string, ts: number) => `t=${ts},v1=${createHmac("sha256", secret).update(`${ts}.${raw}`).digest("hex")}`;
  assert.equal(verifyPaySignature("s3cret", sig("s3cret", t), raw, now), true);
  assert.equal(verifyPaySignature("s3cret", sig("other", t), raw, now), false);
  assert.equal(verifyPaySignature("s3cret", sig("s3cret", t), raw.replace("1111", "9999"), now), false);
  assert.equal(verifyPaySignature("s3cret", sig("s3cret", t - 301), raw, now), false);
  assert.equal(verifyPaySignature(undefined, sig("s3cret", t), raw, now), false);
  assert.equal(sautifypay.webhookInvoiceId!(JSON.parse(raw)), "11111111-2222-3333-4444-555555555555");
  assert.equal(sautifypay.webhookInvoiceId!({ data: { id: "<x>" } }), null);
});

test("sautify pay: keys derived from the link secret match Sautify Pay's (fixed test vector)", () => {
  assert.equal(linkApiKey("test-link-secret"), "sp_link_UWm6qXdZJ1seOywbl3YGKP9y6DgTe3o6x4IfyvkfA6U");
  assert.equal(linkWebhookSecret("test-link-secret"), "whsec_xHS6_NcmO7DMIwebHiEA_yeswMhIJQsz095dANDG1uM");
});

test("payments: a placeholder link secret never switches voting to Sautify Pay", async () => {
  const { activeProvider } = await import("../netlify/functions/_lib/payments/index.mts");
  process.env.SAUTIFY_PAY_URL = "https://sautify-pay.netlify.app";
  process.env.AWARDS_SIMULATOR = "true";
  process.env.SAUTIFY_PAY_LINK_SECRET = "REPLACE_ME_with_the_same_value_as_AWARDS_LINK_SECRET";
  assert.equal(activeProvider().name, "simulator");
  process.env.SAUTIFY_PAY_LINK_SECRET = "short";
  assert.equal(activeProvider().name, "simulator");
  process.env.SAUTIFY_PAY_LINK_SECRET = "a-real-looking-secret-that-is-long-enough-123";
  assert.equal(activeProvider().name, "daraja");
  for (const k of ["SAUTIFY_PAY_URL", "AWARDS_SIMULATOR", "SAUTIFY_PAY_LINK_SECRET"]) delete process.env[k];
});
