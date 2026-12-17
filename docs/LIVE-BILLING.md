# Money Reboot live billing

## Current status

Production billing is staged with sales off. No sandbox charge creates real access. The signed-in customer route is /app.html on https://mymoneyreboot.com. Beta testers continue to use /beta.html. Neither the waitlist nor sign-in creates consent to charge a customer. Initial sales are for verified invited accounts only. Test accounts remain isolated and require separate migration or a fresh customer identity.

The initial offer uses USD 6.99 per month for Basic and USD 11.99 per month for Plus, plus applicable taxes. Family Pack and plan changes are outside this release. Both base tiers unlock the workspace. Verify and deliver any separately advertised Plus features, replace preview-only language and approve final disclosures before selling. This service does not make a feature ready for sale by itself.

## Operator checklist before allowing sales

Keep MONEY_REBOOT_LIVE_SALES unset during setup. Never put API keys, signing secrets, hosted checkout links, or real customer data in source, browser configuration, documentation, chat or logs.

1. Confirm the live merchant in Stripe. Verify business activation, payments and payouts, customer support details, statement descriptor, privacy policy, cancellation and refund terms, and accepted terms URL. Confirm the selling jurisdictions, registration obligations and digital product classification with the merchant. Registration in one place does not establish tax collection everywhere. Stripe Tax may return zero where there is no applicable registration. Confirm preview calculations for each intended sales region. The automated gate checks one configured active registration. If registration is unnecessary, leave sales paused and review the tax configuration separately.
2. Check existing live products first. Use active, tax-exclusive, recurring USD monthly prices, licensed quantity one, no discount, trial or metered billing. Configure the reviewed Stripe Tax code on both live products. Confirm Stripe Tax settings are active. Verify the dedicated live customer portal allows updating payment methods and cancellation at period end, with plan switching disabled.
3. The service uses Stripe Node 23.3.0 and snapshot API version 2026-11-18.endive. Register this account's production webhook at https://abgkkvkcslezrmbqxbht.supabase.co/functions/v1/money-reboot-live-billing/webhook with that version and all event types from the exported events set in checkout.mjs. Use the exact endpoint and explicit event selection. A Stripe Connect destination is out of scope.
4. Configure the restricted live key through Supabase Edge Function secrets as MONEY_REBOOT_LIVE_STRIPE_KEY. Grant only the necessary account read, catalog read, tax settings and registrations read, webhook endpoint read, Checkout session read/write, billing portal configuration read and portal session create, subscription read, invoice and invoice payments read, charge and dispute read, and Radar early fraud warning read permissions. Store this endpoint's own signing secret as MONEY_REBOOT_LIVE_WEBHOOK_SECRET. Only the server should have these credentials.
5. Configure MONEY_REBOOT_LIVE_CONFIG as JSON in the same vault. Set the review fields only after completing the respective checks. Use actual identifiers in place of the example placeholders.

```json
{
  "account": "acct_REPLACE",
  "portal": "bpc_REPLACE",
  "endpoint": "we_REPLACE",
  "basic": {"price": "price_REPLACE", "product": "prod_REPLACE"},
  "plus": {"price": "price_REPLACE", "product": "prod_REPLACE"},
  "registration": "taxreg_REPLACE",
  "taxCode": "txcd_REPLACE",
  "taxReviewed": false,
  "termsReviewed": false
}
```

6. Verify the actual endpoint signature and permissions, exercise hosted sandbox checkout, renewal, payment recovery, cancellation, refunds and dispute handling, and confirm customer communications and production support. Use a real purchase only with separate authorization, never test cards in production. Confirm an operational customer can sign in, reach their own billing portal, and obtain the advertised benefits. Leave the switch off until launch approval and product readiness.
7. The final switch is MONEY_REBOOT_LIVE_SALES set to enabled. The endpoint's GET only reports local configuration. Signed-in status and checkout independently verify Stripe settings. A return from Checkout does not grant access. Only a signed webhook with current matching payment evidence updates the membership through the server-only database operation.

## Monitoring, recovery and rollback

- Watch Stripe delivery failures, live subscriptions, Supabase function errors and unmatched reservations. Redeliver a failed event after fixing the cause. If a session was paid and still appears pending, verify its binding and reconcile via event redelivery before attempting another checkout.
- Original attempts are idempotent for at most 23 hours after reservation. A missing session ID after that requires operator reconciliation. Never clear a reservation without confirming no charge or open checkout exists. A canceled subscription or expired session must match Stripe's current evidence before replacement.
- Cancellations scheduled at period end retain paid access through the earlier of cancellation or term end. Failed payments, full refunds, unresolved disputes, actionable fraud warnings and unsupported payment evidence prevent a new active grant. A partial refund preserves access when a captured balance remains. Incomplete provider responses are retried. Reconciliation uses version checks, exact attempt and session binding, and deduplicated receipts.
- To stop new sales, unset only MONEY_REBOOT_LIVE_SALES. Keep the webhook, credential configuration and customer portal active for existing subscribers. Separately reconcile already open Stripe sessions and outstanding payments. This switch does not cancel existing subscriptions, stop renewals, or expire checkout sessions already issued.
- The server-only checkout record prevents silently deleting the underlying user while billing is unresolved. Before account removal, end billing as authorized, verify terminal provider state and handle the ledger under the approved retention policy.
- Run `node --test tests/live_billing.test.mjs`, `deno run --no-lock tests/live_signature.deno.mjs` and the public browser suite. The rollback-only SQL regression is in supabase/tests/live_checkout.sql. These tests use fictional data and do not establish production readiness.
