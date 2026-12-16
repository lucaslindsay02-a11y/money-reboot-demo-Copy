# Production release acceptance gate

Recorded December 15, 2026. Public preview only; do not enable live payments or invite real financial data until all gates pass. This checklist is an acceptance specification, not evidence that tests have run.

## Verified evidence
- Preview release be8970c6645cb9be49bc8dec6aa22030add0883a: Family Pack billing contract, Academy progress contract, and CI/manual QA workflows reported success.
- Pricing evidence: see STRIPE-LAUNCH-PRICING.md. Basic $6.99, Plus $11.99, Family add-on $2.99 monthly before applicable tax. Sandbox previews do not establish live tax compliance.
- Render reported preview release live. Automated workflow success does not establish authenticated production readiness.

## Required acceptance tests
| Gate | Test and required result | Status |
|---|---|---|
| Email | Configure verified sender and HTTPS callback; external authorized tester receives signup and recovery links; expired links fail safely | Pending |
| Identity | Confirm email, log in/out, refresh, reset password; verify session changes clear account-specific UI | Partial: two manually confirmed accounts logged in/out and refreshed successfully; real email delivery and reset still pending |
| Isolation | Two authorized test accounts with synthetic records; A cannot read, mutate or delete B's data via UI or direct API; unauthenticated requests denied | Partial: transactional RLS checks and separate signed-in browser plans passed; direct cross-owner API attack tests with genuine signed JWTs still pending |
| Data lifecycle | Explicit migration consent, export only own records, deletion and retention policy verified; no demo data silently migrated | Partial: live private plan save/reload, backup download/restore, and reversible closure requests passed; final erasure/retention pending |
| Billing | Authenticated sandbox checkout at each current price; success, cancel, failed payment, duplicate click, retry, webhook replay, cancellation and entitlement revocation | Partial: $6.99 Basic and $11.99 Plus live sandbox flows passed; Plus portal scheduled cancellation; remaining edge cases, Family add-on and true live entitlement revocation pending |
| Academy | Parent authorization and age-appropriate privacy review; sequential progression enforced server-side; family entitlement cannot be bypassed | Pending |
| Privacy | Review customer terms, privacy disclosures, child-data handling, support contact, retention and incident response | Pending |
| Tax | Confirm merchant registration obligations and product classification; verify live tax setup before charges | Pending |
| Accessibility | Keyboard navigation, focus, screen reader labels, mobile viewport and contrast; no blocked core flows | Pending |
| Operations | Verify backup/restore, error monitoring without financial data leakage, rollback and support procedures | Partial: live backup round-trip passed; monitoring, recovery and support processes remain |

## Release order
1. Keep public preview fictional-data-only while configuring identity and private beta.
2. Execute authorized synthetic-data tests; record commit, environment, date, expected and actual results for each gate.
3. Resolve failures; repeat affected tests. Never use real customer financial records in test fixtures.
4. Obtain owner approval for production activation and any paid marketing spend.
5. Enable production only after all required gates pass; verify live configuration without unauthorized charges.

Stop rollout if identity, data isolation, payment amount, entitlement, tax, or privacy checks fail. Keep test and production credentials separate. Never publish secrets or disable email verification to bypass sender setup.

## December 16 security verification
- Read-only database check passed against beta project: owner-visible document count matches expectation; simulated unrelated authenticated identity sees zero documents or memberships; anonymous reads and client billing-table access denied by privileges; owner reassignment and membership writes denied by privileges. See tests/database_isolation_readonly.sql. No actual payloads were read, no accounts created and no writes performed. Simulated JWT claims are not a signed-session API test.
- Supabase security advisor: no high-severity findings returned; two informational no-policy findings are intentional service-only billing tables. Leaked-password protection is disabled; review available Auth plan/settings and enable before production where supported. No settings were changed.
- Hosted preview manually checked: Log In, Create Account with password confirmation, and Forgot Password showing email-only reset screen. No account created, email sent, or password changed. Supabase dashboard sign-in required to review sender and password configuration.
- FAQ commit 63a914442af5b24ca4be0b93c8850582a8d48f6b: all three push workflows succeeded. At time of audit Render was still serving previous preview release.

