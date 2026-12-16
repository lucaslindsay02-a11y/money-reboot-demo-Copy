# Money Reboot — Stripe Sandbox Billing Handoff

Status (December 14, 2026 UTC): Stripe sandbox checkout, signed webhooks, and test-only membership synchronization have been exercised successfully. Private sandbox secrets and enable flags were configured in the Supabase Dashboard. Live billing and production feature entitlements remain disabled.

## Original Stripe items (historical)

See [launch pricing migration](STRIPE-LAUNCH-PRICING.md) for the current test checkout amounts and compatibility rules.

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

## Recurring renewal test — passed in Stripe sandbox

- A separate sandbox **test clock** named **Money Reboot QA — Monthly Renewal** is attached to a synthetic Basic subscriber.
- The first $9.99 invoice is paid and the isolated subscription is active. No Supabase Auth ID is attached, so events from this test subscription cannot change a real membership.
- Initial test clock time: **December 14, 2026 at 05:18:36 UTC**; first renewal due **January 14, 2027 at 05:18:36 UTC**.
- User advanced the test clock twice. Stripe's latest `test_helpers.test_clock.ready` event confirms frozen time **January 14, 2027 at 17:25:00 UTC**, after the renewal was due.
- Stripe issued a *second* $9.99 invoice, `in_1UmRl03sMfEtaFyhvJdkLwyU`, with `billing_reason=subscription_cycle`, `status=paid`, and `amount_paid=999` cents. The isolated Basic subscription `sub_1UmRfB3sMfEtaFyhiHywUyDL` remained active and advanced its next period to **February 14, 2027 at 05:18:36 UTC**.
- Supabase webhook logs recorded HTTP 200 responses during the simulated renewal. Because the clock customer is not tied to a Money Reboot Auth user, the webhook intentionally did not create or update a membership for it. This validates Stripe-side recurring billing and delivery receipt, but **not** an authenticated customer's renewed entitlement after recurring billing.

## Failed-renewal test prepared (requires sandbox Dashboard card change)

- **Isolation:** Use only synthetic test-clock customer `cus_Vo3mreYEzOnzPV` and Basic subscription `sub_1UmRfB3sMfEtaFyhiHywUyDL`. This is not the account owner's actual Plus test subscription.
- The second invoice was paid at the last clock advance; the next renewal is scheduled for **February 14, 2027 at 05:18:36 UTC**.
- Cleared the subscription's explicit `default_payment_method` so it falls back to its customer's default card. The customer currently has a successful sandbox Visa default.
- **Manual Stripe sandbox setup needed:** In the customer record, add the attachable test card **4000 0000 0000 0341** and make it the default invoice payment method. This card attaches but declines when charged. The connected Stripe API does not currently expose the PaymentMethod attach operation, and legacy customer card tokens are disabled; do not bypass these restrictions by embedding Stripe secrets or creating a public temporary mutation endpoint.
- After the test card is confirmed as the customer's default, advance the same test clock to **February 14, 2027 at 05:25 UTC** (February 13, 11:25 PM Central). Verify the renewal invoice is open/unpaid, event `invoice.payment_failed` was generated, Stripe shows the expected subscription status, and the webhook receives the signed event. This customer has no Supabase user metadata, so it must not create or alter user entitlements.
- Restore the successful test card and retry the unpaid invoice if supported by the customer’s configuration, then verify `invoice.paid` and subscription recovery.
- The legitimate Plus sandbox membership remains active and unaffected.

## Security review

