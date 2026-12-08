import { env } from "../env.mts";
import { simulator } from "./simulator.mts";
import { sautifypay } from "./sautifypay.mts";
import type { PaymentProvider } from "./types.mts";

// M-Pesa goes through Sautify Pay (our own payments core on Safaricom's Daraja API)
// once it is configured. Until then, and only on a test site, the built-in simulator
// stands in. AWARDS_SIMULATOR=true allows it (INTASEND_TEST=true is still read so the
// live test site keeps working until that old variable is removed).
// A placeholder ("REPLACE_ME...") or a too-short secret counts as not configured,
// so a half-finished setup falls back to the simulator instead of breaking voting.
export function payConfigured(): boolean {
  const link = env("SAUTIFY_PAY_LINK_SECRET") ?? "";
  return !!env("SAUTIFY_PAY_URL") && link.length >= 32 && !/^REPLACE_ME/i.test(link);
}

export function activeProvider(): PaymentProvider {
  if (payConfigured()) return sautifypay;
  if (env("AWARDS_SIMULATOR") === "true" || env("INTASEND_TEST") === "true") return simulator;
  throw new Error("No payment provider configured");
}

// Each order remembers which provider made it, so status checks go to the right place.
// 'intasend' orders exist only as old failed test orders; IntaSend has been removed.
export function providerFor(name: string): PaymentProvider {
  if (name === "daraja") return sautifypay;
  if (name === "simulator") return simulator;
  throw new Error(`Provider ${name} is no longer supported`);
}

export type { PaymentProvider } from "./types.mts";
