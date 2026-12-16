# Sandbox billing lifecycle hardening — December 15, 2026

No real customer charges, live payments, tax registrations, subscription renewals, cancellations, or refunds are initiated by this change.

## Recovery and duplicate prevention

- Check the trusted membership/customer/subscription mapping and all Stripe subscriptions for that sandbox customer before creating a new Checkout. An active, trialing, paused, incomplete, past-due, or unpaid subscription is not a new purchase opportunity. Unknown, mismatched, and incomplete Stripe evidence also blocks new checkout.
- Show the authenticated billing portal for eligible existing accounts even when the paid-entitlement status is inactive. Payment recovery prompts the user to update their payment details rather than to purchase again. Only a verified terminal subscription may be replaced; a stale local active membership must synchronize first.
- Never overwrite a prior completed Checkout reservation when its membership webhook is still pending. Expired abandoned Checkout can be retried after Stripe confirms expiry. Legacy pricing protections are unchanged.
- Fail closed when the billing server and browser disagree on what actions are permitted.

## Entitlement evidence and risk

- A current subscription term must match an actual full-period non-prorated invoice line: customer, subscription, item, price, quantity, amount, currency, and exact start/end. Paid invoices from previous terms, unrelated invoices, unpaid invoices and out-of-band payment do not grant access.
- Retrieve the allocated invoice payment and captured, paid charge for the same Stripe customer and PaymentIntent. Check the current charge's disputes and Radar early fraud warnings. Unresolved/lost disputes or actionable warnings hold sandbox access pending review; a won dispute/closed inquiry or clean subsequent payment may recover access.
- Full refunds revoke current-term sandbox access; partial refunds preserve it as long as a paid allocation remains and there are no blocking risk signals. This is a provisional business policy for the sandbox, not legal advice.
- Risk events use invoice/payment relationships, not customer email. Earlier-term refunds or disputes reconcile against the latest term, not an automatic permanent ban. Ambiguous or incomplete evidence produces a retry rather than overwriting membership state.
- Added event handling for dispute creation/update/closure, early fraud warning creation/update and checkout asynchronous payment failure. Actual dashboard event subscriptions must be verified after deployment.
- The server continues to verify raw webhook signatures; the database still permits only service-role updates to existing test memberships, never production access.

## Verification

79 local Node tests passed, including 10 new lifecycle/recovery tests using a signed synthetic webhook and mocked Stripe/Supabase responses; no real data or charge was used. Read-only Stripe API checks confirmed the shape and amounts of a previously existing fictional test-clock renewal invoice, invoice payment, captured charge, and complete dispute/warning lists. These tests are not a real authenticated browser checkout or an actual failed renewal, dispute, or refund against a linked test account.

Production blockers remain: authenticated payment and renewal recovery tests; reviewed handling of concurrent/reordered events and ownership transitions; production authorization and secure Academy progress; legally confirmed tax setup (sandbox previews returned not_collecting); real customer terms and privacy review. No production Stripe access is enabled.

## Verified rollout

- Code release `51d711ba453e54ed897f714ef73e5e474b5b39f1`; all three GitHub Actions workflows completed successfully, including browser QA.
- Both Supabase functions deployed as version 16 and their downloaded sources match the release; webhook GET returned test/ready; unsigned webhook returned 400; unauthenticated billing request returned 401.
- Stripe sandbox webhook endpoint verified enabled with all original events plus the six added asynchronous payment and risk events. The signing secret and URL were not changed.
- Render deployment `dep-dcgvp2utlv9c73ffm790` is live; public index and recovery JS were retrieved and byte-compared to the release source.
- Existing subscriptions, charges, tax registrations and customer accounts were left untouched. A real authenticated sandbox checkout/renewal/refund/dispute lifecycle is still required before any live billing activation.

## Account-bound hosted billing UI hardening

The browser now associates every status, checkout and portal request with the account ID verified for that request's access token. It verifies the currently active session again before dispatch and after the response, rejects a mismatch, and invalidates all controls/requests immediately on sign-out, account change, or browser history restoration. A late checkout URL cannot redirect a newly signed-in account. Checkout and portal URLs must use their respective HTTPS Stripe hosts; credentials, alternate hosts, and wrong-host responses are rejected. These browser guards supplement the existing server-side identity and ownership checks; they do not replace them.

Six new mocked browser-contract tests cover successful sandbox navigation, sign-out during checkout, old status/portal responses after account switches, silent switches before dispatch, switches during token verification, malformed token-owner evidence and untrusted or wrong-host redirects. All 94 Node tests pass. The Supabase Dashboard requires authentication before we can create a new explicitly confirmed synthetic test account; do not alter Auth confirmation settings or insert rows directly into auth.users to bypass it. The full authenticated hosted checkout, email delivery, and renewal lifecycle remain release gates. No live charge or production feature authorization is enabled.

## Ambiguous checkout reservation safety