- Verified `money_reboot_apply_stripe_event` and `money_reboot_reserve_checkout` are callable only by the Supabase `service_role`; customer roles cannot write Stripe entitlement records.
- Verified `money_reboot_has_active_plan` uses authenticated user identity, server clock, active verified subscription status, and explicitly requires `billing_mode='live'`. Sandbox-only membership cannot activate production features.
- Supabase security check currently reports **Leaked Password Protection Disabled**. Enable this using the Supabase Auth password security settings before allowing general signups. See https://supabase.com/docs/guides/auth/password-security#password-strength-and-leaked-password-protection.
- No live Stripe checkout or live membership entitlement is enabled.
- Verified the Stripe test-mode customer portal configuration `bpc_1UmQQn3sMfEtaFyhU1v0KvOl`: invoice history, card/address/contact updates, and cancel-at-period-end are enabled; plan switching is disabled.
- Stripe created test-mode billing portal sessions for the owner's existing sandbox customer with the approved Money Reboot return URL. This verifies the Stripe portal endpoint and configuration but does **not** yet verify a logged-in browser's `Test billing portal` button and return navigation.
- **Launch blocker:** The portal business profile currently has `privacy_policy_url=null` and `terms_of_service_url=null`. Publish legally reviewed policies that reflect actual Money Reboot data handling and subscription terms, then configure both URLs before enabling production customer subscriptions.

## Still requiring end-to-end testing

- Verify email confirmation and test-user auth; never enter genuine personal financial data in the static beta.
- Complete further sandbox checkout coverage for failed authentication, unsigned/tampered webhooks, concurrent clicks, and payment-method recovery.
- Confirm Basic/Plus test membership never grants production features.
- Repeat clicks and concurrent checkouts; invalid auth, invalid HMAC, replayed events and cross-account IDs.
- **Still not verified end to end:** A *failed recurring renewal* followed by card-update/payment recovery on a Stripe test-clock customer, actual renewal of an authenticated customer's Plus/Basic entitlement, full-refund entitlement revocation on a signed-in test account, and the hosted billing portal's return flow. Stripe's clock-advance step is manual in the sandbox dashboard.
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

## December 16 — single-account Family Pack QA fence
Family Pack test checkout and mixed subscription webhook require the exact UUID configured privately as `MONEY_REBOOT_TEST_FAMILY_QA_USER_ID`. Missing/invalid/nonmatching account fails closed. Both existing Family checkout and webhook flags must be true for checkout; webhook processing for the approved QA account remains available when checkout is switched off, so an already-created test subscription can be reconciled through cancellation. Never publish the QA identity in code, and never enable live billing. This fence is for one test identity only, not production Family rollout.

## December 16 — hosted Family Pack and payment lifecycle QA
- Deployed allowlisted sandbox functions: Stripe webhook v19 and billing v20 from `4a0aad621961076350d6a136a4ae7680a9c6e0b4`. 25 targeted lifecycle tests passed, including rejection of absent/wrong QA allowlist and webhook continuation when new purchases are disabled.
- Reused the dedicated fictional QA Basic account. Stripe sandbox immediate cancellation was verified in Supabase as canceled/unverified, with Family eligibility false. The other two sandbox memberships were left active and unchanged.
- Temporarily enabled QA-account-only Family checkout; the hosted Stripe sandbox displayed Basic $6.99 and Family Pack $2.99, total $9.98 (tax $0 in sandbox). A declining test card returned a visible decline, with database access still canceled and Family false. Retrying the same checkout with a successful test card returned success. Stripe confirmed one paid 998-cent invoice with two quantity-one monthly items; Supabase confirmed Basic active/test/verified and Family true with exact same revision and paid period.
- Real sandbox refund lifecycle: 299-cent partial refund succeeded; webhook preserved Basic active and set Family eligibility false. Additional 699-cent refund succeeded; webhook set Basic inactive/unverified and Family false. Canceled the fully refunded synthetic subscription without final invoicing or proration and confirmed both entitlements revoked. No real charges, refunds or live access. No personal financial data was used.
- Disabled new Family checkout again and verified the Family checkbox absent, base test checkout available, and Plus tools locked. Left QA-only webhook reconciliation enabled for delayed test events (the allowlist remains limited to one fictional QA account). Final database summary: zero live memberships, zero eligible Family memberships, two active base test memberships; QA account A canceled. No real account was changed.
- Still required: hosted Plus + Family checkout and renewal, existing subscriber add-on change flow, actual dispute/fraud delivery, production-specific billing configuration, verified account email, tax/legal review. This is sandbox evidence only.
