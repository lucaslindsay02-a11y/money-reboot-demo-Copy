# Money Reboot — Stripe Sandbox Billing Handoff

Status: back-end API and webhook deployed, but TEST checkout remains intentionally disabled until private test-mode secrets are added. No real charges are possible through the current integration.

## Verified Stripe items

| Tier | Product ID | Price ID | Recurring USD |
| --- | --- | --- | --- |
| Basic | prod_Vo2U1aGj90k1xI | price_1UmQP33sMfEtaFyh6JNMRyit | $9.99/month |
| Plus | prod_Vo2Uhu5OBQC4xJ | price_1UmQP53sMfEtaFyhzLfYkktb | $14.99/month |

- Both sandbox prices have tax_behavior=exclusive and are not live prices.
- The provisional Stripe category is personal-use SaaS, txcd_10103000. This is not a Texas legal ruling.
- Stripe Tax settings are active, but there are no tax registrations; do not register Texas in Stripe before the merchant has an applicable legal registration.
- Sandbox customer portal configuration: bpc_1UmQQn3sMfEtaFyhU1v0KvOl. Invoice history, payment-method/contact updates, and cancel at period end are enabled. Plan switching is deliberately disabled.

## Supabase endpoints

- Billing API: https://abgkkvkcslezrmbqxbht.supabase.co/functions/v1/money-reboot-billing
- Webhook: https://abgkkvkcslezrmbqxbht.supabase.co/functions/v1/money-reboot-stripe-webhook

The billing API independently verifies signed-in Supabase user identities and requires a confirmed account email before test checkout. It validates each Stripe test price by retrieving its properties directly from Stripe, reserves one checkout per user, and generates Stripe-hosted Checkout sessions. The webhook validates exact raw HMAC signatures and queries current Stripe subscription/invoice state before attempting any entitlement change.

All database mutations are service-role-only. Stripe events use a unique event ledger and an atomic, timestamp-ordered database operation. Test-only memberships have billing_mode=test; production paid-access queries require billing_mode=live and therefore never treat a test charge as paid access.

## Missing private configuration (owner must complete in dashboards)

1. In Money Reboot's Stripe sandbox, obtain the TEST secret key beginning sk_test_. Never share it through chat, a repository, or frontend JavaScript.
2. Create a Stripe sandbox webhook destination at the exact webhook URL above for these events: checkout.session.completed, checkout.session.async_payment_succeeded, customer.subscription.created, customer.subscription.updated, customer.subscription.deleted, customer.subscription.paused, customer.subscription.resumed, invoice.paid, invoice.payment_failed, invoice.voided, invoice.marked_uncollectible, and charge.refunded.
3. Copy the endpoint-specific signing secret beginning whsec_.
4. Open the Supabase Dashboard for project abgkkvkcslezrmbqxbht. Under Edge Functions secrets, save MONEY_REBOOT_STRIPE_TEST_KEY as the Stripe test key and MONEY_REBOOT_STRIPE_TEST_WEBHOOK_SECRET as the webhook signing secret. Do not publish either.
5. When both secrets exist and have been verified, explicitly set MONEY_REBOOT_TEST_CHECKOUT_ENABLED=true and MONEY_REBOOT_TEST_WEBHOOK_ENABLED=true in Supabase secrets. Until these flags are set, test checkout and webhook processing fail closed.
6. Leave real/live Stripe billing disabled. Any future live connection needs separately reviewed logic, new prices, legal business setup, tax decision and applicable registrations.

The Supabase function gateway has verify_jwt=false for both functions by design. The billing function manually verifies user JWTs against Supabase Auth, and the webhook function verifies Stripe's signed raw payload. Do not remove those application checks.

## Still requiring end-to-end testing

- Verify email confirmation and test-user auth; never enter genuine personal financial data in the static beta.
- Complete a Stripe test-card checkout, follow the actual webhook delivery and verify TEST membership status.
- Confirm Basic/Plus test membership never grants production features.
- Repeat clicks and concurrent checkouts; invalid auth, invalid HMAC, replayed events and cross-account IDs.
- Failed payments, retries, refunds, cancellations, stale events, and portal return.
- Full production privacy, customer data security, account deletion, recovery and legal/tax review.

## Files

- billing/stripe_sandbox_catalog.mjs
- billing/stripe_beta_ui.js and billing/stripe_beta_ui.css
- billing/stripe_contract.mjs
- supabase/functions/money-reboot-billing/index.js
- supabase/functions/money-reboot-stripe-webhook/index.js
- supabase/migrations/20261214040000_secure_stripe_sandbox_billing.sql and subsequent Stripe safety migrations
- tests/stripe_contract.mjs

This repository is public. No secret or customer payment data belongs in it.
