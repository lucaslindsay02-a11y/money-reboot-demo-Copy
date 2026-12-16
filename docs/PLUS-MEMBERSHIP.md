# Money Reboot — Basic & Plus Paid Subscription Foundation

## Planned recurring subscriptions (not live for sale)

| Tier | Monthly USD | Includes |
| --- | ---: | --- |
| Money Reboot Basic | $6.99 | Manual transactions, monthly budgets, goals, debt and subscriptions tracking, net worth, spending insights, monthly review, and basic planners. |
| Money Reboot Plus | $11.99 | All Basic tools **plus** Reboot AI guided insights, forecasts, advanced what-if scenarios, Money Momentum Score, avalanche/snowball planner, goal planner. |

Stripe sandbox prices now use **exclusive** tax behavior (tax added where applicable), but there are **no tax registrations**. Tax treatment must be confirmed under current Texas rules before charging real customers.

## Original Stripe sandbox state (historical)

New test checkout uses the launch catalog documented in [Pricing migration](STRIPE-LAUNCH-PRICING.md). The old price IDs remain valid only for existing sandbox subscriptions and historical tests.

- The connected account is **Money Reboot sandbox** (livemode=false). No products or prices existed at initial inspection.
- Stripe Tax Settings now report **active** after the merchant provided the head-office address. Avoid committing that private street address to this public repository.
- Stripe Tax Registrations returned **no registrations**. Stripe Tax cannot collect tax in jurisdictions without an existing registration; a Stripe registration cannot substitute for government tax registration.
- Provisional sandbox product tax code **txcd_10103000 — SaaS, personal use (cloud software, no download)** is assigned to both products. Legal Texas tax treatment is **not yet established**; the code must be reviewed before production.
- **Money Reboot Basic** sandbox product `prod_Vo2U1aGj90k1xI` / price `price_1UmQP33sMfEtaFyh6JNMRyit`, **$9.99 USD monthly**, `tax_behavior=exclusive`.
- **Money Reboot Plus** sandbox product `prod_Vo2Uhu5OBQC4xJ` / price `price_1UmQP53sMfEtaFyhzLfYkktb`, **$14.99 USD monthly**, `tax_behavior=exclusive`.
- Both prices are Stripe-verified test-mode monthly recurring prices; no Checkout endpoint, webhook receiver, live subscriptions or real customer charges exist.
- IDs and fail-closed flags are recorded in `billing/stripe_sandbox_catalog.mjs`; regression checks are in `tests/stripe_sandbox_catalog.mjs`.
- Stripe sandbox customer portal **`bpc_1UmQQn3sMfEtaFyhU1v0KvOl`** created. Invoice history, payment-method and contact updates, and cancel-at-period-end are enabled. Plan changes and public login remain disabled; no signed-in app flow links to it yet.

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

1. Confirm Money Reboot's legal/business setup, including any applicable assumed-name registration, before opening live Stripe onboarding.
2. Obtain a formal Texas sales-tax classification, confirm whether a sales tax permit is required, and register only in jurisdictions for which the merchant actually holds an applicable registration.
3. Revisit the provisional personal-use SaaS tax code once Texas classification is confirmed. Both sandbox price tax behaviors are already **exclusive**.
4. **Completed:** create and verify Basic and Plus monthly prices in Stripe sandbox. A tax calculation without a registration returned `not_collecting` (as expected); repeat with registered jurisdiction once legally applicable.
5. Implement/test secure checkout and server-side webhook processing. Do not rely on editable browser state for paid access.
6. Protect the Basic application itself on the server before charging customers; the current static beta remains a prototype.
7. Run browser, webhook, account isolation, refund, subscription-lifecycle, and privacy/security tests.
8. Enable leaked-password protection in Supabase Auth (security advisor warning): https://supabase.com/docs/guides/auth/password-security#password-strength-and-leaked-password-protection

**No checkout is active and no real customers have been charged.**

Stripe Tax setup: https://docs.stripe.com/tax/set-up

## Latest Stripe integration status — December 13, 2026

This document originally described the pre-checkout foundation. A newer, fail-closed test billing implementation has since been committed and deployed to Supabase. The app is NOT collecting real money, and Stripe test checkout remains disabled until private sandbox keys and explicit enablement flags are set.

- Supabase billing endpoint: https://abgkkvkcslezrmbqxbht.supabase.co/functions/v1/money-reboot-billing
- Signed Stripe webhook endpoint: https://abgkkvkcslezrmbqxbht.supabase.co/functions/v1/money-reboot-stripe-webhook
- The backend has checkout reservations, webhook signature verification and service-only entitlement writes.
- Test subscription rows are explicitly billing_mode=test. The real access-check function only honors billing_mode=live.
- Sandbox customer portal exists, but end-to-end customer flow is not verified.
- Operational instructions and unresolved steps: docs/STRIPE-TEST-CHECKOUT-SETUP.md

Do not follow the earlier uncompleted-items list as a current status report; use this section and the new handoff file.
