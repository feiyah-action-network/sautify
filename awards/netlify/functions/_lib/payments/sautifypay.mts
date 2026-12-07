import { createHmac, timingSafeEqual } from "node:crypto";
import { env, mustEnv } from "../env.mts";
import type { PaymentProvider, PaymentStatus, PayState } from "./types.mts";

// Sautify Pay (github.com/feiyahactionnetwork/sautify-pay): our own payments core,
// connected to Safaricom's Daraja API. Money goes straight into Sautify's own
// Paybill/Till. Stored on vote_orders as provider 'daraja'.
//
// The webhook only tells us which intent to look at.
// checkStatus() asks Sautify Pay directly, and Sautify Pay itself only reports
// PAID/PARTIAL after querying Safaricom.

const base = () => mustEnv("SAUTIFY_PAY_URL").replace(/\/$/, "");

// One shared secret (SAUTIFY_PAY_LINK_SECRET here, AWARDS_LINK_SECRET on Sautify Pay)
// links the two sites. The API key and the webhook signing secret are both derived
// from it, so nobody has to copy generated keys between sites.
// Must match src/link.js in sautify-pay.
const derive = (secret: string, label: string) => createHmac("sha256", secret).update(`sautify-pay/${label}/v1`).digest("base64url");
export const linkApiKey = (secret: string) => `sp_link_${derive(secret, "api-key")}`;
export const linkWebhookSecret = (secret: string) => `whsec_${derive(secret, "webhook-secret")}`;

const auth = () => ({ authorization: `Bearer ${linkApiKey(mustEnv("SAUTIFY_PAY_LINK_SECRET"))}` });

// Sautify Pay intent state -> the states settle_invoice understands.
// PARTIAL is COMPLETE with a smaller value: the database then counts only the votes
// the amount covers (least(requested, floor(paid / unit_price))).
export function toPayState(intent: any): PayState {
  switch (intent?.state) {
    case "PAID": case "PARTIAL": return "COMPLETE";
    case "FAILED": return "FAILED";
    case "EXPIRED": return "CANCELED";
    case "CREATED": return "PENDING";
    case "PROMPTED": return "PROCESSING";
    default: return "PENDING";
  }
}

export function intentToStatus(intent: any, invoiceId: string, allowTest: boolean): PaymentStatus {
  let state = toPayState(intent);
  let reason: string | null = intent?.failure_reason ?? intent?.failure_code ?? null;
  // A sandbox/simulator payment is not real money. Only count it on a test site.
  if (state === "COMPLETE" && intent?.livemode !== true && !allowTest) {
    state = "FAILED"; reason = "Test payment refused outside test mode";
  }
  return {
    invoiceId: String(intent?.id ?? invoiceId),
    state,
    value: state === "COMPLETE" ? Number(intent?.paid_amount ?? 0) : null,
    currency: intent?.currency ?? null,
    mpesaRef: intent?.receipt ?? null,
    apiRef: intent?.external_ref ?? null,
    reason,
  };
}

// Header "Sautify-Signature: t=<unix>,v1=<hex hmac(secret, t + '.' + body)>"; 5-minute tolerance.
export function verifyPaySignature(secret: string | undefined, header: string | null, raw: string, nowMs = Date.now()): boolean {
  if (!secret || !header) return false;
  const parts = Object.fromEntries(header.split(",").map((p) => p.trim().split("=")).filter((p) => p.length === 2));
  const t = Number(parts.t);
  if (!Number.isInteger(t) || !/^[0-9a-f]{64}$/.test(parts.v1 ?? "")) return false;
  if (Math.abs(Math.floor(nowMs / 1000) - t) > 300) return false;
  const expected = createHmac("sha256", secret).update(`${t}.${raw}`).digest();
  const given = Buffer.from(parts.v1, "hex");
  return given.length === expected.length && timingSafeEqual(given, expected);
}

export const sautifypay: PaymentProvider = {
  name: "daraja",

  async requestPayment({ orderId, amount, phone, narrative, unitPrice, votes, clientIp }) {
    const res = await fetch(`${base()}/api/v1/intents`, {
      method: "POST",
      headers: { ...auth(), "content-type": "application/json" },
      body: JSON.stringify({
        external_ref: orderId, amount, phone, description: narrative.slice(0, 64),
        ...(unitPrice && votes ? { unit_price: unitPrice, quantity: votes } : {}),
        ...(clientIp ? { client_ip: clientIp } : {}),
      }),
      signal: AbortSignal.timeout(15000),
    });
    const json: any = await res.json().catch(() => ({}));
    if (!res.ok || !json?.id) throw new Error(`Sautify Pay ${res.status}: ${json?.message ?? json?.error ?? "no intent"}`);
    if (json.state === "FAILED") throw new Error(json.failure_reason ?? "The M-Pesa prompt could not be sent");
    return { invoiceId: String(json.id), state: toPayState(json) };
  },

  async checkStatus(invoiceId) {
    if (!/^[0-9a-f-]{36}$/i.test(invoiceId)) throw new Error("Bad Sautify Pay intent id");
    const res = await fetch(`${base()}/api/v1/intents/${invoiceId}`, { headers: auth(), signal: AbortSignal.timeout(15000) });
    const json: any = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(`Sautify Pay status ${res.status}`);
    return intentToStatus(json, invoiceId, env("SAUTIFY_PAY_ALLOW_TEST") === "true");
  },

  webhookInvoiceId(body: any) {
    const id = body?.data?.id;
    return typeof id === "string" && /^[0-9a-f-]{36}$/i.test(id) ? id : null;
  },
};
