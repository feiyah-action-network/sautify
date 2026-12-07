import { env } from "../env.mts";
import { simulator } from "./simulator.mts";
import { sautifypay } from "./sautifypay.mts";
import type { PaymentProvider } from "./types.mts";

// M-Pesa goes through Sautify Pay (our own payments core on Safaricom's Daraja API)
// once it is configured. Until then, and only on a test site, the built-in simulator
// stands in. AWARDS_SIMULATOR=true allows it (INTASEND_TEST=true is still read so the
// live test site keeps working until that old variable is removed).
export function activeProvider(): PaymentProvider {
  if (env("SAUTIFY_PAY_URL") && env("SAUTIFY_PAY_LINK_SECRET")) return sautifypay;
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
