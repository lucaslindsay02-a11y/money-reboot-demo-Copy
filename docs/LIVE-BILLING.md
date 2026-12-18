# Money Reboot live billing

## Current status

Production billing is staged with sales off. No sandbox charge creates real access. The signed-in customer route is /app.html on https://mymoneyreboot.com. Beta testers continue to use /beta.html. Neither the waitlist nor sign-in creates consent to charge a customer. Eligible adults can [activate a free trial](FREE-TRIAL.md) without a card. A paid plan requires a separate checkout after free access ends. Test accounts remain isolated and require separate migration or a fresh customer identity.

The initial offer uses USD 6.99 per month for Basic and USD 11.99 per month for Plus, plus applicable taxes. Family Pack and plan changes are outside this release. Both base tiers unlock the workspace. Verify and deliver any separately advertised Plus features, replace preview-only language and approve final disclosures before selling. This service does not make a feature ready for sale by itself.

## Operator checklist before allowing sales

Keep MONEY_REBOOT_LIVE_SALES unset during setup. Never put API keys, signing secrets, hosted checkout links, or real customer data in source, browser configuration, documentation, chat or logs.

1. Confirm the live merchant in Stripe. Verify business activation, payments and payouts, customer support details, statement descriptor, privacy policy, cancellation and refund terms, and accepted terms URL. Confirm the selling jurisdictions, registration obligations and digital product classification with the merchant. Registration in one place does not establish tax collection everywhere. Stripe Tax may return zero where there is no applicable registration. Confirm preview calculations for each intended sales region. The automated gate requires the configured live US registration to be active for Texas state sales tax. Check the permit’s effective date independently. If registration is unnecessary, leave sales paused and review the tax configuration separately.
2. Check existing live products first. Use active, tax-exclusive, recurring USD monthly prices, licensed quantity one, no discount, trial or metered billing. Configure the reviewed Stripe Tax code on both live products. Confirm Stripe Tax settings are active. Verify the dedicated live customer portal allows updating payment methods and cancellation at period end, with plan switching disabled.
3. The service uses Stripe Node 23.3.0 and API version 2026-11-18.endive for payment evidence. Stripe sends 2026-09-30.endive snapshots for event routing. Verify the production webhook at https://abgkkvkcslezrmbqxbht.supabase.co/functions/v1/money-reboot-live-billing/webhook with the snapshot version and all event types from the exported events set in checkout.mjs. Use the exact endpoint and explicit event selection. A Stripe Connect destination is out of scope.
4. Configure the restricted live key through Supabase Edge Function secrets as MONEY_REBOOT_LIVE_STRIPE_KEY. Grant only the necessary account read, catalog read, tax settings and registrations read, webhook endpoint read, Checkout session read/write, billing portal configuration read and portal session create, subscription read, invoice and invoice payments read, charge and dispute read, and Radar early fraud warning read permissions. Store this endpoint's own signing secret as MONEY_REBOOT_LIVE_WEBHOOK_SECRET. Only the server should have these credentials.
5. The server reads non-secret identifiers from the singleton public.money_reboot_live_catalog row using a service-only read grant. An administrator provisions account_id, basic_product, basic_price, plus_product, plus_price, portal_id, endpoint_id and tax_code from verified live Stripe records. Verify the code for the actual business with the merchant. Set registration_id, tax_reviewed and terms_reviewed only after documented review. The worker caches this row for up to 60 seconds. The separate sales switch is required even after all checks are complete.
6. Verify the actual endpoint signature and permissions, exercise hosted sandbox checkout, renewal, payment recovery, cancellation, refunds and dispute handling, and confirm customer communications and production support. Use a real purchase only with separate authorization, never test cards in production. Confirm an operational customer can sign in, reach their own billing portal, and obtain the advertised benefits. Leave the switch off until launch approval and product readiness.
7. Use MONEY_REBOOT_LIVE_SALES only after review. Set it to `basic_only` to offer Basic alone or `enabled` for both verified offers. An unset or unknown value closes new sales. Basic-only mode blocks both new and resumed Plus checkout requests on the server. Existing members can still use the portal and receive billing updates. Switching modes cannot invalidate checkout links Stripe has already issued. The endpoint's GET only reports local configuration. Signed-in status and checkout independently verify Stripe settings. A return from Checkout does not grant access. Only a signed webhook with current matching payment evidence updates the membership through the server-only database operation.

