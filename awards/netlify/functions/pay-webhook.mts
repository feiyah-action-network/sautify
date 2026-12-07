import type { Config } from "@netlify/functions";
import { env } from "./_lib/env.mts";
import { json } from "./_lib/http.mts";
import { linkWebhookSecret, sautifypay, verifyPaySignature } from "./_lib/payments/sautifypay.mts";
import { settleFromProvider } from "./_lib/settle.mts";

// POST /awards/api/pay-webhook  (from Sautify Pay)
// Check the HMAC signature and timestamp, take the intent id, then ask Sautify Pay
// directly for the status. The body's state and amount are never used.
export default async (req: Request) => {
  const raw = await req.text();
  if (raw.length > 16384) return json({ ok: false }, 413);
  const link = env("SAUTIFY_PAY_LINK_SECRET");
  if (!link || !verifyPaySignature(linkWebhookSecret(link), req.headers.get("sautify-signature"), raw)) {
    return json({ ok: false }, 401);
  }
  let body: any;
  try { body = JSON.parse(raw); } catch { return json({ ok: false }, 400); }
  const intentId = sautifypay.webhookInvoiceId!(body);
  if (!intentId) return json({ ok: true, ignored: "no intent id" });

  try {
    const r = await settleFromProvider(intentId, "daraja");
    return json({ ok: true, state: r?.state ?? null });
  } catch (e) {
    const m = String((e as Error).message);
    if (m.includes("unknown invoice")) return json({ ok: true, ignored: "unknown invoice" });
    console.error("pay webhook settle failed", e);
    return json({ ok: false }, 500); // Sautify Pay retries; reconciliation also catches it
  }
};

export const config: Config = { path: "/awards/api/pay-webhook", method: "POST" };
