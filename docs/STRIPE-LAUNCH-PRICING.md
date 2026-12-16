# Launch pricing migration — sandbox only

Verified December 15, 2026 in the Money Reboot Stripe sandbox. The two lower recurring prices already existed, so no duplicate prices or new subscriptions were created.

| Plan | New sandbox monthly price | Optional Academy subtotal, before tax |
|---|---:|---:|
| Basic | $6.99 | $9.98 |
| Plus | $11.99 | $14.98 |

The Family Pack remains $2.99/month. All new prices are USD, active, licensed, per-unit, monthly, and tax-exclusive. The Family Pack integration remains a sandbox contract, not a customer-facing purchase or production entitlement flow.

- Checkout now accepts only the new price IDs and requires the browser to submit the matching pricing version and expected monthly cents; old cached clients must refresh.
- The webhook recognizes the exact new and historical base price IDs so old sandbox subscriptions can renew at their own agreed prices.
- Existing mixed base/Family Pack eligibility and renewal proposals accept the original sandbox prices; new checkout never uses them.
- An older open checkout cannot be reopened through the updated UI as though it had the new price. A lost Stripe response preserves the reservation to reduce duplicate-subscription risks.
- Old subscriptions, old prices, product defaults, payment methods, tax registrations, customer accounts and live-mode billing are not modified.
- Checkout remains test-only. Production authorizations are not granted from test payments.

Local regression coverage includes matching amounts, stale client requests, legacy pending checkout, ambiguous network failure, legacy Family Pack renewals and signed webhook processing with both price generations. The actual authenticated hosted checkout and subscription lifecycle must still be verified in the sandbox before production use.

Rollout order: deploy the webhook first (accepts both price generations), then deploy the billing function, release the matching UI with its cache-busting version and verify the Render deploy. If backend and frontend disagree, checkout fails closed. Verify Stripe Tax registration and applicable product classification with the merchant's advisor before accepting real payments; prior sandbox tax QA reported `not_collecting`.


## Verified rollout results

- GitHub code release `b3e2801551a20e3e40a2035b72e0144074cf28cd`: all three GitHub Actions workflows passed (including hosted browser QA). 69 local Node unit tests passed.
- Supabase billing and webhook deployed as version 15; both deployed sources were checked against the release. Webhook readiness returned test/ready; unsigned POST returned 400. Unauthenticated billing returned 401.
- Render deployment `dep-dcgusnqvcj2c7399duk0` reached live. The public HTML and billing JS were retrieved and byte-compared with the released source.
- Four actual Stripe sandbox invoice previews with a fictional Dallas, Texas location returned Basic 699 cents, Plus 1199 cents, Basic + Family 998 cents, and Plus + Family 1498 cents. Each was `livemode=false`, automatic tax status complete, and each line returned `not_collecting`. No invoice was finalized, no subscription was changed and no payment was made. This confirms price calculation, not production tax collection or authenticated checkout.
- Production release remains blocked on real registration/tax review, secure member authorization, live-safe payment lifecycle and full authenticated end-to-end testing. Family Pack purchase and cloud progress remain staged.