## Checkout consent check

The [terms](https://mymoneyreboot.com/terms.html) and [privacy notice](https://mymoneyreboot.com/privacy.html) are public. Confirm the published version before marking terms reviewed. In [Stripe Public details](https://dashboard.stripe.com/settings/public), check both links separately in the sandbox and the live account. Confirm they open the approved pages without signing in. A preview notice is insufficient.

Exercise a sandbox subscription Checkout Session with the launch settings, including required billing address, automatic tax, flexible billing mode and `consent_collection.terms_of_service=required`. Stripe rejects creation if the account has no Terms of Service URL. Verify the checkbox and the linked document before paying with a test card, then verify `consent.terms_of_service=accepted` on the completed session. A successful payment in the legacy sandbox flow alone does not cover this check. Keep the production requirement in place during testing.

## Monitoring, recovery and rollback

- Watch Stripe delivery failures, live subscriptions, Supabase function errors and unmatched reservations. Redeliver a failed event after fixing the cause. If a session was paid and still appears pending, verify its binding and reconcile via event redelivery before attempting another checkout.
- Original attempts are idempotent for at most 23 hours after reservation. A missing session ID after that requires operator reconciliation. Never clear a reservation without confirming no charge or open checkout exists. A canceled subscription or expired session must match Stripe's current evidence before replacement.
- Cancellations scheduled at period end retain paid access through the earlier of cancellation or term end. Failed payments, full refunds, unresolved disputes, actionable fraud warnings and unsupported payment evidence prevent a new active grant. A partial refund preserves access when a captured balance remains. Incomplete provider responses are retried. Reconciliation uses version checks, exact attempt and session binding, and deduplicated receipts.
- To stop new sales, unset only MONEY_REBOOT_LIVE_SALES. Keep the webhook, credential configuration and customer portal active for existing subscribers. Separately reconcile already open Stripe sessions and outstanding payments. This switch does not cancel existing subscriptions, stop renewals, or expire checkout sessions already issued.
- The server-only checkout record prevents silently deleting the underlying user while billing is unresolved. Before account removal, end billing as authorized, verify terminal provider state and handle the ledger under the approved retention policy.
- Run `node --test tests/live_billing.test.mjs`, `deno run --no-lock tests/live_signature.deno.mjs` and the public browser suite. The rollback-only SQL regression is in supabase/tests/live_checkout.sql. These tests use fictional data and do not establish production readiness.

## Restricted key verification

Use an account-level restricted key for the Money Reboot server. Use the live account's API keys page and select custom permissions. Only Checkout Sessions and Customer Portal Sessions need write access. If Stripe groups portal configuration and sessions, use Customer Portal write. The remaining calls need read permissions.

| Stripe resource | Required access |
|---|---|
| Own account and customer portal configurations | Read |
| Prices, products, subscriptions, invoices | Read |
| Charges and refunds, payment disputes | Read |
| Tax settings, registrations, webhook endpoints | Read |

Keep other permissions off. The early fraud warning endpoint uses charge read and the invoice payments endpoint uses invoice read. Confirm against the [Stripe permission reference](https://docs.stripe.com/keys/permissions-reference) when editing a key. Never grant the app payout, transfer or refund write permissions.

An operator can run a read-only credential check while sales and webhook delivery are paused. Issue one ticket from the administrative SQL connection using `insert into public.money_reboot_key_check default values returning ticket`. Keep it private and immediately use it as the bearer authorization for a server-side POST to the live billing function's /verify-key path. Do not use a browser, query parameter or Stripe credential to authorize this request. The server consumes each ticket atomically. Access expires in two minutes. Delete any abandoned expired entries during maintenance.

The report identifies secret format and read checks. It contains no credentials or customer data. A merchant mismatch stops the check before any further API operations. Transaction-related lookups are limited to the first minute of 1970, before Stripe existed. The test cannot validate creation of Checkout or Portal sessions or verify the webhook signing secret against a real event. It never changes billing settings or sales access.