The test billing handler now refuses to replace an expired reservation whose Stripe session ID was never recorded. A lost response, interrupted worker, or failed final database write is not proof that no checkout exists. Such accounts require operator reconciliation; checkout status reports review required. Only a confirmed pre-Stripe failure explicitly releases a hold. Every finalization or release is conditional on the exact reservation creation timestamp and absent session ID, and a new checkout URL is returned only after exactly one matching reservation is confirmed saved. Checkout expiry is bounded by the original database hold and never extends it.

For sandbox support review, verify the entire Stripe Checkout/subscription history for the matching test account, confirm that no session remains open and no unmatched subscription exists, and only then explicitly release the exact unresolved reservation. Do not automatically clear these holds, delete billing history, or infer Stripe state from a customer's email. No live billing is enabled, and real signed-session sandbox checkout remains an acceptance gate.

## Concurrent sandbox webhook reconciliation

A signed event first identifies the subscription's adult account, reads the exact membership timestamp (including microseconds), then retrieves the current subscription and payment-risk evidence. The service-role RPC serializes writes per account, checks the expected timestamp, and advances that timestamp monotonically. A stale write raises a retryable error before consuming the event ledger entry; duplicate deliveries remain idempotent. A delayed event for the same subscription can reconcile current evidence without decreasing the event timestamp watermark. Wrong-customer, inactive replacement-subscription, and live-mode writes are denied. This prevents an older in-flight evidence snapshot overwriting a newer database write; it does not make Stripe and the database a single atomic system.

**Deployment:** disposable PostgreSQL verification succeeded; the CAS RPC was applied in migration 20261216174143, the matching webhook deployed as version 17 (downloaded source matched), and the legacy mutation route was retired in migration 20261216174208. The deployed health endpoint returned test/ready, and unsigned requests returned HTTP 400. Runtime privilege checks confirmed service-role-only CAS access and disabled legacy writes. The security advisor found no new warnings. A full signed-session lifecycle and overlapping/reordered real sandbox deliveries remain pending. Do not enable real billing. For replacement subscriptions, independently verify the checkout-to-subscription association before granting access; this sandbox change retains the existing same-customer replacement policy for a paid active replacement.

## December 16 — billing identity and Family Pack payment proof
- Sandbox billing status, checkout, and portal now require a server-verified, email-confirmed authenticated non-anonymous account before reading membership or calling Stripe. The browser also checks the exact verified access token immediately before dispatch and before any redirect. A same-account token change fails closed; retrying uses existing reservation safeguards.
- Staged Family Pack payment evidence contract verifies complete, correctly scoped current invoice allocations, captured sandbox card payments, refunds, disputes and actionable fraud warnings independently of the base access decision. Full refunds and incomplete or mismatched risk evidence deny both. A partial refund withholds Family Pack without changing the existing sandbox base partial-refund policy. No Family checkout, entitlement, child profile or live payment is enabled by this contract.
- Before enabling the Family checkout, wire two-item subscription reconciliation into the trusted webhook and atomically persist base and Family test states; define paid renewal/cancellation and subscription update rules, test new-account checkout and parent-only gating, and complete privacy review. Existing test Basic and Plus users must not be charged twice.
- Staged disposable schema `docs/staging/family-pack-sandbox-state.sql` adds a service-only sandbox Family state and atomic wrapper of the existing compare-and-swap event RPC. Base and Family update together; a duplicate/stale event or legacy base revision invalidates the associated Family state. It has no client-readable table, no live-access RPC, and is intentionally not applied to the hosted project until the webhook integration and rollout are reviewed. CI runs the synthetic PostgreSQL regression.
- The staged checkout/UI/webhook integration now supports optional Family Pack for an eligible new sandbox subscription only. It requires BOTH explicit server flags, `MONEY_REBOOT_TEST_FAMILY_ENABLED=true` and `MONEY_REBOOT_TEST_FAMILY_WEBHOOK_ENABLED=true`, and the service-only state RPC. Checkout verifies the exact $2.99 price and two-item cart; reservation reuse refuses mismatched carts and existing subscribers must use the billing portal. The webhook verifies the same invoice/payment scope, both recurring items, and calls the atomic test state RPC only when the webhook flag is enabled. Disabling checkout alone does not stop reconciliation of existing test add-ons. The flags remain off; no hosted schema changes or Family Pack purchase occurred. Existing subscribers' add-on changes at renewal remain a separate implementation.

- Hosted sandbox migration `20261216191529_add_sandbox_family_pack_state.sql` was installed after the disposable database regression passed. It has zero Family rows, RLS enabled, no direct anon/authenticated reads or RPC execution, and neither existing QA account has Family eligibility. Checkout and webhook feature flags remain off; no paid access or live mode was activated.

## December 16 — safe early release of completed checkout holds
Once the sandbox customer subscription listing proves the local linked subscription is terminal and the local membership is canceled, checkout may release the exact completed session's unexpired reservation early. The historical Stripe session must be test mode, completed, and bound to the same user, customer, and subscription. The CAS PATCH matches the exact session ID, creation timestamp, and prior expiry and preserves the historical session ID; the existing database reserve RPC still exclusively claims a fresh checkout. Open, unknown, mismatched, and concurrent reservations remain protected. No manual hold reset or live-mode modification is permitted.