## December 16 — priority release recheck
- Render deployment `dep-dchc9jetlv9c738mn4ng` reached live at preview revision `fdcdeb65f4cc1a56b772800e23977a6cb6b519c2`; all three GitHub workflows for that revision passed. HTTP checks confirmed both app and welcome page reachable and the latter displayed the three approved monthly prices.
- Ran `supabase/tests/transactional_isolation.sql` with two newly generated, synthetic UUIDs and rolled back all fixture writes. Passed owner CRUD, unrelated-account read/update/delete denial, forged insert rejection, anonymous denial, required collections constraint, and stale revision rejection. The test no longer reads existing user IDs or requires an empty document table. Simulated database claims are not actual signed JWT/API sessions. Existing table counts remained one document, one membership, one auth user after rollback.
- Transactional entitlement matrix passed: test subscriptions cannot grant live access; valid Basic and Plus access, inactive/expired status denial, cross-account membership read isolation, anonymous RPC denial and client tamper denial. All synthetic writes rolled back.
- Supabase database healthy and RLS enabled on all four public tables; security, performance, and health advisor checks completed with one warning (leaked-password protection disabled).
- Stripe sandbox active launch prices verified at 699, 1199 and 299 USD cents per month. Historical 999/1499-cent prices remain active for legacy subscriptions; new checkout source uses only launch base prices. Webhook readiness returned test/ready, unsigned POST returned 400, and billing from absent origin was rejected (403). No real payments or subscriptions were created.
- Remaining release blockers: verified SMTP and signup/recovery lifecycle, actual signed-session API isolation, full authenticated sandbox payment lifecycle, Academy server-side storage/parent entitlement integration, privacy/legal/registration review, and backup/restore. Keep public preview fictional-data-only.

## December 16 — authenticated preview acceptance evidence
- Render preview revision `62a70a3f7484b00896dcd2cf27499d4967d22a07`, deployment `dep-dchdruu1egvs73frm03g`, reached live after all three GitHub push workflows passed. 27 targeted cloud/store tests passed, including backup validation, cancellation, explicit save and late account-switch rejection.
- Two dedicated, manually confirmed fictional-data QA accounts logged in via the real app. Account A saved a $12.34 fictional expense, account B separately saved a $34.56 fictional expense. Reloading recovered each account's own entry; logging out recovered the unchanged local demo. Supabase confirmed distinct owner rows and revisions. This verifies real signed-in UI isolation; it is not a direct cross-owner signed JWT/API attack test or real email delivery test.
- On the deployed revision, B downloaded its saved JSON, restored it into an unsaved private draft, then explicitly saved successfully. Backup restoration did not auto-upload or change the local demo.
- Stripe hosted Checkout reported success for B's Plus $11.99 monthly and A's Basic $6.99 monthly using test cards only. Supabase recorded verified active memberships in test mode under their distinct account owners and processed webhook events. Both returned to the app; the UI reported the correct sandbox tier while production Plus features stayed locked. B's sandbox billing portal showed the correct subscription and confirmed scheduled cancellation at the next renewal (January 16, 2027). A's test subscription remains active for further QA. No real charges or live entitlements.
- A submitted a reversible closure request and withdrew it. The app returned to no pending request; Supabase confirmed the request was absent and the account and saved plan remained. No account was deleted.
- Security advisor continues to report only intentional no-client-policy billing tables (informational) and leaked-password protection disabled (warning). Managed leaked-password detection and verified email configuration remain launch blockers. Neither was weakened or bypassed.
- Remaining: live email signup/recovery, direct signed-session cross-owner API attacks, failed/duplicate/replay billing tests and Family add-on runtime checkout, production account erasure and retention, child privacy/parental consent, tax/legal review, monitoring, and cross-device/accessibility QA. This is still a preview and fictional-data-only.

## December 16 — billing operations readiness
- Added aggregate-only read-only sandbox audit and 14 synthetic regression tests; see SANDBOX-BILLING-AUDIT.md. The current sandbox summary returned three matching active records, one scheduled cancellation, zero live memberships, and zero detected discrepancies. Does not replace risk-evidence reconciliation or a production webhook implementation. No charges or state changes.
- Onboarding release `d7b47d4ff29c146c7904a6b92bd373d7e82d56ba` passed all 40 browser tests and reached Render live deployment `dep-dcheam8m7kps73aqr3ig`; public budget and paycheck routes verified in the hosted preview.

