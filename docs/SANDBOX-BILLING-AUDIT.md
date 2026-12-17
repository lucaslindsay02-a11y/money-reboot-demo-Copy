# Money Reboot sandbox billing audit

Read-only operations tool, added December 16, 2026. It does not charge, refund, cancel, repair or grant access. The report is aggregate-only; never treat it as authorization evidence or as a statement of real revenue.

## Run from authorized private tools

1. In the dedicated **Money Reboot sandbox**, retrieve all subscriptions with GET /v1/subscriptions, `status=all`, `expand[]=data.latest_invoice` and `limit=100`. Follow all pages and combine their data; only set `has_more:false` when no page remains. Stripe's default list omits canceled subscriptions and ordinary listings can omit test-clock subscriptions. Look up any missing linked test-clock subscription explicitly before drawing conclusions.
2. Run [sandbox-billing-audit.sql](staging/sandbox-billing-audit.sql) in the authorized Supabase project's SQL tool. It is a single read-only statement; it reads only billing linkage, not financial records, emails or tokens. Extract the returned `db` object. Use both snapshots close together.
3. Pipe a private JSON stream containing `{"stripe":{"data":[...],"has_more":false},"db":{...}}` to `node scripts/audit-sandbox-billing.mjs`. Do not commit source data, write it to public logs, post raw results, or expose credentials. The script makes no network calls and prints only aggregate counts. Exit 0: no summary discrepancies; 2: review required; 1: incomplete or invalid snapshot. The code runs in the normal CI test workflow using synthetic fixtures.
4. If findings are nonzero, recheck after recent webhooks settle and inspect the exact Stripe subscription, invoice and relevant webhook delivery privately. Route the discrepancy to the owner for review. Do not automatically re-charge, cancel, grant access, reset reservations or replay an unrelated event. Escalate any genuine production-membership row in a sandbox project. An unresolved null-session reservation may mean Stripe created a session despite an ambiguous response; never clear it solely because its database expiry passed.

## What this checks

Subscription/customer/owner binding; price catalog and item quantity; local active state and timestamp vs. current paid invoice summary; missing or duplicate links; scheduled cancellations; legacy sandbox prices; stale or inconsistent Family eligibility; checkout reservation anomalies; unexpected live memberships. The report is a diagnostic, not a reconciliation write path.

## Limits

The tool does not evaluate captured payments, refunds, disputes or early fraud warnings; the webhook's verified payment path is the authority. It is not a production-mode audit and does not establish real revenue. A zero finding report is only a point-in-time summary (not a complete subscription lifecycle QA pass). It does not schedule or alert automatically; a future trusted operator or scheduled workflow may run it with approved least-privilege access and no customer data in logs.

## Recorded sandbox run

December 16, 2026 at 19:27 UTC: three linked active sandbox subscriptions matched the database, one scheduled cancellation and one legacy price were detected. One inactive unlinked sandbox fixture ignored. One open reservation, two expired reservations with known session IDs, zero expired ambiguous no-session reservations. Zero Family eligibility rows and zero live memberships. All aggregate discrepancy counters were zero. 14 local synthetic tests passed. No real charges or writes.


## Bidirectional Family entitlement reconciliation

The audit now detects not only an eligible local Family row lacking matching Stripe payment evidence, but also a matching active base subscription with a paid Family item that has no valid local eligibility row. A false or stale local flag is not accepted. An add-on with a mismatched billing period or insufficient paid-invoice total is flagged for review rather than assumed paid. Duplicate Family-state records are also flagged. The diagnostic remains read-only: no entitlement is granted and no subscription is modified.

### December 16, 2026, 8:30 PM Central — provider/database point-in-time verification

Read-only, independently retrieved Stripe Sandbox subscriptions (all pages) and Supabase billing rows. Six provider subscriptions, three active linked test memberships; all three matched owner/customer/subscription bindings, plan, current paid invoice summary, and period end. One eligible Family entitlement matched the paid monthly add-on and base period; no missing or invalid Family eligibility, duplicate active subscriptions, unlinked active subscriptions, or live memberships. The two designated fictional QA fixtures have separate active test memberships (Plus + Family Pack and Plus only); their database eligibility matches the provider, and each latest stored webhook timestamp matches its event ledger. No accounts, invoices, subscriptions, financial documents or entitlements were changed.

This snapshot comparison is **not** a signed-in customer-session test and does not replace payment capture/risk evidence or future renewal checks. Existing QA documents were preserved. Local regression cases for the bidirectional audit passed (19 tests).

### Existing paid QA account session checks

Run `python tests/signed_beta_api.py --read-only-paid` interactively with the two approved fictional account credentials, entering Plus + Family as A and Plus only as B. This path leaves their existing documents untouched; it queries only document row ownership/revision metadata and membership status, not document payloads. It verifies owner-only access, the authenticated billing status and pricing, Family distinction, duplicate checkout prevention, and anonymous access rejection. Each local QA session is revoked at the end; the test checks revocation with session-gate, document, and billing requests. No checkout, portal, sensitive payload, or account mutation is attempted. The original empty-account synthetic-write mode remains explicitly opt-in. The seven local mock cases are not hosted sign-in proof.
