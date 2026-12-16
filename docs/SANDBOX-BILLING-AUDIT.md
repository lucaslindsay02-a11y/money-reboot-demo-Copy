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