## December 16 — hosted Family Pack and payment lifecycle QA
- Deployed allowlisted sandbox functions: Stripe webhook v19 and billing v20 from `4a0aad621961076350d6a136a4ae7680a9c6e0b4`. 25 targeted lifecycle tests passed, including rejection of absent/wrong QA allowlist and webhook continuation when new purchases are disabled.
- Reused the dedicated fictional QA Basic account. Stripe sandbox immediate cancellation was verified in Supabase as canceled/unverified, with Family eligibility false. The other two sandbox memberships were left active and unchanged.
- Temporarily enabled QA-account-only Family checkout; the hosted Stripe sandbox displayed Basic $6.99 and Family Pack $2.99, total $9.98 (tax $0 in sandbox). A declining test card returned a visible decline, with database access still canceled and Family false. Retrying the same checkout with a successful test card returned success. Stripe confirmed one paid 998-cent invoice with two quantity-one monthly items; Supabase confirmed Basic active/test/verified and Family true with exact same revision and paid period.
- Real sandbox refund lifecycle: 299-cent partial refund succeeded; webhook preserved Basic active and set Family eligibility false. Additional 699-cent refund succeeded; webhook set Basic inactive/unverified and Family false. Canceled the fully refunded synthetic subscription without final invoicing or proration and confirmed both entitlements revoked. No real charges, refunds or live access. No personal financial data was used.
- Disabled new Family checkout again and verified the Family checkbox absent, base test checkout available, and Plus tools locked. Left QA-only webhook reconciliation enabled for delayed test events (the allowlist remains limited to one fictional QA account). Final database summary: zero live memberships, zero eligible Family memberships, two active base test memberships; QA account A canceled. No real account was changed.
- Still required: hosted Plus + Family checkout and renewal, existing subscriber add-on change flow, actual dispute/fraud delivery, production-specific billing configuration, verified account email, tax/legal review. This is sandbox evidence only.

## December 16 — Plus + Family and post-cancellation recheckout acceptance
- Billing function v23, source commit `f435d9547c9bec25a8794880a15ad5e1eadbf698`, allows an exact, conclusively completed and canceled sandbox checkout reservation to be released early without relaxing duplicate-payment protections. All three GitHub workflows and 28 targeted lifecycle tests passed.
- QA account A started a fresh checkout at 19:47 UTC, before its previous checkout reservation expiry at 20:10 UTC, without any manual database hold reset. Hosted Stripe Sandbox displayed Plus $11.99 + Family $2.99 = $14.98; the successful test card was confirmed by Stripe as one paid invoice of 1498 cents, two quantity-one items, active subscription, livemode=false. The real app returned to verified Plus sandbox membership; Supabase confirmed matching test-mode active Plus and eligible Family states at the same base revision and paid period.
- Disabled new Family checkout again immediately after the successful test. The existing QA-only webhook reconciliation remains active, and the Plus + Family sandbox subscription is intentionally left active for later renewal testing. No real charge, live entitlement or child data. Existing accounts were not modified.
- Hosted initial checkout is now verified for both Basic + Family and Plus + Family. Actual renewal payment/failure, existing-subscriber add-on changes, and dispute/fraud delivery are not yet verified. All production launch blockers remain in force.

## December 16 — existing subscription management
- Released billing Edge Function v26 and Render revision `8717bce2b707d14a195679f7680794cb50b7f1a1` (`dep-dcheplmq1p3s73ai6h5g`, live). All three GitHub workflows passed; 63 local targeted tests passed. Corrected an intermediate index revision that omitted the preview-journey script; browser CI caught the omission before deployment and the full suite then passed.
- Confirmed the hosted authenticated QA account shows `Plus + Family Pack`, paid term ends Jan 16, 2027 UTC, and only the billing portal is available; new Family checkout remains disabled. Read-only entitlement status comes from the scoped service-only RPC, separately from checkout readiness. Customer-facing setup-secret diagnostics removed. No actual plan or payment changes.
- Added `billing/subscription_change.mjs` and CI test coverage for all 12 non-noop Basic/Plus/Family combinations, legacy-price preservation, paid evidence, exact consent/quote, and no immediate proration. This is a staged server contract ONLY: no schedule API mutation, customer control, payment, or live entitlement. Stripe's standard portal cannot update multi-product subscriptions; the remaining implementation needs server-issued tax-inclusive quote, per-subscription lock, Stripe schedule creation/update recovery, preservation of current phase, and signed webhook verification at paid renewal.
