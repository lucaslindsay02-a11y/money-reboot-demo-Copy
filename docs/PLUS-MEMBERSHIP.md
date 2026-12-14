# Money Reboot — Basic & Plus Paid Subscription Foundation

## Planned recurring subscriptions (not live for sale)

| Tier | Monthly USD | Includes |
| --- | ---: | --- |
| Money Reboot Basic | $9.99 | Manual transactions, monthly budgets, goals, debt and subscriptions tracking, net worth, spending insights, monthly review, and basic planners. |
| Money Reboot Plus | $14.99 | All Basic tools **plus** Reboot AI guided insights, forecasts, advanced what-if scenarios, Money Momentum Score, avalanche/snowball planner, goal planner. |

Sales tax is collected using Stripe Tax when applicable **once business/tax setup is complete**. Whether the advertised prices include tax (inclusive) or have tax added at checkout (exclusive) still requires the merchant's choice; don't create prices with unspecified behavior.

## Verified Stripe sandbox state

- The connected account is **Money Reboot sandbox** (livemode=false). No products or prices existed at initial inspection.
- Stripe Tax Settings returned status **pending**, missing **head_office**.
- Stripe Tax Registrations returned **no registrations**. Stripe Tax cannot collect tax in jurisdictions without an existing registration; a Stripe registration cannot substitute for government tax registration.
- Product tax code search returned candidate **txcd_10103000 — SaaS, personal use (cloud software, no download)**. This is an unconfirmed recommendation, not a configured tax code.
- No products, prices, checkout sessions, webhook receivers, customer charges or live subscriptions have been created.

## Secure database tiers

- Supabase Auth verifies users; the secure table is now **public.money_reboot_memberships**, with plan `basic` or `plus`.
- Basic members can access Basic features only. Plus members qualify for both Basic and Plus.
- RLS restricts each signed-in user to SELECT their own membership; customer INSERT/UPDATE/DELETE privileges are revoked, and anonymous access is denied.
- Active memberships must have a verified date, unexpired billing period, and Stripe customer/subscription IDs.
- `public.money_reboot_has_active_plan('basic')` and `...('plus')` are SECURITY INVOKER database checks using authenticated user ID and database time. A past-due, expired or unauthenticated customer receives no access.
- The website only displays **informational status** for these server decisions; it does not unlock paid tools. The existing publicly served HTML/JS is a beta **demo**, not a secure paid product. Actual Basic or Plus production functions must be served behind authenticated, server-authorized APIs and protected deployment before launch.
- No production membership records were inserted; all role/tier tests were transaction rolled back.

## Server-only Stripe checkout contract

`billing/stripe_contract.mjs` builds subscription checkout parameters for both plans, requires a Stripe-verified active recurring USD price with an explicitly configured tax behavior, and sets `automatic_tax.enabled=true` and `billing_address_collection='required'`.

Webhook signature checks validate timestamp and raw-body SHA-256 HMAC before JSON parsing. Subscription eligibility additionally requires an active, unpaused subscription, valid price, unexpired period and a **paid latest invoice**; these checks are necessary but not sufficient for granting access.

Before activating checkout, implement a trusted endpoint that verifies the Supabase JWT, retrieves the Stripe Price with a server key, creates a Stripe-hosted Checkout Session, and handles verified Stripe webhook events. Only an authenticated, idempotent webhook process may write subscription entitlements; it must check customer/account mapping, current Stripe state, paid invoices, cancellations, refunds, expiration and out-of-order events.

## Files and migrations

- `supabase/migrations/20261214032322_create_plus_membership_read_only_entitlements.sql`
- `supabase/migrations/20261214032420_add_server_evaluated_plus_access_check.sql`
- `supabase/migrations/20261214033913_expand_money_reboot_memberships_basic_plus_tiers.sql`
- `tests/stripe_contract.mjs`, `tests/plus_membership.mjs`, `tests/browser_smoke.py`

## Known launch blockers

1. Merchant must confirm business head-office address and finish Stripe Tax account setup.
2. Confirm which jurisdictions the merchant is **already tax registered** in; do not invent registrations.
3. Confirm the personal-use SaaS tax code and inclusive vs. exclusive tax behavior.
4. Create Basic and Plus products/prices in the **sandbox**, then verify tax calculations in a registered location.
5. Implement/test secure checkout and server-side webhook processing. Do not rely on editable browser state for paid access.
6. Protect the Basic application itself on the server before charging customers; the current static beta remains a prototype.
7. Run browser, webhook, account isolation, refund, subscription-lifecycle, and privacy/security tests.
8. Enable leaked-password protection in Supabase Auth (security advisor warning): https://supabase.com/docs/guides/auth/password-security#password-strength-and-leaked-password-protection

**No checkout is active and no real customers have been charged.**

Stripe Tax setup: https://docs.stripe.com/tax/set-up