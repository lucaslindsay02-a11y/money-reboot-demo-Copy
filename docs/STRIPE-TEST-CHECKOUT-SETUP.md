# Money Reboot — Stripe Sandbox Billing Handoff

Status (December 14, 2026 UTC): Stripe sandbox checkout, signed webhooks, and test-only membership synchronization have been exercised successfully. Private sandbox secrets and enable flags were configured in the Supabase Dashboard. Live billing and production feature entitlements remain disabled.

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

## Private configuration (sandbox setup completed; keep credentials confidential)

1. In Money Reboot's Stripe sandbox, obtain the TEST secret key beginning sk_test_. Never share it through chat, a repository, or frontend JavaScript.
2. COMPLETED: Created and enabled Stripe sandbox webhook destination named Money Reboot Sandbox Subscriptions (ID we_1UmQht3sMfEtaFyhFfLMDQGU) targeting the exact webhook URL above and subscribed to the listed payment/subscription events. Do not create a duplicate destination; open this existing destination in the sandbox Stripe Dashboard to reveal its endpoint signing secret.
3. Copy the endpoint-specific signing secret beginning whsec_.
4. Open the Supabase Dashboard for project abgkkvkcslezrmbqxbht. Under Edge Functions secrets, save MONEY_REBOOT_STRIPE_TEST_KEY as the Stripe test key and MONEY_REBOOT_STRIPE_TEST_WEBHOOK_SECRET as the webhook signing secret. Do not publish either.
5. Both MONEY_REBOOT_TEST_CHECKOUT_ENABLED=true and MONEY_REBOOT_TEST_WEBHOOK_ENABLED=true were added; a signed Stripe checkout and subsequent webhook events were processed successfully. Do not weaken the fail-closed checks if these are later unset.
6. Leave real/live Stripe billing disabled. Any future live connection needs separately reviewed logic, new prices, legal business setup, tax decision and applicable registrations.

The Supabase function gateway has verify_jwt=false for both functions by design. The billing function manually verifies user JWTs against Supabase Auth, and the webhook function verifies Stripe's signed raw payload. Do not remove those application checks.

## Verified sandbox tests

- **Plus checkout:** A $14.99/month Stripe TEST checkout completed with an active subscription. The Supabase signed webhook updated a membership to active in `billing_mode=test`. No real payment was made.
- **Basic card success:** A separate, synthetic Stripe TEST customer paid $9.99 on a new Basic subscription; invoice marked paid. This test customer is not linked to any actual app account.
- **Payment decline:** A separate, synthetic customer with Stripe's attachable declining test card produced a $9.99 unpaid invoice and `invoice.payment_failed`. No app entitlement was created.
- **Cancellation scheduling and reversal:** The existing sandbox Plus subscription was scheduled to end at period close, then restored to automatic renewal. It remained active throughout.
- **Refund:** The synthetic Basic test charge was fully refunded in Stripe. Modern Charge objects omit the old invoice reference; the webhook resolves the invoice through the PaymentIntent and invoice-payment mapping.
- **Refund-proof entitlement reconciliation:** The signed webhook now checks the current invoice's charges for full refunds on every processed subscription event, preventing a later subscription event from re-activating an entirely refunded latest invoice. A fresh Plus metadata event verified the deployed code still preserves the valid active test membership.
- **Database transition tests:** Isolated SQL tests validated past_due, successful extension on renewal, cancellation, expired-membership rejection, duplicate-event deduplication, and stale-event ordering. Synthetic transitions were rolled back.
- Both synthetic QA subscriptions were closed/expired in Stripe test mode; the original Plus sandbox subscription remains active. No live customer charges and no personal finance data were used.

## Ready-to-advance recurring renewal fixture

- A separate sandbox **test clock** named **Money Reboot QA — Monthly Renewal** is attached to a synthetic Basic subscriber.
- The first $9.99 invoice is paid and the isolated subscription is active. No Supabase Auth ID is attached, so events from this test subscription cannot change a real membership.
- Frozen clock date: **December 14, 2026 at 05:18:36 UTC**. Next renewal: **January 14, 2027 at 05:18:36 UTC** (January 13, 11:18 PM Central).
- The connected Stripe tool can create and read these sandbox resources but cannot advance a test clock. To complete the genuine renewal test, open the **Stripe sandbox → Billing → Subscriptions → Test clocks**, select **Money Reboot QA — Monthly Renewal**, and advance to a few minutes after January 14, 2027, 05:18:36 UTC. Then verify Stripe issues a second $9.99 paid invoice and the webhook records receipt. Do not advance a clock attached to a real customer.
- This currently verifies Stripe-side renewal and signed webhook delivery, not payment access for another Supabase test user. The full authenticated user and renewal access path still requires an isolated test login.

## Still requiring end-to-end testing

- Verify email confirmation and test-user auth; never enter genuine personal financial data in the static beta.
- Complete further sandbox checkout coverage for failed authentication, unsigned/tampered webhooks, concurrent clicks, and payment-method recovery.
- Confirm Basic/Plus test membership never grants production features.
- Repeat clicks and concurrent checkouts; invalid auth, invalid HMAC, replayed events and cross-account IDs.
- **Not yet verified end to end:** Actual recurring invoice renewal, a *failed renewal* followed by payment recovery using a Stripe test-clock customer, full-refund entitlement revocation on a real isolated signed-in test account, and the hosted billing portal's return flow. The Stripe connector currently supports creating a test clock but not advancing it; clock advancement can be performed manually in the sandbox dashboard.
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
