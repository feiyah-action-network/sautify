# Sautify Awards

Served at **sautify.co.ke/awards** through a proxy rule on the main site. The code
here deploys to its own Netlify project, `sautify-awards`, so an awards deploy
can never break the measurement pages.

## Layout
- `netlify/functions/page.mts`: every public page, rendered on the server and cached for 30 s.
- `netlify/functions/vote.mts`, `vote-status.mts`: start a vote and follow the payment.
- `netlify/functions/pay-webhook.mts`: notification from Sautify Pay. Signature and timestamp are checked, then the status is fetched directly from Sautify Pay. The body is never trusted.
- `netlify/functions/reconcile.mts`: every 10 min, re-checks invoices open for more than 3 min.
- `netlify/functions/_lib/payments/`: the payment provider interface. M-Pesa goes through Sautify Pay (`sautifypay.mts`), our own payments core on Safaricom's Daraja API (github.com/feiyahactionnetwork/sautify-pay).
- `supabase/migrations/`: database changes (already applied). `supabase/tests/`: rollback tests.

## Settings (Netlify, sautify-awards, environment variables)
| Name | What |
|---|---|
| SUPABASE_URL, SUPABASE_ANON_KEY | database address and public key |
| FN_SECRET | shared secret the database checks on every write |
| PHONE_PEPPER | secret used to scramble phone numbers and internet addresses |
| SAUTIFY_PAY_URL | address of the Sautify Pay site, e.g. `https://sautify-pay.netlify.app` |
| SAUTIFY_PAY_LINK_SECRET | long random secret, the same value as `AWARDS_LINK_SECRET` on Sautify Pay. Enter it in Netlify yourself |
| SAUTIFY_PAY_ALLOW_TEST | `true` while Sautify Pay uses the Daraja sandbox, so sandbox payments count. Remove for live money |
| AWARDS_SIMULATOR | `true` = use the built-in simulator when Sautify Pay is not configured (test site only) |

Without Sautify Pay settings and with AWARDS_SIMULATOR=true, a **simulator** stands in for M-Pesa.
Test numbers: ending in `000` = payment fails, ending in `111` = pays half, anything else = pays in full after about 8 seconds.
The database refuses simulator payments once test mode is switched off.

## Webhook URL (set on Sautify Pay as AWARDS_WEBHOOK_URL)
`https://sautify.co.ke/awards/api/pay-webhook`

## Tests
`npm test` (unit and page rendering). Database tests run inside a transaction that is rolled back.
